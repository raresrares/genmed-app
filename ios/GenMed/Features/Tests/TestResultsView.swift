import SwiftData
import SwiftUI

struct TestResultsView: View {
    let testID: UUID
    @Environment(ContentStore.self) private var content
    @Environment(\.modelContext) private var context
    @Environment(Router.self) private var router
    @State private var session: TestSession?
    @State private var records: [String: QuestionRecord] = [:]
    @State private var filter: Filter = .all
    @State private var reviewing: ReviewItem?
    @State private var error: String?
    @State private var roCutoffs: ROCutoffs?
    @State private var selectedCenter = "București"

    enum Filter: String, CaseIterable, Identifiable {
        case all = "Toate", wrong = "Greșite", unanswered = "Goale", flagged = "Marcate"
        var id: String { rawValue }
    }

    struct ReviewItem: Identifiable {
        let number: Int
        let item: TestItem
        var id: String { item.qid }
    }

    var body: some View {
        Group {
            if let session { resultsBody(session) } else { ProgressView() }
        }
        .readableColumn()
        .screenBackground()
        .navigationTitle("Rezultate")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear(perform: load)
        .task { roCutoffs = await content.cutoffs().roCutoffs }
        .sheet(item: $reviewing) { r in
            if let session, let record = records[r.item.qid] {
                QuestionReviewSheet(number: r.number, total: session.items.count, record: record, item: r.item,
                                    answer: session.answer(for: r.item.qid))
            }
        }
    }

