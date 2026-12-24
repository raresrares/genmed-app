import SwiftData
import SwiftUI

struct StudyHubView: View {
    enum Tab: String, CaseIterable, Identifiable {
        case capitole = "Capitole"
        case instrumente = "Instrumente"
        var id: String { rawValue }
    }

    @Environment(ContentStore.self) private var content
    @State private var selectedTab: Tab = .capitole
    @State private var bookFilter: String = ""
    @State private var query: String = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Picker("Secțiuni Studiu", selection: $selectedTab) {
                    ForEach(Tab.allCases) { Text($0.rawValue).tag($0) }
                }
                .pickerStyle(.segmented)

                if selectedTab == .instrumente {
                    tile(.assistant(chapter: nil), "UAsk AI & Căutare rapidă",
                         "Întreabă AI cu pagină din carte sau caută instant în grile.", "sparkles")
                    tile(.cutoffs(chapter: nil), "Cifre, Doze & Tabele",
                         "Praguri clinice și scoruri frecvente la examen.", "bolt.fill")
                    tile(.recall(chapter: nil), "Active recall",
                         "Scrii din memorie ideile cheie și vezi ce ai omis.", "brain.head.profile")
                    tile(.cloze(chapter: nil), "Fill in the blanks",
                         "Fraze scurte cu termenii cheie lipsă.", "text.insert")
                    tile(.notes, "Notițele mele", "Notițe organizate pe capitole și pagini.", "note.text")
                    tile(.sources, "Bibliografie și surse", "Tematica oficială și alinierea la Erata MS.", "books.vertical")
                } else {
                    TextField("Caută capitol…", text: $query)
                        .textFieldStyle(.roundedBorder)

                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            bookChip("", "Toate")
                            ForEach(content.books) { b in
                                bookChip(b.id, b.short)
                            }
                        }
                    }

                    let books = bookFilter.isEmpty ? content.books : content.books.filter { $0.id == bookFilter }
                    ForEach(books) { book in
                        let filteredChapters = content.chapters(inBook: book.id).filter { ch in
                            query.trimmingCharacters(in: .whitespaces).isEmpty || TextTools.matches(ch.title, query: query)
                        }
                        if !filteredChapters.isEmpty {
                            Text(book.title).font(.rounded(.headline)).foregroundStyle(Theme.textSecondary).padding(.top, 4)
                            VStack(spacing: 0) {
                                ForEach(filteredChapters) { ch in
                                    NavigationLink(value: Route.chapter(ch.id)) {
                                        HStack {
                                            VStack(alignment: .leading, spacing: 2) {
                                                Text(ch.title).font(.body).foregroundStyle(Theme.textPrimary).multilineTextAlignment(.leading)
                                                Text("p. \(ch.pageFrom)–\(ch.pageTo) · \(ch.questionCount) grile" + (ch.yieldTier == "hot" ? " · High-Yield" : ""))
                                                    .font(.caption).foregroundStyle(ch.yieldTier == "hot" ? Theme.terracotta : Theme.textSecondary)
                                            }
                                            Spacer()
                                            Image(systemName: "chevron.right").font(.footnote).foregroundStyle(Theme.textSecondary)
                                        }
                                        .padding(.vertical, 11)
                                        .contentShape(Rectangle())
                                    }
                                    .buttonStyle(.plain)
                                    if ch.id != filteredChapters.last?.id { Divider() }
                                }
                            }
                            .surface(padding: 14)
                        }
                    }
                }
            }
            .padding(16)
            .readableColumn()
        }
        .screenBackground()
        .navigationTitle("Studiu")
    }

    private func bookChip(_ id: String, _ label: String) -> some View {
        let active = bookFilter == id
        return Button(label) { bookFilter = id }
            .font(.caption.weight(active ? .semibold : .regular))
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background(active ? Theme.accent.opacity(0.14) : Theme.surface, in: Capsule())
            .overlay(Capsule().stroke(active ? Theme.accent : Theme.border, lineWidth: 1))
            .foregroundStyle(active ? Theme.accent : Theme.textSecondary)
            .buttonStyle(.plain)
    }

    private func tile(_ route: Route, _ title: String, _ subtitle: String, _ icon: String) -> some View {
        NavigationLink(value: route) { FeatureTile(title: title, subtitle: subtitle, systemImage: icon) }.buttonStyle(.plain)
    }
}

