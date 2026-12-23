import SwiftData
import SwiftUI

struct ClozeView: View {
    @Environment(ContentStore.self) private var content
    @State private var chapterID: String

    init(initialChapter: String?) {
        _chapterID = State(initialValue: initialChapter ?? "")
    }

    var body: some View {
        Group {
            if chapterID.isEmpty {
                List {
                    Section {
                        Text("Fraze din manual cu termenii cheie lipsă. Diacriticele și o greșeală de tastare sunt tolerate.")
                            .font(.callout).foregroundStyle(Theme.textSecondary)
                    }
                    ForEach(content.books) { book in
                        Section(book.title) {
                            ForEach(content.chapters(inBook: book.id).filter { $0.clozeCount > 0 }) { ch in
                                Button { chapterID = ch.id } label: {
                                    HStack {
                                        Text(ch.title).foregroundStyle(Theme.textPrimary)
                                        Spacer()
                                        Text("\(ch.clozeCount)").font(.footnote).foregroundStyle(Theme.textSecondary)
                                    }
                                }
                            }
                        }
                    }
                }
            } else {
                ClozeChapterView(chapterID: chapterID).id(chapterID)
            }
        }
        .readableColumn()
        .screenBackground()
        .navigationTitle("Fill in the blanks")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct ClozeChapterView: View {
    let chapterID: String
    @Environment(\.modelContext) private var context
    @State private var pageFrom = 1
    @State private var pageTo = 999
    @State private var count = 10
    @State private var items: [ClozeItem] = []
    @State private var answers: [[String]] = []
    @State private var checked = false
    @State private var configured = false

    var body: some View {
        ChapterLoader(chapterID: chapterID) { info, body in
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text(info.title).font(.rounded(.headline)).foregroundStyle(Theme.textSecondary)
                    VStack(spacing: 6) {
                        Stepper("De la p. \(pageFrom)", value: $pageFrom, in: info.pageFrom...info.pageTo)
                        Stepper("Până la p. \(pageTo)", value: $pageTo, in: pageFrom...info.pageTo)
                        Stepper("Fraze: \(count)", value: $count, in: 5...30, step: 5)
                        Button("Generează exercițiile") { generate(body) }.buttonStyle(.secondary)
                    }
                    .surface(padding: 14)
                    if items.isEmpty {
                        Text("Nicio frază în acest interval.").foregroundStyle(Theme.textSecondary)
                    }
                    ForEach(items.indices, id: \.self) { i in itemCard(i) }
                    if !items.isEmpty {
                        if checked {
                            let (right, total) = tally()
                            Text("\(right) din \(total) termeni corecți").font(.rounded(.title3, weight: .semibold))
                                .frame(maxWidth: .infinity)
                            Button("Alte fraze") { generate(body) }.buttonStyle(.primary)
                        } else {
                            Button("Verifică") { check() }.buttonStyle(.primary)
                        }
                    }
                    if let generated = items.first?.generated {
                        Text(generated ? "Frazele și termenii au fost aleși de AI și verificați literă cu literă în manual."
                                       : "Termeni aleși automat după frecvența lor în manual.")
                            .font(.caption).foregroundStyle(Theme.textSecondary)
                    }
                }
                .padding(16)
                .readableColumn(ReadableWidth.reading)
            }
            .scrollDismissesKeyboard(.interactively)
            .toolbar {
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button("Gata") { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) }
                }
            }
            .onAppear {
                guard !configured else { return }
                configured = true
                pageFrom = info.pageFrom
                pageTo = info.pageTo
                generate(body)
            }
        }
    }

    private func itemCard(_ i: Int) -> some View {
        let item = items[i]
        // Number the blanks in reading order so each field binds to its own answer slot.
        var nextBlank = 0
        let parts: [(offset: Int, part: ClozePart, blank: Int?)] = item.parts.enumerated().map { offset, part in
            if case .blank = part { nextBlank += 1; return (offset, part, nextBlank - 1) }
            return (offset, part, nil)
        }
        return VStack(alignment: .leading, spacing: 8) {
            Text("\(item.heading) · p. \(item.page)").font(.caption).foregroundStyle(Theme.textSecondary)
            FlowLayout(spacing: 4, lineSpacing: 8) {
                ForEach(parts, id: \.offset) { entry in
                    switch entry.part {
                    case .text(let t):
                        ForEach(Array(t.split(separator: " ", omittingEmptySubsequences: true).enumerated()), id: \.offset) { _, w in
                            Text(String(w)).font(.reading())
                        }
                    case .blank(let expected):
                        BlankField(text: binding(i, entry.blank ?? 0), expected: expected, checked: checked)
                    }
                }
            }
        }
        .surface()
    }

    private func binding(_ item: Int, _ blank: Int) -> Binding<String> {
        Binding(get: { answers.indices.contains(item) && answers[item].indices.contains(blank) ? answers[item][blank] : "" },
                set: { if answers.indices.contains(item) && answers[item].indices.contains(blank) { answers[item][blank] = $0 } })
    }

    private func generate(_ body: ChapterContent) {
        let pool = body.cloze.filter { (pageFrom...max(pageFrom, pageTo)).contains($0.page) }
        // At most one sentence per paragraph, so a set covers more of the range.
        var seen = Set<String>()
        items = pool.shuffled().filter { seen.insert($0.pid).inserted }.prefix(count).map { $0 }
        answers = items.map { Array(repeating: "", count: $0.blanks.count) }
        checked = false
    }

    private func check() {
        checked = true
        let (right, total) = tally()
        for (i, item) in items.enumerated() {
            let r = zip(item.blanks, answers[i]).filter { ClozeChecker.isCorrect(answer: $1, expected: $0) }.count
            context.insert(ClozeAttempt(pid: item.pid, chapterID: chapterID, right: r, total: item.blanks.count))
        }
        context.recordActivity(.cloze)
        context.saveOrLog("cloze")
        Haptics.answer(correct: total > 0 && Double(right) / Double(total) >= 0.6)
    }

    private func tally() -> (Int, Int) {
        var right = 0, total = 0
        for (i, item) in items.enumerated() {
            for (b, expected) in item.blanks.enumerated() {
                total += 1
                if ClozeChecker.isCorrect(answer: answers[i][b], expected: expected) { right += 1 }
            }
        }
        return (right, total)
    }
}

private struct BlankField: View {
    @Binding var text: String
    let expected: String
    let checked: Bool

    var body: some View {
        let ok = ClozeChecker.isCorrect(answer: text, expected: expected)
        VStack(alignment: .leading, spacing: 2) {
            TextField("", text: $text)
                .font(.reading())
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .disabled(checked)
                .padding(.horizontal, 6)
                .padding(.vertical, 3)
                .frame(width: max(70, min(260, CGFloat(expected.count) * 11)))
                .background(checked ? (ok ? Theme.successFill : Theme.dangerFill) : Theme.surfaceMuted,
                            in: RoundedRectangle(cornerRadius: 6))
                .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(checked ? (ok ? Theme.success : Theme.danger) : Theme.border))
                .accessibilityLabel("Spațiu liber")
                .accessibilityValue(checked ? (ok ? "corect" : "greșit, corect este \(expected)") : text)
            if checked && !ok {
                Text(expected).font(.caption.weight(.semibold)).foregroundStyle(Theme.success)
            }
        }
    }
}
