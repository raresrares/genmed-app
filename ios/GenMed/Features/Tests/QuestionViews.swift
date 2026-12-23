import SwiftData
import SwiftUI

/// Visual state of one option row.
enum OptionMark {
    case idle, selected
    /// After correction: whether the option is correct and whether the student marked it.
    case revealed(correct: Bool, marked: Bool)
}

struct OptionRow: View {
    let letter: String
    let text: String
    let mark: OptionMark
    let multiple: Bool
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(alignment: .top, spacing: 12) {
                Text(letter)
                    .font(.rounded(.subheadline, weight: .bold))
                    .frame(width: 30, height: 30)
                    .foregroundStyle(letterForeground)
                    .background(letterBackground, in: multiple ? AnyShape(RoundedRectangle(cornerRadius: 7)) : AnyShape(Circle()))
                Text(text)
                    .font(.body)
                    .foregroundStyle(Theme.textPrimary)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                if let icon = statusIcon {
                    Image(systemName: icon.name).foregroundStyle(icon.color).font(.title3)
                }
            }
            .padding(12)
            .background(rowBackground, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(rowBorder, lineWidth: borderWidth))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Varianta \(letter): \(text)")
        .accessibilityValue(accessibilityValue)
        .accessibilityAddTraits(isMarked ? .isSelected : [])
    }

    private var isMarked: Bool {
        switch mark {
        case .selected: true
        case .revealed(_, let marked): marked
        case .idle: false
        }
    }

    private var letterForeground: Color { isMarked ? Theme.onAccent : Theme.accent }
    private var letterBackground: Color {
        switch mark {
        case .revealed(let correct, let marked) where marked: correct ? Theme.success : Theme.danger
        case .selected: Theme.accent
        default: Theme.accent.opacity(0.12)
        }
    }

    private var rowBackground: Color {
        switch mark {
        case .revealed(true, _): Theme.successFill
        case .revealed(false, true): Theme.dangerFill
        default: Theme.surface
        }
    }

    private var rowBorder: Color {
        switch mark {
        case .selected: Theme.accent
        case .revealed(true, _): Theme.success.opacity(0.5)
        case .revealed(false, true): Theme.danger.opacity(0.5)
        default: Theme.border
        }
    }

    private var borderWidth: CGFloat { if case .selected = mark { 2 } else { 1 } }

    private var statusIcon: (name: String, color: Color)? {
        guard case .revealed(let correct, let marked) = mark else { return nil }
        if correct { return (marked ? "checkmark.circle.fill" : "checkmark.circle", Theme.success) }
        return marked ? ("xmark.circle.fill", Theme.danger) : nil
    }

    private var accessibilityValue: String {
        switch mark {
        case .idle: ""
        case .selected: "marcată"
        case .revealed(let correct, let marked):
            (correct ? "corectă" : "greșită") + (marked ? ", marcată de tine" : ", nemarcată")
        }
    }
}

/// Stem, type and source line of a question.
struct QuestionHeader: View {
    let number: Int
    let total: Int
    let record: QuestionRecord
    @Environment(ContentStore.self) private var content

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                Pill(text: record.typeLabel, tint: record.isSingleAnswer ? Theme.accent : Theme.terracotta)
                    .accessibilityLabel(record.typeDescription)
                if record.source != .bank { Pill(text: record.author.map { "de \($0)" } ?? record.source.label, systemImage: "person") }
                Spacer()
                Text("\(number) / \(total)").font(.rounded(.footnote)).foregroundStyle(Theme.textSecondary)
            }
            Text(record.stem)
                .font(.rounded(.title3, weight: .semibold))
                .foregroundStyle(Theme.textPrimary)
                .fixedSize(horizontal: false, vertical: true)
            if let ch = record.chapterID.flatMap(content.chapterInfo) {
                Text(ch.title + (record.page.map { " · p. \($0)" } ?? ""))
                    .font(.footnote).foregroundStyle(Theme.textSecondary)
            }
        }
    }
}

