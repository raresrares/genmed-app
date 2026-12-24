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
    @Environment(CandidateProfileStore.self) private var profile
    @Environment(\.modelContext) private var context
    @Environment(Router.self) private var router
    @State private var config: TestConfig
    @State private var poolSize = 0
    @State private var includeNotDue = false
    @State private var showChapters = false
    @State private var showAdvanced = false
    @State private var didApplyProfileChapters = false
    @State private var myQuestionCount = 0
    @State private var error: String?

    private let countPresets = [10, 20, 50, 100, 200]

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
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    Text(intro).font(.callout).foregroundStyle(Theme.textSecondary)
                    if mode == .exam {
                        FlowLayout(spacing: 6, lineSpacing: 6) {
                            Pill(text: "50 CS · 4p", tint: Theme.accent)
                            Pill(text: "150 CM · 5p", tint: Theme.terracotta)
                            Pill(text: "Timp: \(DateFormatting.duration(Scoring.examTimeLimit(questionCount: min(config.count, max(poolSize, 1)))))", tint: Theme.textSecondary)
                        }
                    }
                }
            }
            if mode == .pages { pagesSection } else { chaptersSection }
            if mode == .wrong {
                Section {
                    Toggle("Arată și grilele programate pentru zilele următoare", isOn: $includeNotDue)
                }
            }
            optionsSection
            advancedSection
            Section {
                Button {
                    start()
                } label: {
                    Text(poolSize == 0 ? "Nu există grile în selecție" : "Începe · \(min(config.count, poolSize)) grile")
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
        .onAppear {
            if !didApplyProfileChapters && presetChapter == nil && mode != .pages && config.chapterIDs.isEmpty && !profile.coveredChapters.isEmpty {
                config.chapterIDs = profile.coveredChapters.filter { content.chapterInfo($0) != nil }
                didApplyProfileChapters = true
            }
            recount()
        }
        .onChange(of: config) { _, _ in recount() }
        .onChange(of: includeNotDue) { _, _ in recount() }
    }

    private var intro: String {
        switch mode {
        case .exam: "Test cronometrat în formatul oficial de Rezidențiat."
        case .practice: "Exersezi în ritmul tău, cu explicații imediat după răspuns."
        case .wrong: "Reiei automat grilele greșite până le răspunzi corect de 3 ori la rând."
        case .pages: "Alegi capitolul și paginile citite azi din manual."
        case .community: "Grile partajate de colegi."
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
                if presetChapter == nil && !profile.coveredChapters.isEmpty {
                    HStack {
                        Pill(text: "Din capitolele parcurse", tint: Theme.accent)
                        Spacer()
                        Button("Folosește toate") { config.chapterIDs = [] }
                            .font(.caption.weight(.medium))
                    }
                }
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
                HStack {
                    Text("De la pagina")
                    Spacer()
                    TextField("p.", value: $config.pageFrom, format: .number)
                        .keyboardType(.numberPad)
                        .multilineTextAlignment(.trailing)
                        .frame(width: 64)
                    Stepper("", value: $config.pageFrom, in: ch.pageFrom...ch.pageTo).labelsHidden()
                }
                HStack {
                    Text("Până la pagina")
                    Spacer()
                    TextField("p.", value: $config.pageTo, format: .number)
                        .keyboardType(.numberPad)
                        .multilineTextAlignment(.trailing)
                        .frame(width: 64)
                    Stepper("", value: $config.pageTo, in: config.pageFrom...ch.pageTo).labelsHidden()
                }
                Text("Capitolul acoperă paginile \(ch.pageFrom)–\(ch.pageTo) din manual.").font(.footnote).foregroundStyle(Theme.textSecondary)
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

    private var optionsSection: some View {
        Section {
            if mode != .pages {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Text("Câte grile?")
                        Spacer()
                        TextField("Nr.", value: Binding(
                            get: { config.count },
                            set: { config.count = max(5, min(200, $0)) }
                        ), format: .number)
                        .keyboardType(.numberPad)
                        .multilineTextAlignment(.trailing)
                        .frame(width: 58)
                        .font(.rounded(.headline))
                        Stepper("", value: $config.count, in: 5...200, step: 5).labelsHidden()
                    }
                    HStack(spacing: 6) {
                        ForEach(countPresets, id: \.self) { n in
                            Button("\(n)") {
                                config.count = n
                                Haptics.selection()
                            }
                            .font(.caption.weight(config.count == n ? .bold : .medium))
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(config.count == n ? Theme.accent.opacity(0.15) : Theme.surfaceMuted, in: Capsule())
                            .foregroundStyle(config.count == n ? Theme.accent : Theme.textSecondary)
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text("Când vezi răspunsul corect?")
                    Spacer()
                    Text(config.live ? "După fiecare grilă" : "La final")
                        .font(.caption).foregroundStyle(Theme.textSecondary)
                }
                Picker("Corectură", selection: $config.live) {
                    Text("Pe loc (Antrenament)").tag(true)
                    Text("La final (Examen)").tag(false)
                }
                .pickerStyle(.segmented)
            }
        } header: {
            Text("Configurare")
        } footer: {
            Text("Disponibile în selecție: " + DateFormatting.count(poolSize, "grilă", "grile") + ".")
        }
    }

    private var advancedSection: some View {
        Section {
            DisclosureGroup("Opțiuni avansate (filtre și amestecare)", isExpanded: $showAdvanced) {
                if mode == .exam || mode == .practice {
                    Toggle("Doar grile noi (nerezolvate)", isOn: $config.unseenOnly)
                }
                Toggle("Amestecă ordinea grilelor", isOn: $config.shuffleQuestions)
                Toggle("Amestecă variantele A–E", isOn: $config.shuffleOptions)
                if (mode == .exam || mode == .practice) && myQuestionCount > 0 {
                    Toggle("Include grilele create de mine (\(myQuestionCount))", isOn: $config.includeMine)
                    Toggle("Include grilele oficiale genMed (\(content.questions.count))", isOn: $config.includeBank)
                }
                if (mode == .exam || mode == .practice) && community.enabled {
                    Toggle("Include grile din comunitate", isOn: $config.includeCommunity)
                }
            }
        }
    }

    private func recount() {
        let mine = (try? context.fetch(FetchDescriptor<UserQuestion>(predicate: #Predicate { !$0.pendingDeletion }))) ?? []
        myQuestionCount = mine.count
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