/// Everything about one chapter: Book-Companion, Concepts, Summary, Mindmap, Drills & Tests.
struct ChapterHubView: View {
    let chapterID: String
    @Environment(ContentStore.self) private var content

    var body: some View {
        if let ch = content.chapterInfo(chapterID) {
            List {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(content.book(ch.book)?.title ?? ch.book).font(.footnote).foregroundStyle(Theme.textSecondary)
                            if ch.yieldTier == "hot" {
                                Pill(text: "High-Yield", tint: Theme.terracotta)
                            }
                        }
                        Text("Manual tipărit p. \(ch.pageFrom)–\(ch.pageTo) · \(ch.questionCount) grile (\(ch.csCount ?? 0) CS, \(ch.cmCount ?? 0) CM)")
                            .font(.footnote).foregroundStyle(Theme.textSecondary)
                    }
                }
                Section("Cu cartea pe birou") {
                    link(.companion(chapter: chapterID, from: ch.pageFrom, to: min(ch.pageTo, ch.pageFrom + 9)), "Book-Companion pe pagini", "book.pages", "High-Yield")
                    link(.summary(chapterID), "Sinteză & Carduri concept", "doc.text", ch.conceptCount.map { "\($0) carduri" })
                    link(.mindmap(chapterID), "Mindmap", "point.3.connected.trianglepath.dotted", ch.hasAIMindmap ? "AI" : nil)
                }
                Section("Exersează") {
                    link(.recall(chapter: chapterID), "Active recall", "brain.head.profile", "\(ch.recallCount) secțiuni")
                    link(.cloze(chapter: chapterID), "Fill in the blanks", "text.insert", "\(ch.clozeCount) fraze")
                    if let cd = ch.cutoffDrillCount, cd > 0 {
                        link(.cutoffs(chapter: chapterID), "Cifre, Doze & Tabele", "bolt.fill", "\(cd) praguri")
                    }
                }
                Section("Grile") {
                    link(.setup(.practice, chapter: chapterID), "Antrenament pe capitol", "bolt", nil)
                    link(.setup(.pages, chapter: chapterID), "Test pe interval de pagini (carte)", "book.pages", nil)
                    link(.setup(.exam, chapter: chapterID), "Simulare pe capitol", "timer", nil)
                }
            }
            .readableColumn()
            .screenBackground()
            .navigationTitle(ch.title)
            .navigationBarTitleDisplayMode(.inline)
        } else {
            ContentUnavailableView("Capitol necunoscut", systemImage: "questionmark")
        }
    }

    private func link(_ route: Route, _ title: String, _ icon: String, _ detail: String?) -> some View {
        NavigationLink(value: route) {
            HStack {
                Label(title, systemImage: icon)
                Spacer()
                if let detail { Text(detail).font(.footnote).foregroundStyle(Theme.textSecondary) }
            }
        }
    }
}

/// Loads a chapter body once and shows a spinner or the error meanwhile.
struct ChapterLoader<Inner: View>: View {
    let chapterID: String
    @ViewBuilder let inner: (ChapterInfo, ChapterContent) -> Inner
    @Environment(ContentStore.self) private var content
    @State private var body_: ChapterContent?
    @State private var error: String?

    var body: some View {
        Group {
            if let body_, let info = content.chapterInfo(chapterID) {
                inner(info, body_)
            } else if let error {
                ContentUnavailableView("Capitolul nu a putut fi încărcat", systemImage: "exclamationmark.triangle",
                                       description: Text(error))
            } else {
                LoadingTipView(message: "Se încarcă capitolul…")
            }
        }
        .task(id: chapterID) {
            do { body_ = try await content.chapter(chapterID) } catch { self.error = error.localizedDescription }
        }
    }
}

struct ChapterSummaryView: View {
    let chapterID: String
    @Environment(ContentStore.self) private var content
    @Environment(\.modelContext) private var context
    @Environment(Router.self) private var router
    @State private var highYieldOnly = false
    @State private var selectedConcept: ConceptCard?

