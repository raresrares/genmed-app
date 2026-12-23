import SwiftData
import SwiftUI

struct StudyHubView: View {
    @Environment(ContentStore.self) private var content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                SectionTitle(text: "Învață")
                tile(.recall(chapter: nil), "Active recall evaluat de AI",
                     "Alegi o secțiune, scrii din memorie, primești evaluarea pe idei esențiale.", "brain.head.profile")
                tile(.cloze(chapter: nil), "Fill in the blanks",
                     "Fraze din manual cu termenii cheie lipsă.", "text.insert")
                tile(.notes, "Notițe", "Notițele tale, cu legătură la pasajul din manual.", "note.text")
                tile(.sources, "Referințe și surse", "Bibliografia și cum a fost creat conținutul.", "books.vertical")

                SectionTitle(text: "Capitole", trailing: "\(content.chapters.count)").padding(.top, 8)
                Text("Rezumat, mindmap, textul manualului, recall și grile pentru fiecare capitol.")
                    .font(.subheadline).foregroundStyle(Theme.textSecondary)
                ForEach(content.books) { book in
                    Text(book.title).font(.rounded(.headline)).foregroundStyle(Theme.textSecondary).padding(.top, 6)
                    VStack(spacing: 0) {
                        ForEach(content.chapters(inBook: book.id)) { ch in
                            NavigationLink(value: Route.chapter(ch.id)) {
                                HStack {
                                    Text(ch.title).font(.body).foregroundStyle(Theme.textPrimary).multilineTextAlignment(.leading)
                                    Spacer()
                                    Image(systemName: "chevron.right").font(.footnote).foregroundStyle(Theme.textSecondary)
                                }
                                .padding(.vertical, 11)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            if ch.id != content.chapters(inBook: book.id).last?.id { Divider() }
                        }
                    }
                    .surface(padding: 14)
                }
            }
            .padding(16)
            .readableColumn()
        }
        .screenBackground()
        .navigationTitle("Studiu")
    }

    private func tile(_ route: Route, _ title: String, _ subtitle: String, _ icon: String) -> some View {
        NavigationLink(value: route) { FeatureTile(title: title, subtitle: subtitle, systemImage: icon) }.buttonStyle(.plain)
    }
}

/// Everything about one chapter: AI summary and mindmap, the manual text, practice modes and tests.
struct ChapterHubView: View {
    let chapterID: String
    @Environment(ContentStore.self) private var content

    var body: some View {
        if let ch = content.chapterInfo(chapterID) {
            List {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(content.book(ch.book)?.title ?? ch.book).font(.footnote).foregroundStyle(Theme.textSecondary)
                        Text("Paginile \(ch.pageFrom)–\(ch.pageTo) · \(ch.questionCount) grile · \(ch.paragraphCount) paragrafe")
                            .font(.footnote).foregroundStyle(Theme.textSecondary)
                    }
                }
                Section("Recapitulare") {
                    link(.summary(chapterID), "Rezumatul capitolului", "doc.text", ch.hasSummary ? "AI" : nil)
                    link(.mindmap(chapterID), "Mindmap", "point.3.connected.trianglepath.dotted", ch.hasAIMindmap ? "AI" : nil)
                    link(.reader(chapter: chapterID, from: ch.pageFrom, to: ch.pageTo), "Citește manualul", "book.pages", nil)
                }
                Section("Exersează") {
                    link(.recall(chapter: chapterID), "Active recall", "brain.head.profile", "\(ch.recallCount) secțiuni")
                    link(.cloze(chapter: chapterID), "Fill in the blanks", "text.insert", "\(ch.clozeCount) fraze")
                }
                Section("Grile") {
                    link(.setup(.practice, chapter: chapterID), "Antrenament pe capitol", "bolt", nil)
                    link(.setup(.pages, chapter: chapterID), "Test pe interval de pagini", "book.pages", nil)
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
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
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

    var body: some View {
        ChapterLoader(chapterID: chapterID) { info, body in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text(info.title).font(.rounded(.title2, weight: .bold))
                    if let s = body.summary {
                        VStack(alignment: .leading, spacing: 12) {
                            AIBadge(model: content.index?.studyModel)
                            Text("Sinteză").font(.rounded(.headline))
                            Text(s.text).font(.reading()).fixedSize(horizontal: false, vertical: true)
                                .textSelection(.enabled)
                            Text("De reținut").font(.rounded(.headline)).padding(.top, 4)
                            ForEach(s.keyPoints, id: \.self) { p in
                                HStack(alignment: .top, spacing: 8) {
                                    Image(systemName: "circle.fill").font(.system(size: 6)).foregroundStyle(Theme.accent).padding(.top, 7)
                                    Text(p).font(.reading(.callout)).fixedSize(horizontal: false, vertical: true)
                                        .textSelection(.enabled)
                                }
                            }
                            Text("Sursa: \(content.book(info.book)?.title ?? ""), \(info.title), paginile \(info.pageFrom)–\(info.pageTo). Verifică cifrele importante în manual.")
                                .font(.caption).foregroundStyle(Theme.textSecondary)
                        }
                        .surface()
                    } else {
                        Text("Rezumatul acestui capitol nu a fost generat.").foregroundStyle(Theme.textSecondary).surface()
                    }
                    if !body.sections.isEmpty {
                        SectionTitle(text: "Pe secțiuni", trailing: "\(body.sections.count)")
                        VStack(spacing: 0) {
                            ForEach(Array(body.sections.enumerated()), id: \.offset) { _, s in
                                DisclosureGroup {
                                    VStack(alignment: .leading, spacing: 6) {
                                        ForEach(s.points, id: \.self) { p in
                                            Text("• " + p).font(.reading(.callout)).fixedSize(horizontal: false, vertical: true)
                                                .frame(maxWidth: .infinity, alignment: .leading)
                                        }
                                    }
                                    .padding(.vertical, 6)
                                } label: {
                                    Text(s.heading).font(.rounded(.subheadline, weight: .medium)).foregroundStyle(Theme.textPrimary)
                                        .multilineTextAlignment(.leading)
                                }
                                .padding(.vertical, 8)
                                Divider()
                            }
                        }
                        .surface(padding: 14)
                    }
                }
                .padding(16)
                .readableColumn(ReadableWidth.reading)
            }
        }
        .screenBackground()
        .navigationTitle("Rezumat")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                NavigationLink(value: Route.mindmap(chapterID)) { Image(systemName: "point.3.connected.trianglepath.dotted") }
                    .accessibilityLabel("Mindmap")
            }
        }
    }
}