/// Correction: right answer, explanation, the manual quote behind every option, and the source.
struct ExplanationPanel: View {
    let record: QuestionRecord
    /// Options and evidence in screen order.
    let options: [String]
    let evidence: [String]
    let correctLetters: [String]
    let result: GradeResult?
    @Environment(ContentStore.self) private var content
    @State private var showSource = false
    @State private var addCard = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let result {
                HStack {
                    Image(systemName: result.exact ? "checkmark.seal.fill" : "xmark.seal.fill")
                        .foregroundStyle(result.exact ? Theme.success : Theme.danger)
                    Text(result.exact ? "Corect" : "Greșit").font(.rounded(.headline))
                    Spacer()
                    Text("\(result.points.formatted()) / \(result.maxPoints.formatted()) puncte")
                        .font(.rounded(.subheadline)).foregroundStyle(Theme.textSecondary)
                }
                .accessibilityElement(children: .combine)
            }
            Text("Răspuns corect: \(correctLetters.joined(separator: ", "))").font(.rounded(.subheadline))
            if !record.explanation.isEmpty {
                Text(record.explanation).font(.reading()).foregroundStyle(Theme.textPrimary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if evidence.contains(where: { !$0.isEmpty }) {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Ce spune manualul").font(.rounded(.subheadline)).foregroundStyle(Theme.textSecondary)
                    ForEach(Array(evidence.enumerated()), id: \.offset) { i, quote in
                        if !quote.isEmpty {
                            HStack(alignment: .top, spacing: 8) {
                                Text(Letters.ordered[i]).font(.rounded(.caption, weight: .bold))
                                    .foregroundStyle(correctLetters.contains(Letters.ordered[i]) ? Theme.success : Theme.textSecondary)
                                    .frame(width: 16)
                                Text("„\(quote)”").font(.reading(.callout)).italic().foregroundStyle(Theme.textPrimary)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                        }
                    }
                }
                .padding(12)
                .background(Theme.surfaceMuted, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            }
            HStack(spacing: 10) {
                if let pid = record.pid, let ch = record.chapterID {
                    Button { showSource = true } label: { Label("Sursa", systemImage: "book.closed") }
                        .sheet(isPresented: $showSource) {
                            SourcePassageSheet(citation: content.citation(chapterID: ch, heading: record.heading, page: record.page,
                                                                          pid: pid, quote: nil))
                        }
                }
                Button { addCard = true } label: { Label("Flashcard", systemImage: "rectangle.badge.plus") }
                    .sheet(isPresented: $addCard) {
                        CardEditorSheet(card: nil, preset: CardDraft(front: record.stem + "\n\n" + options.enumerated()
                                                                         .map { "\(Letters.ordered[$0.offset]). \($0.element)" }.joined(separator: "\n"),
                                                                     back: "Corect: \(correctLetters.joined(separator: ", "))\n\n\(record.explanation)",
                                                                     chapterID: record.chapterID, pid: record.pid, page: record.page))
                    }
            }
            .font(.rounded(.subheadline, weight: .medium))
            .buttonStyle(.bordered)
            if record.source == .bank {
                Text("Grilă și explicație generate automat din manual. Verifică în sursă.")
                    .font(.caption).foregroundStyle(Theme.textSecondary)
            }
        }
        .surface()
    }
}

/// The original paragraph a question, card or note comes from, with selection-to-note/flashcard.
struct SourcePassageSheet: View {
    let citation: Citation
    @Environment(ContentStore.self) private var content
    @Environment(\.dismiss) private var dismiss
    @State private var paragraph: Paragraph?
    @State private var failed: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Text(citation.bookTitle).font(.rounded(.headline))
                    Text(citation.chapterTitle).font(.subheadline).foregroundStyle(Theme.textSecondary)
                    if let heading = paragraph?.heading ?? citation.heading {
                        Text(heading).font(.rounded(.subheadline)).foregroundStyle(Theme.accent)
                    }
                    if let p = paragraph {
                        SelectableTextView(text: p.text, highlight: citation.quote,
                                           source: .init(chapterID: citation.chapterID, pid: p.pid, page: p.page, heading: p.heading))
                        Text("Pagina \(p.page) din fișierul capitolului.").font(.footnote).foregroundStyle(Theme.textSecondary)
                    } else if let failed {
                        Text(failed).foregroundStyle(Theme.danger)
                    } else {
                        ProgressView()
                    }
                }
                .padding(20)
            }
            .screenBackground()
            .navigationTitle("Sursa")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Gata") { dismiss() } } }
            .task {
                do {
                    let body = try await content.chapter(citation.chapterID)
                    paragraph = body.paragraphs.first { $0.pid == citation.pid }
                    if paragraph == nil { failed = "Paragraful nu a fost găsit în conținut." }
                } catch {
                    failed = error.localizedDescription
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}