    var body: some View {
        ChapterLoader(chapterID: chapterID) { info, body in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text(info.title).font(.rounded(.title2, weight: .bold))
                    HStack(spacing: 8) {
                        Button(highYieldOnly ? "Mod High-Yield: ACTIV" : "Mod High-Yield (AMBOSS)") {
                            withAnimation { highYieldOnly.toggle() }
                        }
                        .buttonStyle(.bordered)
                        .tint(highYieldOnly ? Theme.terracotta : Theme.accent)

                        Button("Generează flashcarduri") {
                            generateDeck(info: info, body: body)
                        }
                        .buttonStyle(.bordered)
                    }
                    .font(.rounded(.footnote, weight: .semibold))

                    if let s = body.summary {
                        VStack(alignment: .leading, spacing: 12) {
                            AIBadge(model: content.index?.studyModel)
                            Text("Sinteză").font(.rounded(.headline))
                            Text(s.text).font(.reading()).fixedSize(horizontal: false, vertical: true)
                                .opacity(highYieldOnly ? 0.35 : 1.0)
                                .textSelection(.enabled)
                            Text("De reținut (High-Yield)").font(.rounded(.headline)).padding(.top, 4)
                            ForEach(s.keyPoints, id: \.self) { p in
                                HStack(alignment: .top, spacing: 8) {
                                    Image(systemName: "circle.fill").font(.system(size: 6)).foregroundStyle(Theme.accent).padding(.top, 7)
                                    Text(p).font(.reading(.callout)).fixedSize(horizontal: false, vertical: true)
                                        .textSelection(.enabled)
                                }
                            }
                            Text("Referință manual tipărit: \(content.book(info.book)?.short ?? ""), \(info.title), p. \(info.pageFrom)–\(info.pageTo).")
                                .font(.caption).foregroundStyle(Theme.textSecondary)
                        }
                        .surface()
                    }
                    if let concepts = body.concepts, !concepts.isEmpty {
                        SectionTitle(text: "Carduri de concept", trailing: "\(concepts.count)")
                        VStack(spacing: 0) {
                            ForEach(concepts) { c in
                                let isHY = !(c.cutoffs ?? []).isEmpty || !(c.traps ?? []).isEmpty
                                Button { selectedConcept = c } label: {
                                    HStack {
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(c.title).font(.body).foregroundStyle(Theme.textPrimary).multilineTextAlignment(.leading)
                                            Text("p. \(c.printedPages.first ?? info.pageFrom) · \(c.bullets.count) idei")
                                                .font(.caption).foregroundStyle(Theme.textSecondary)
                                        }
                                        Spacer()
                                        Image(systemName: "chevron.right").font(.footnote).foregroundStyle(Theme.textSecondary)
                                    }
                                    .padding(.vertical, 10)
                                    .opacity(highYieldOnly && !isHY ? 0.35 : 1.0)
                                }
                                .buttonStyle(.plain)
                                if c.id != concepts.last?.id { Divider() }
                            }
                        }
                        .surface(padding: 14)
                    }
                }
                .padding(16)
                .readableColumn(ReadableWidth.reading)
            }
            .sheet(item: $selectedConcept) { c in
                ConceptCardSheet(chapterID: chapterID, concept: c)
            }
        }
        .screenBackground()
        .navigationTitle("Sinteză & Concepte")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                NavigationLink(value: Route.mindmap(chapterID)) { Image(systemName: "point.3.connected.trianglepath.dotted") }
                    .accessibilityLabel("Mindmap")
            }
        }
    }

    private func generateDeck(info: ChapterInfo, body: ChapterContent) {
        let name = String("\(info.book) · \(info.title)".prefix(90))
        let allDecks = (try? context.fetch(FetchDescriptor<Deck>())) ?? []
        let deck: Deck
        if let existing = allDecks.first(where: { $0.name == name }) {
            deck = existing
        } else {
            deck = Deck(name: name)
            context.insert(deck)
        }
        let existingBacks = Set(deck.cards.map(\.back))
        if let kps = body.summary?.keyPoints {
            for (i, pt) in kps.enumerated() where !existingBacks.contains(pt) {
                let c = Card(front: "\(info.title) — Punct cheie #\(i + 1)", back: pt, chapterID: chapterID, pid: nil, page: info.pageFrom)
                c.deck = deck
                context.insert(c)
            }
        }
        for sec in body.sections where !sec.points.isEmpty {
            let back = sec.points.map { "• \($0)" }.joined(separator: "\n")
            if !existingBacks.contains(back) {
                let c = Card(front: "\(info.title) · \(sec.heading) — ce trebuie reținut?", back: back, chapterID: chapterID, pid: nil, page: info.pageFrom)
                c.deck = deck
                context.insert(c)
            }
        }
        context.saveOrLog("generate chapter deck")
        router.push(.deck(deck.id))
    }
}