/// The manual's text for a page range, grouped by section, with selection-to-note/flashcard.
struct ReaderView: View {
    let chapterID: String
    @State var pageFrom: Int
    @State var pageTo: Int
    @Environment(ContentStore.self) private var content
    @Environment(\.modelContext) private var context
    @Environment(Router.self) private var router

    init(chapterID: String, pageFrom: Int, pageTo: Int) {
        self.chapterID = chapterID
        _pageFrom = State(initialValue: pageFrom)
        _pageTo = State(initialValue: pageTo)
    }

    var body: some View {
        ChapterLoader(chapterID: chapterID) { info, body in
            let paragraphs = body.paragraphs.filter { (pageFrom...max(pageFrom, pageTo)).contains($0.page) }
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14) {
                    HStack {
                        Stepper("De la p. \(pageFrom)", value: $pageFrom, in: info.pageFrom...info.pageTo)
                    }
                    Stepper("Până la p. \(pageTo)", value: $pageTo, in: pageFrom...info.pageTo)
                    Text("Selectează text și alege „Notiță” sau „Flashcard” din meniu.")
                        .font(.footnote).foregroundStyle(Theme.textSecondary)
                    ForEach(Array(paragraphs.enumerated()), id: \.element.pid) { i, p in
                        if i == 0 || paragraphs[i - 1].heading != p.heading {
                            Text(p.heading).font(.rounded(.headline)).foregroundStyle(Theme.accent).padding(.top, 8)
                        }
                        VStack(alignment: .leading, spacing: 4) {
                            SelectableTextView(text: p.text, source: PassageSource(chapterID: chapterID, pid: p.pid, page: p.page, heading: p.heading))
                            HStack {
                                Text("p. \(p.page)")
                                if p.questions > 0 { Text("· \(p.questions) grilă") }
                            }
                            .font(.caption).foregroundStyle(Theme.textSecondary)
                        }
                    }
                    let n = paragraphs.reduce(0) { $0 + $1.questions }
                    Button("Test pe aceste pagini · \(n) grile") {
                        var config = TestConfig(mode: .pages, chapterIDs: [chapterID], count: 999, live: true)
                        config.pageFrom = pageFrom
                        config.pageTo = pageTo
                        let pool = TestPool(content: content, context: context)
                        if let id = try? pool.create(config: config) { router.push(.test(id)) }
                    }
                    .buttonStyle(.primary)
                    .disabled(n == 0)
                    .padding(.top, 8)
                }
                .padding(16)
                .readableColumn(ReadableWidth.reading)
            }
            .onAppear {
                context.recordActivity(.reading)
                context.saveOrLog("reading")
            }
        }
        .screenBackground()
        .navigationTitle("Manual")
        .navigationBarTitleDisplayMode(.inline)
    }
}
