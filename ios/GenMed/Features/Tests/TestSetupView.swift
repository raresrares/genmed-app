import SwiftData
import SwiftUI

/// Candidate questions for a test configuration (all sources).
@MainActor
struct TestPool {
    let content: ContentStore
    let context: ModelContext

    func ids(for c: TestConfig, wrongIncludeNotDue: Bool = false, now: Date = .now) -> [String] {
        let resolver = QuestionResolver(content: content, context: context)
        let inScope: (String?) -> Bool = { ch in c.chapterIDs.isEmpty || (ch.map(c.chapterIDs.contains) ?? false) }
        var pool: [String] = []
        switch c.mode {
        case .pages:
            guard let ch = c.chapterIDs.first else { return [] }
            pool = (content.questionIDsByChapter[ch] ?? []).filter {
                guard let p = content.questions[$0]?.page else { return false }
                return (c.pageFrom...max(c.pageFrom, c.pageTo)).contains(p)
            }
        case .wrong:
            let history = context.answerHistory()
            let candidates = wrongIncludeNotDue
                ? WrongReview.states(from: history).values.filter { !$0.mastered }.map(\.qid)
                : WrongReview.dueQueue(from: history, now: now)
            let records = resolver.records(candidates)
            pool = candidates.filter { records[$0].map { inScope($0.chapterID) } ?? false }
        case .community:
            pool = ((try? context.fetch(FetchDescriptor<CommunityQuestion>())) ?? [])
                .filter { inScope($0.chapterID) }.map { QuestionRecord.communityID($0.remoteID) }
        case .exam, .practice:
            if c.includeBank {
                let chapters = c.chapterIDs.isEmpty ? content.chapters.map(\.id) : Array(c.chapterIDs)
                for ch in chapters { pool += content.questionIDsByChapter[ch] ?? [] }
            }
            if c.includeMine {
                let mine = (try? context.fetch(FetchDescriptor<UserQuestion>(predicate: #Predicate { !$0.pendingDeletion }))) ?? []
                pool += mine.filter { inScope($0.chapterID) }.map { QuestionRecord.userID($0.id) }
            }
            if c.includeCommunity {
                pool += ((try? context.fetch(FetchDescriptor<CommunityQuestion>())) ?? [])
                    .filter { inScope($0.chapterID) }.map { QuestionRecord.communityID($0.remoteID) }
            }
            if c.unseenOnly {
                let seen = Set(((try? context.fetch(FetchDescriptor<Answer>())) ?? []).map(\.qid))
                pool = pool.filter { !seen.contains($0) }
            }
        }
        return pool
    }

    /// Builds and saves a new test. Returns its id.
    func create(config: TestConfig, title: String? = nil, explicitPool: [String]? = nil) throws -> UUID {
        let ids = explicitPool ?? self.ids(for: config)
        let records = QuestionResolver(content: content, context: context).records(ids)
        var rng = SystemRandomNumberGenerator()
        let built = try TestBuilder.build(config: config, pool: ids, lookup: records,
                                          chapterOrder: content.chapterOrder, rng: &rng)
        let session = TestSession(title: title ?? config.mode.defaultTitle, mode: config.mode, live: config.live,
                                  timeLimit: built.timeLimit, items: built.items)
        context.insert(session)
        try context.save()
        AppLog.data.info("Created \(config.mode.rawValue) test with \(built.items.count) questions from a pool of \(built.poolSize)")
        return session.id
    }
}

struct TestSetupView: View {
    let mode: TestMode
    let presetChapter: String?

    @Environment(ContentStore.self) private var content
    @Environment(CommunityService.self) private var community
    @Environment(\.modelContext) private var context
    @Environment(Router.self) private var router
    @State private var config: TestConfig
    @State private var poolSize = 0
    @State private var includeNotDue = false
    @State private var showChapters = false
    @State private var error: String?

    init(mode: TestMode, presetChapter: String?) {
        self.mode = mode
        self.presetChapter = presetChapter
        var c = TestConfig(mode: mode)
        if let presetChapter { c.chapterIDs = [presetChapter] }
        switch mode {
        case .exam:
            c.count = 200; c.live = false; c.shuffleQuestions = false
        case .practice:
            c.count = 20; c.live = true
        case .wrong:
            c.count = 50; c.live = true
        case .pages:
            c.count = 999; c.live = true; c.pageFrom = 1; c.pageTo = 10
        case .community:
            c.count = 20; c.live = true; c.includeBank = false; c.includeCommunity = true
        }
        _config = State(initialValue: c)
    }

    var body: some View {
        Form {
            Section { Text(intro).font(.callout).foregroundStyle(Theme.textSecondary) }
            if mode == .pages { pagesSection } else { chaptersSection }
            if mode == .exam || mode == .practice { sourcesSection }
            if mode == .wrong {
                Section {
                    Toggle("Include și grilele care nu sunt încă scadente", isOn: $includeNotDue)
                } footer: {
                    Text("Implicit primești doar grilele programate pentru azi: cele greșite recent și cele care trebuie verificate din nou după 1, 3 sau 7 zile.")
                }
            }
            optionsSection
            Section {
                Button {
                    start()
                } label: {
                    Text(poolSize == 0 ? "Nu există grile" : "Începe · \(min(config.count, poolSize)) grile")
                }
                .buttonStyle(.primary)
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
                .disabled(poolSize == 0)
            } footer: {
                if let error { Text(error).foregroundStyle(Theme.danger) }
            }
        }
        .readableColumn()
        .screenBackground()
        .navigationTitle(mode.defaultTitle)
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $showChapters) {
            ChapterPickerSheet(selection: $config.chapterIDs, single: mode == .pages)
        }
        .onAppear(perform: recount)
        .onChange(of: config) { _, _ in recount() }
        .onChange(of: includeNotDue) { _, _ in recount() }
    }

    private var intro: String {
        switch mode {
        case .exam: "Ca la examen: grilele cu complement simplu (4 puncte) apoi cele cu complement multiplu (5 puncte, câte un punct pe variantă), cu 4 ore pentru 200 de grile. Corectura apare la final."
        case .practice: "Alegi capitolele și numărul de grile; după fiecare răspuns vezi corectura, explicația și citatul din manual."
        case .wrong: "Grilele la care ai greșit, programate inteligent: revin după 1, 3 și 7 zile și ies din repetare după 3 răspunsuri corecte la rând."
        case .pages: "Alege capitolul și paginile citite: primești doar grilele scrise din acele pagini."
        case .community: "Grile scrise de alți studenți."
        }
    }

    private var chaptersSection: some View {
        Section("Capitole") {
            Button { showChapters = true } label: {
                HStack {
                    Text(config.chapterIDs.isEmpty ? "Toate capitolele" : config.chapterIDs.count == 1 ? "1 capitol ales" : "\(config.chapterIDs.count) capitole alese")
                        .foregroundStyle(Theme.textPrimary)
                    Spacer()
                    Text("Alege").foregroundStyle(Theme.accent)
                }
            }
            if !config.chapterIDs.isEmpty {
                Text(content.chapters.filter { config.chapterIDs.contains($0.id) }.map(\.title).joined(separator: ", "))
                    .font(.footnote).foregroundStyle(Theme.textSecondary).lineLimit(3)
            }
        }
    }

    private var pagesSection: some View {
        Section {
            Picker("Capitol", selection: Binding(get: { config.chapterIDs.first ?? "" },
                                                 set: { config.chapterIDs = $0.isEmpty ? [] : [$0] })) {
                Text("Alege…").tag("")
                ForEach(content.books) { book in
                    Section(book.short) {
                        ForEach(content.chapters(inBook: book.id)) { Text($0.title).tag($0.id) }
                    }
                }
            }
            if let ch = config.chapterIDs.first.flatMap(content.chapterInfo) {
                Stepper("De la pagina \(config.pageFrom)", value: $config.pageFrom, in: ch.pageFrom...ch.pageTo)
                Stepper("Până la pagina \(config.pageTo)", value: $config.pageTo, in: config.pageFrom...ch.pageTo)
                Text("Capitolul are paginile \(ch.pageFrom)–\(ch.pageTo).").font(.footnote).foregroundStyle(Theme.textSecondary)
            }
        } header: {
            Text("Pagini citite")
        }
        .onChange(of: config.chapterIDs) { _, ids in
            if let ch = ids.first.flatMap(content.chapterInfo) {
                config.pageFrom = max(ch.pageFrom, min(config.pageFrom, ch.pageTo))
                config.pageTo = min(ch.pageTo, max(config.pageTo, config.pageFrom))
            }
        }
    }

    private var sourcesSection: some View {
        Section("Surse") {
            Toggle("Banca de grile (\(content.questions.count))", isOn: $config.includeBank)
            Toggle("Grilele mele", isOn: $config.includeMine)
            if community.enabled { Toggle("Grile din comunitate", isOn: $config.includeCommunity) }
            Toggle("Doar grile nerezolvate", isOn: $config.unseenOnly)
        }
    }

    private var optionsSection: some View {
        Section {
            if mode != .pages {
                Stepper("Număr de grile: \(config.count)", value: $config.count, in: 5...200, step: 5)
            }
            Toggle("Corectură după fiecare grilă", isOn: $config.live)
            Toggle("Ordine aleatorie a grilelor", isOn: $config.shuffleQuestions)
            Toggle("Ordine aleatorie a variantelor", isOn: $config.shuffleOptions)
            if mode == .exam {
                LabeledContent("Timp", value: DateFormatting.duration(Scoring.examTimeLimit(questionCount: min(config.count, max(poolSize, 1)))))
            }
        } header: {
            Text("Opțiuni")
        } footer: {
            Text("Disponibile: " + DateFormatting.count(poolSize, "grilă", "grile") + "." + (config.shuffleQuestions ? "" : " Fără amestecare, grilele CS vin primele, apoi CM, în ordinea manualului."))
        }
    }

    private func recount() {
        poolSize = Set(TestPool(content: content, context: context).ids(for: config, wrongIncludeNotDue: includeNotDue)).count
    }

    private func start() {
        do {
            let pool = TestPool(content: content, context: context)
            var c = config
            if mode == .pages { c.count = 999 }
            let id = try pool.create(config: c, explicitPool: pool.ids(for: c, wrongIncludeNotDue: includeNotDue))
            Haptics.tap()
            router.replaceTop(with: .test(id))
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// Multi-select of chapters grouped by manual (single-select for page tests).
struct ChapterPickerSheet: View {
    @Binding var selection: Set<String>
    var single = false
    @Environment(ContentStore.self) private var content
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                ForEach(content.books) { book in
                    let chapters = content.chapters(inBook: book.id)
                    Section {
                        ForEach(chapters) { ch in
                            Button { toggle(ch.id) } label: {
                                HStack {
                                    VStack(alignment: .leading) {
                                        Text(ch.title).foregroundStyle(Theme.textPrimary)
                                        Text("\(ch.questionCount) grile").font(.footnote).foregroundStyle(Theme.textSecondary)
                                    }
                                    Spacer()
                                    if selection.contains(ch.id) {
                                        Image(systemName: "checkmark").foregroundStyle(Theme.accent)
                                    }
                                }
                            }
                            .accessibilityAddTraits(selection.contains(ch.id) ? .isSelected : [])
                        }
                    } header: {
                        HStack {
                            Text(book.title)
                            Spacer()
                            if !single {
                                let all = chapters.allSatisfy { selection.contains($0.id) }
                                Button(all ? "Niciunul" : "Toate") {
                                    if all { chapters.forEach { selection.remove($0.id) } } else { chapters.forEach { selection.insert($0.id) } }
                                }
                                .font(.caption.weight(.semibold))
                            }
                        }
                    }
                }
            }
            .navigationTitle(single ? "Capitol" : "Capitole parcurse")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Gata") { dismiss() } }
                if !single && !selection.isEmpty {
                    ToolbarItem(placement: .cancellationAction) { Button("Toate") { selection = [] } }
                }
            }
        }
    }

    private func toggle(_ id: String) {
        Haptics.selection()
        if single {
            selection = [id]
            dismiss()
        } else if selection.contains(id) {
            selection.remove(id)
        } else {
            selection.insert(id)
        }
    }
}