/// Book-Companion Mode ("Cu cartea pe birou"): ZERO copyrighted textbook prose — gives real-page drills, highlight tips & concepts.
struct BookCompanionView: View {
    let chapterID: String
    @State var pageFrom: Int
    @State var pageTo: Int
    @Environment(ContentStore.self) private var content
    @Environment(\.modelContext) private var context
    @Environment(Router.self) private var router
    @State private var selectedConcept: ConceptCard?

    init(chapterID: String, pageFrom: Int, pageTo: Int) {
        self.chapterID = chapterID
        _pageFrom = State(initialValue: pageFrom)
        _pageTo = State(initialValue: pageTo)
    }

    var body: some View {
        ChapterLoader(chapterID: chapterID) { info, body in
            let lo = min(max(pageFrom, info.pageFrom), info.pageTo)
            let hi = min(max(pageTo, lo), info.pageTo)
            let qIDs = (content.questionIDsByChapter[chapterID] ?? []).filter { id in
                guard let pg = content.questions[id]?.page else { return false }
                return (lo...hi).contains(pg)
            }
            let guides = (body.pageGuides ?? []).filter { $0.pageTo >= lo && $0.pageFrom <= hi }
            let concepts = (body.concepts ?? []).filter { c in c.printedPages.contains(where: { (lo...hi).contains($0) }) }

            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text("\(content.book(info.book)?.short ?? info.book) · \(info.title)").font(.rounded(.headline))
                            if info.yieldTier == "hot" { Pill(text: "High-Yield", tint: Theme.terracotta) }
                        }
                        Text("Deschide manualul tipărit la paginile pe care le citești, apoi fixează-le cu puncte-cheie, grile pe aceste pagini și Active Recall.")
                            .font(.footnote).foregroundStyle(Theme.textSecondary)
                    }
                    .surface()

                    VStack(spacing: 8) {
                        Stepper("De la p. \(lo)", value: $pageFrom, in: info.pageFrom...info.pageTo)
                        Stepper("Până la p. \(hi)", value: $pageTo, in: lo...info.pageTo)
                    }
                    .surface()

                    Button("Grile strict din p. \(lo)–\(hi) · \(DateFormatting.count(qIDs.count, "grilă", "grile"))") {
                        var config = TestConfig(mode: .pages, chapterIDs: [chapterID], count: 999, live: true)
                        config.pageFrom = lo
                        config.pageTo = hi
                        let pool = TestPool(content: content, context: context)
                        if let id = try? pool.create(config: config) { router.push(.test(id)) }
                    }
                    .buttonStyle(.primary)
                    .disabled(qIDs.isEmpty)

                    if !guides.isEmpty {
                        SectionTitle(text: "Ce să subliniezi în carte", trailing: "\(guides.count)")
                        ForEach(guides, id: \.pageFrom) { g in
                            VStack(alignment: .leading, spacing: 8) {
                                HStack {
                                    Pill(text: "p. \(g.pageFrom)–\(g.pageTo)", tint: Theme.accent)
                                    Text(DateFormatting.count(g.questionCount, "grilă", "grile"))
                                        .font(.footnote).foregroundStyle(Theme.textSecondary)
                                }
                                ForEach(g.highlightTips ?? [], id: \.self) { tip in
                                    Text("• " + tip).font(.reading(.callout)).fixedSize(horizontal: false, vertical: true)
                                }
                            }
                            .surface()
                        }
                    }

                    if !concepts.isEmpty {
                        SectionTitle(text: "Carduri de concept pe aceste pagini", trailing: "\(concepts.count)")
                        VStack(spacing: 0) {
                            ForEach(concepts) { c in
                                Button { selectedConcept = c } label: {
                                    HStack {
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(c.title).font(.body).foregroundStyle(Theme.textPrimary)
                                            Text("p. \(c.printedPages.map(String.init).joined(separator: ", "))")
                                                .font(.caption).foregroundStyle(Theme.textSecondary)
                                        }
                                        Spacer()
                                        Image(systemName: "chevron.right").font(.footnote).foregroundStyle(Theme.textSecondary)
                                    }
                                    .padding(.vertical, 10)
                                }
                                .buttonStyle(.plain)
                                if c.id != concepts.last?.id { Divider() }
                            }
                        }
                        .surface(padding: 14)
                    }

                    NavigationLink(value: Route.recall(chapter: chapterID)) {
                        Text("Verifică din memorie (Active Recall)")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.secondary)
                }
                .padding(16)
                .readableColumn(ReadableWidth.reading)
            }
            .sheet(item: $selectedConcept) { c in
                ConceptCardSheet(chapterID: chapterID, concept: c)
            }
        }
        .screenBackground()
        .navigationTitle("Cu cartea pe birou")
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// "Cifre, Doze & Tabele" Speed Trainer powered by content-cutoffs.json.
struct CutoffsTrainerView: View {
    let initialChapter: String?
    @Environment(ContentStore.self) private var content
    @State private var drills: [CutoffDrill] = []
    @State private var chapterFilter: String
    @State private var index = 0
    @State private var revealed = false
    @State private var known = 0
    @State private var missed = 0