    private func load() {
        guard session == nil else { return }
        let id = testID
        var d = FetchDescriptor<TestSession>(predicate: #Predicate { $0.id == id })
        d.fetchLimit = 1
        session = (try? context.fetch(d))?.first
        if let session { records = QuestionResolver(content: content, context: context).records(session.items.map(\.qid)) }
    }

    @ViewBuilder
    private func resultsBody(_ s: TestSession) -> some View {
        let items = Array(s.items.enumerated())
        let shown = items.filter { matches($0.element, in: s) }
        List {
            Section { summary(s) }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
            if let cutoffs = roCutoffs, let max = s.maxScore, max > 0 {
                Section("Unde intri azi? (proiecție 950 pct)") {
                    specialtyProjection(score: s.score ?? 0, maxScore: max, cutoffs: cutoffs)
                }
            }
            let dna = testMistakeDNA(s)
            if dna.totalWrong > 0 {
                Section("ADN-ul greșelilor din acest test") {
                    FlowLayout(spacing: 6, lineSpacing: 6) {
                        if dna.cmOverSelect > 0 { Pill(text: "Over-selection CM: \(dna.cmOverSelect)", tint: Theme.terracotta) }
                        if dna.cmUnderSelect > 0 { Pill(text: "Under-selection CM: \(dna.cmUnderSelect)", tint: Theme.terracotta) }
                        if dna.negationTraps > 0 { Pill(text: "Capcane negație: \(dna.negationTraps)", tint: Theme.danger) }
                        if dna.numericTraps > 0 { Pill(text: "Valori/praguri: \(dna.numericTraps)", tint: Theme.accent) }
                    }
                    .accessibilityIdentifier("results.mistakeDNA")
                }
            }
            Section("Pe capitole") { chapterBreakdown(s) }
            Section {
                Picker("Arată", selection: $filter) {
                    ForEach(Filter.allCases) { Text($0.rawValue).tag($0) }
                }
                .pickerStyle(.segmented)
                ForEach(shown, id: \.element.qid) { i, item in
                    Button { reviewing = ReviewItem(number: i + 1, item: item) } label: { row(i + 1, item, s) }
                }
                if shown.isEmpty {
                    Text("Nicio grilă în această categorie.").foregroundStyle(Theme.textSecondary)
                }
            } header: {
                Text("Grile")
            }
        }
        .listStyle(.insetGrouped)
    }

    private func matches(_ item: TestItem, in s: TestSession) -> Bool {
        let a = s.answer(for: item.qid)
        switch filter {
        case .all: return true
        case .wrong: return a.map { !$0.exact } ?? false
        case .unanswered: return a == nil
        case .flagged: return s.flaggedIDs.contains(item.qid)
        }
    }

    private func summary(_ s: TestSession) -> some View {
        let score = s.score ?? 0, max = s.maxScore ?? 0
        let wrongIDs = s.items.map(\.qid).filter { s.answer(for: $0).map { !$0.exact } ?? true }
        return VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline) {
                Text("\(score.formatted()) / \(max.formatted())").font(.rounded(.largeTitle, weight: .bold))
                Text("puncte").font(.rounded(.headline)).foregroundStyle(Theme.textSecondary)
                Spacer()
                Text(max > 0 ? "\(Int((100 * score / max).rounded()))%" : "–").font(.rounded(.title2, weight: .semibold))
                    .foregroundStyle(Theme.accent)
            }
            MeterBar(fraction: max > 0 ? score / max : 0)
            HStack(spacing: 18) {
                stat("\(s.exactCount ?? 0)", "complet corecte")
                stat("\(s.items.count - s.answers.count)", "fără răspuns")
                if let f = s.finishedAt { stat(DateFormatting.duration(Int(f.timeIntervalSince(s.createdAt))), "durată") }
            }
            if !wrongIDs.isEmpty {
                Button {
                    retry(wrongIDs)
                } label: {
                    Label(wrongIDs.count == 1 ? "Reia grila greșită sau fără răspuns" : "Reia cele \(wrongIDs.count) greșite sau fără răspuns",
                          systemImage: "arrow.counterclockwise")
                }
                .buttonStyle(.primary)
            }
            if let error { Text(error).font(.footnote).foregroundStyle(Theme.danger) }
        }
        .surface()
    }

    private func stat(_ value: String, _ label: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value).font(.rounded(.headline))
            Text(label).font(.caption).foregroundStyle(Theme.textSecondary)
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private func chapterBreakdown(_ s: TestSession) -> some View {
        let rows = breakdown(s)
        ForEach(rows, id: \.id) { r in
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text(r.title).font(.subheadline).lineLimit(2)
                    Spacer()
                    Text("\(r.exact)/\(r.total) corecte · \(r.points.formatted())/\(r.max.formatted()) p")
                        .font(.footnote.monospacedDigit()).foregroundStyle(Theme.textSecondary)
                }
                MeterBar(fraction: r.max > 0 ? r.points / r.max : 0)
            }
            .accessibilityElement(children: .combine)
        }
    }

    private func breakdown(_ s: TestSession) -> [ChapterBreakdown.Row] {
        var ansMap: [String: (points: Double, exact: Bool)] = [:]
        for a in s.answers { ansMap[a.qid] = (a.points, a.exact) }
        return ChapterBreakdown.compute(
            items: s.items,
            answersByQID: ansMap,
            records: records,
            chapterTitle: { content.chapterInfo($0)?.title ?? "Fără capitol" },
            chapterOrder: { content.chapterOrder($0) }
        )
    }

    private func row(_ n: Int, _ item: TestItem, _ s: TestSession) -> some View {
        let a = s.answer(for: item.qid)
        let rec = records[item.qid]
        return HStack(alignment: .top, spacing: 10) {
            Image(systemName: a == nil ? "circle.dashed" : a!.exact ? "checkmark.circle.fill" : "xmark.circle.fill")
                .foregroundStyle(a == nil ? Theme.textSecondary : a!.exact ? Theme.success : Theme.danger)
            VStack(alignment: .leading, spacing: 3) {
                Text("\(n). \(rec?.stem ?? "(grilă ștearsă)")").font(.subheadline).foregroundStyle(Theme.textPrimary).lineLimit(3)
                Text(a.map { "\($0.points.formatted())/\($0.maxPoints.formatted()) puncte" } ?? "fără răspuns")
                    .font(.caption).foregroundStyle(Theme.textSecondary)
            }
            if s.flaggedIDs.contains(item.qid) { Image(systemName: "flag.fill").foregroundStyle(Theme.terracotta).font(.caption) }
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private func specialtyProjection(score: Double, maxScore: Double, cutoffs: ROCutoffs) -> some View {
        let pred = SpecialtyPredictor.predict(score: score, maxScore: maxScore, cutoffs: cutoffs, center: selectedCenter)
        Picker("Centru", selection: $selectedCenter) {
            ForEach(pred.centers, id: \.self) { Text($0).tag($0) }
        }
        .accessibilityIdentifier("results.centerPicker")
        Text("Scor proiectat: \(pred.projected) / \(pred.scaleMax) pct · " +
             (pred.passed ? "Promovat (\(pred.admitted.count) specialități accesibile)" : "Sub pragul de \(pred.passMin) pct"))
            .font(.footnote).foregroundStyle(pred.passed ? Theme.success : Theme.terracotta)
            .accessibilityIdentifier("results.projectedScore")
        if !pred.admitted.isEmpty {
            FlowLayout(spacing: 6, lineSpacing: 6) {
                ForEach(pred.admitted.prefix(6), id: \.name) { sp in
                    Pill(text: "\(sp.name) (≥\(sp.centers[selectedCenter] ?? 0))", tint: Theme.success)
                }
            }
        }
        if !pred.close.isEmpty {
            VStack(alignment: .leading, spacing: 4) {
                Text("Aproape de prag (<35 pct):").font(.caption).foregroundStyle(Theme.textSecondary)
                FlowLayout(spacing: 6, lineSpacing: 6) {
                    ForEach(pred.close.prefix(4), id: \.name) { sp in
                        let diff = pred.projected - (sp.centers[selectedCenter] ?? 0)
                        Pill(text: "\(sp.name) (\(diff) pct)", tint: Theme.terracotta)
                    }
                }
            }
        }
    }

    private func testMistakeDNA(_ s: TestSession) -> MistakeDNA.Summary {
        let samples = s.answers.map { MistakeDNA.AnswerSample(qid: $0.qid, selected: $0.selected, exact: $0.exact) }
        return MistakeDNA.analyze(answers: samples, records: records, topLimit: 3)
    }

    private func retry(_ ids: [String]) {
        do {
            let config = TestConfig(mode: .practice, count: ids.count, live: true)
            let id = try TestPool(content: content, context: context)
                .create(config: config, title: "Reia greșelile", explicitPool: ids)
            router.replaceTop(with: .test(id))
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// One question of a finished test: options as marked, correction and sources.
struct QuestionReviewSheet: View {
    let number: Int
    let total: Int
    let record: QuestionRecord
    let item: TestItem
    let answer: Answer?
    /// False when browsing a question outside a test (community preview).
    var showUnanswered = true
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let perm = OptionPermutation(perm: item.perm)
        let options = (0..<5).map { record.options[perm.original(atScreen: $0)] }
        let evidence = (0..<5).map { record.evidence[perm.original(atScreen: $0)] }
        let correct = Set(perm.toScreen(record.correct))
        let marked = Set(answer.map { perm.toScreen($0.selected) } ?? [])
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    QuestionHeader(number: number, total: total, record: record)
                    ForEach(0..<5, id: \.self) { i in
                        let L = Letters.ordered[i]
                        OptionRow(letter: L, text: options[i], mark: .revealed(correct: correct.contains(L), marked: marked.contains(L)),
                                  multiple: !record.isSingleAnswer) {}
                    }
                    if answer == nil && showUnanswered { Pill(text: "Fără răspuns", systemImage: "circle.dashed", tint: Theme.textSecondary) }
                    ExplanationPanel(record: record, options: options, evidence: evidence, correctLetters: correct.sorted(),
                                     result: answer.map { GradeResult(exact: $0.exact, points: $0.points, maxPoints: $0.maxPoints) })
                }
                .padding(16)
            }
            .screenBackground()
            .navigationTitle("Grila \(number)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Gata") { dismiss() } } }
        }
    }
}