    init(initialChapter: String?) {
        self.initialChapter = initialChapter
        _chapterFilter = State(initialValue: initialChapter ?? "")
    }

    private var filtered: [CutoffDrill] {
        CutoffDrillFilter.filter(drills: drills, chapterID: chapterFilter)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack {
                    Picker("Capitol", selection: $chapterFilter) {
                        Text("Toate capitolele (\(drills.count))").tag("")
                        ForEach(content.chapters.filter { ch in drills.contains(where: { $0.chapter == ch.id }) }) { ch in
                            Text("\(ch.book) · \(ch.title)").tag(ch.id)
                        }
                    }
                    Spacer()
                    Pill(text: "✓ \(known)", tint: Theme.success)
                    Pill(text: "✗ \(missed)", tint: Theme.danger)
                }
                .surface(padding: 12)
                .onChange(of: chapterFilter) { _, _ in index = 0; revealed = false }

                if filtered.isEmpty {
                    ContentUnavailableView("Niciun tabel extras", systemImage: "bolt.slash")
                } else {
                    let cur = filtered[index % filtered.count]
                    VStack(alignment: .leading, spacing: 14) {
                        HStack {
                            Pill(text: cur.category == "cutoff" ? "Prag numeric" : "Tabel / Scor", tint: Theme.terracotta)
                            Text(cur.source).font(.footnote).foregroundStyle(Theme.textSecondary)
                            Spacer()
                            Text("\((index % filtered.count) + 1) / \(filtered.count)").font(.footnote).foregroundStyle(Theme.textSecondary)
                        }
                        Text(cur.prompt).font(.rounded(.title3, weight: .semibold)).fixedSize(horizontal: false, vertical: true)
                        if revealed {
                            VStack(alignment: .leading, spacing: 6) {
                                Text("VALOARE / CRITERIU OFICIAL").font(.caption.weight(.bold)).foregroundStyle(Theme.accent)
                                Text(cur.answer).font(.rounded(.headline)).fixedSize(horizontal: false, vertical: true)
                            }
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Theme.accent.opacity(0.08), in: RoundedRectangle(cornerRadius: 10))

                            HStack(spacing: 10) {
                                Button("Nu am știut") { missed += 1; index += 1; revealed = false; Haptics.answer(correct: false) }
                                    .buttonStyle(.secondary)
                                Button("Știam exact ✓") { known += 1; index += 1; revealed = false; Haptics.answer(correct: true) }
                                    .buttonStyle(.primary)
                            }
                        } else {
                            Button("Arată răspunsul") { revealed = true; Haptics.tap() }
                                .buttonStyle(.primary)
                                .accessibilityIdentifier("cutoffs.revealButton")
                        }
                    }
                    .surface()
                }
            }
            .padding(16)
            .readableColumn(ReadableWidth.reading)
        }
        .screenBackground()
        .navigationTitle("Cifre, Doze & Tabele")
        .navigationBarTitleDisplayMode(.inline)
        .task { drills = await content.cutoffs().drills }
    }
}

/// Native iOS 1:1 mirror of web's UAsk AI Tutor + Offline Global Question Search.
struct AssistantView: View {
    let initialChapter: String?
    @Environment(ContentStore.self) private var content
    @Environment(CommunityService.self) private var community
    @State private var tab = 0 // 0 = UAsk AI, 1 = Căutare grile
    @State private var chapterID: String
    @State private var question = ""
    @State private var mode = "simplified"
    @State private var searchQuery = ""
    @State private var loading = false
    @State private var error: String?
    @State private var chatResponse: API.ChatResponse?

    init(initialChapter: String?) {
        self.initialChapter = initialChapter
        _chapterID = State(initialValue: initialChapter ?? "")
    }

    private var localMatches: [BankQuestion] {
        AssistantSearch.search(questions: Array(content.questions.values), query: searchQuery, chapterID: chapterID, limit: 25)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Picker("Mod", selection: $tab) {
                    Text("UAsk AI").tag(0)
                    Text("Căutare grile").tag(1)
                }
                .pickerStyle(.segmented)

                Picker("Capitol", selection: $chapterID) {
                    Text("Toate capitolele").tag("")
                    ForEach(content.chapters) { c in Text("\(c.book) · \(c.title)").tag(c.id) }
                }
                .surface(padding: 12)

                if tab == 0 {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Răspuns strict din bibliografia oficială, cu referință exactă de pagină (fără text copiat din manual).")
                            .font(.footnote).foregroundStyle(Theme.textSecondary)
                        TextField("Ex.: Care sunt criteriile de severitate în pancreatita acută?", text: $question, axis: .vertical)
                            .lineLimit(3...6)
                            .textFieldStyle(.roundedBorder)
                        HStack {
                            Picker("Stil", selection: $mode) {
                                Text("Simplificat").tag("simplified")
                                Text("Academic").tag("academic")
                            }
                            .pickerStyle(.segmented)
                            Button(loading ? "Se caută…" : "Întreabă") { Task { await runChat() } }
                                .buttonStyle(.borderedProminent)
                                .tint(Theme.accent)
                                .disabled(loading || question.trimmingCharacters(in: .whitespaces).isEmpty)
                        }
                    }
                    .surface()

                    if let error { Text(error).font(.footnote).foregroundStyle(Theme.terracotta).surface() }
                    if loading { LoadingTipView(message: "UAsk AI caută în bibliografia oficială…") }

                    if let r = chatResponse, !loading {
                        VStack(alignment: .leading, spacing: 10) {
                            HStack {
                                Pill(text: "UAsk AI", tint: Theme.accent)
                                Text(r.generator).font(.caption).foregroundStyle(Theme.textSecondary)
                            }
                            if let w = r.warning { Text(w).font(.footnote).foregroundStyle(Theme.terracotta) }
                            Text(r.answer).font(.reading()).fixedSize(horizontal: false, vertical: true)
                            if !r.citations.isEmpty {
                                Divider()
                                Text("Surse citate (manual tipărit)").font(.rounded(.subheadline))
                                ForEach(r.citations, id: \.n) { c in
                                    Text("[\(c.n)] \(c.book) · \(c.chapter)" + (c.page.map { ", p. \($0)" } ?? "") + (c.heading.map { " — \($0)" } ?? ""))
                                        .font(.footnote).foregroundStyle(Theme.textSecondary)
                                }
                            }
                        }
                        .surface()
                    }
                } else {
                    VStack(alignment: .leading, spacing: 8) {
                        TextField("Caută termen, medicament, scor sau prag (ex. qSOFA, HbA1c)…", text: $searchQuery)
                            .textFieldStyle(.roundedBorder)
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 6) {
                                ForEach(["qSOFA", "HbA1c", "FEVS", "CURB-65", "Light"], id: \.self) { term in
                                    Button(term) { searchQuery = term }
                                        .font(.caption)
                                        .padding(.horizontal, 10)
                                        .padding(.vertical, 5)
                                        .background(Theme.surfaceMuted, in: Capsule())
                                        .foregroundStyle(Theme.textPrimary)
                                        .buttonStyle(.plain)
                                }
                            }
                        }
                    }
                    .surface(padding: 12)
                    if !searchQuery.isEmpty && localMatches.isEmpty {
                        ContentUnavailableView("Niciun rezultat", systemImage: "magnifyingglass")
                    }
                    ForEach(localMatches) { q in
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Pill(text: q.correct.count == 1 ? "CS" : "CM", tint: q.correct.count == 1 ? Theme.accent : Theme.terracotta)
                                if let ch = content.chapterInfo(q.chapter) {
                                    Text("\(ch.title) · p. \(q.page)").font(.caption).foregroundStyle(Theme.textSecondary)
                                }
                            }
                            Text(q.stem).font(.subheadline.weight(.medium))
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .surface(padding: 12)
                    }
                }
            }
            .padding(16)
            .readableColumn(ReadableWidth.reading)
        }
        .screenBackground()
        .navigationTitle("UAsk AI & Căutare")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func runChat() async {
        let q = question.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return }
        loading = true
        error = nil
        defer { loading = false }
        do {
            chatResponse = try await community.askUAsk(question: q, mode: mode, cid: chapterID.isEmpty ? nil : chapterID)
        } catch {
            self.error = error.localizedDescription
        }
    }
}
