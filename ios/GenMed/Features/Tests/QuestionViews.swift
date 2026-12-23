import SwiftData
import SwiftUI

/// Visual state of one option row.
enum OptionMark {
    case idle, selected
    case revealed(correct: Bool, marked: Bool)
}

struct OptionRow: View {
    let letter: String
    let text: String
    let mark: OptionMark
    let multiple: Bool
    var struck: Bool = false
    var onToggleStrike: (() -> Void)? = nil
    var action: () -> Void

    var body: some View {
        HStack(spacing: 6) {
            Button(action: action) {
                HStack(alignment: .top, spacing: 12) {
                    Text(letter)
                        .font(.rounded(.subheadline, weight: .bold))
                        .frame(width: 30, height: 30)
                        .foregroundStyle(letterForeground)
                        .background(letterBackground, in: multiple ? AnyShape(RoundedRectangle(cornerRadius: 7)) : AnyShape(Circle()))
                    Text(text)
                        .font(.body)
                        .strikethrough(struck && !isRevealed, color: Theme.textSecondary)
                        .foregroundStyle(struck && !isRevealed ? Theme.textSecondary : Theme.textPrimary)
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
                .opacity(struck && !isRevealed ? 0.55 : 1.0)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Varianta \(letter): \(text)")
            .accessibilityValue(accessibilityValue)
            .accessibilityAddTraits(isMarked ? .isSelected : [])

            if !isRevealed, let onToggleStrike {
                Button(action: onToggleStrike) {
                    Image(systemName: "strikethrough")
                        .font(.footnote)
                        .frame(width: 32, height: 40)
                        .foregroundStyle(struck ? Theme.terracotta : Theme.textSecondary)
                        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 10))
                        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(struck ? Theme.terracotta : Theme.border))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(struck ? "Anulează tăierea variantei \(letter)" : "Taie varianta \(letter)")
            }
        }
    }

    private var isRevealed: Bool {
        if case .revealed = mark { return true }
        return false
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
        case .idle: struck ? "tăiată" : ""
        case .selected: "marcată"
        case .revealed(let correct, let marked):
            (correct ? "corectă" : "greșită") + (marked ? ", marcată de tine" : ", nemarcată")
        }
    }
}

/// Stem, type, pattern badges, and official printed page reference of a question.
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
                if record.kind == "multihop" { Pill(text: "Integrativă", tint: Theme.accent) }
                if record.pattern == "negation" { Pill(text: "Negație", tint: Theme.terracotta) }
                if record.source != .bank { Pill(text: record.author.map { "de \($0)" } ?? record.source.label, systemImage: "person") }
                Spacer()
                Text("\(number) / \(total)").font(.rounded(.footnote)).foregroundStyle(Theme.textSecondary)
            }
            Text(record.stem)
                .font(.rounded(.title3, weight: .semibold))
                .foregroundStyle(Theme.textPrimary)
                .fixedSize(horizontal: false, vertical: true)
            if let ch = record.chapterID.flatMap(content.chapterInfo) {
                let b = content.book(ch.book)?.short ?? ch.book
                Text("\(b) · \(ch.title)" + (record.page.map { " · p. \($0)" } ?? ""))
                    .font(.footnote).foregroundStyle(Theme.textSecondary)
            }
        }
    }
}

/// UWorld-style Correction Panel: verdict, 10s objective, per-option A-E rationales, Concept Card, Report Error.
struct ExplanationPanel: View {
    let record: QuestionRecord
    let options: [String]
    let evidence: [String]
    let correctLetters: [String]
    let result: GradeResult?
    @Environment(ContentStore.self) private var content
    @Environment(CommunityService.self) private var community
    @State private var showConcept = false
    @State private var addCard = false
    @State private var showReport = false
    @State private var uaskAnswer: String?
    @State private var uaskBusy = false
    @State private var uaskError: String?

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
                VStack(alignment: .leading, spacing: 4) {
                    Text("OBIECTIV DE 10 SECUNDE").font(.caption.weight(.bold)).foregroundStyle(Theme.accent)
                    Text(record.explanation).font(.reading()).foregroundStyle(Theme.textPrimary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.accent.opacity(0.08), in: RoundedRectangle(cornerRadius: 8))
            }
            if evidence.contains(where: { !$0.isEmpty }) {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Analiză pe variante (A–E)").font(.rounded(.subheadline)).foregroundStyle(Theme.textSecondary)
                    ForEach(Array(evidence.enumerated()), id: \.offset) { i, rationale in
                        if !rationale.isEmpty {
                            HStack(alignment: .top, spacing: 8) {
                                Text(Letters.ordered[i]).font(.rounded(.caption, weight: .bold))
                                    .foregroundStyle(correctLetters.contains(Letters.ordered[i]) ? Theme.success : Theme.textSecondary)
                                    .frame(width: 16)
                                Text(rationale).font(.footnote).foregroundStyle(Theme.textPrimary)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                        }
                    }
                }
                .padding(12)
                .background(Theme.surfaceMuted, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            }

            if community.isSignedIn {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Întreabă UAsk AI").font(.caption.weight(.semibold)).foregroundStyle(Theme.textSecondary)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            uaskChip("De ce sunt greșite distractorii?", prompt: "Explică pe scurt de ce variantele greșite sunt false.")
                            uaskChip("Compară în tabel", prompt: "Fă un tabel comparativ scurt între conceptele din această grilă.")
                            uaskChip("Mnemonic", prompt: "Propune un mnemonic scurt în română pentru variantele corecte.")
                        }
                    }
                    if uaskBusy { ProgressView() }
                    if let uaskError { Text(uaskError).font(.caption).foregroundStyle(Theme.terracotta) }
                    if let uaskAnswer {
                        Text(uaskAnswer).font(.reading(.callout)).padding(10)
                            .background(Theme.surfaceMuted, in: RoundedRectangle(cornerRadius: 8))
                    }
                }
            }

            HStack(spacing: 8) {
                if let ch = record.chapterID {
                    Button { showConcept = true } label: { Label("Concept", systemImage: "book.closed") }
                        .sheet(isPresented: $showConcept) {
                            SourcePassageSheet(citation: content.citation(chapterID: ch, heading: record.heading, page: record.page,
                                                                          pid: record.pid, quote: nil))
                        }
                }
                Button { addCard = true } label: { Label("Flashcard", systemImage: "rectangle.badge.plus") }
                    .sheet(isPresented: $addCard) {
                        CardEditorSheet(card: nil, preset: CardDraft(front: record.stem + "\n\n" + options.enumerated()
                                                                         .map { "\(Letters.ordered[$0.offset]). \($0.element)" }.joined(separator: "\n"),
                                                                     back: "Corect: \(correctLetters.joined(separator: ", "))\n\n\(record.explanation)",
                                                                     chapterID: record.chapterID, pid: record.pid, page: record.page))
                    }
                Button { showReport = true } label: { Label("Raportează", systemImage: "flag") }
                    .sheet(isPresented: $showReport) { ReportQuestionSheet(record: record) }
            }
            .font(.rounded(.footnote, weight: .medium))
            .buttonStyle(.bordered)
        }
        .surface()
    }

    private func uaskChip(_ title: String, prompt: String) -> some View {
        Button(title) {
            Task {
                uaskBusy = true; uaskError = nil; defer { uaskBusy = false }
                let full = "Grila: \(record.stem)\nCorecte: \(correctLetters.joined(separator: ", ")). \(prompt)"
                do { uaskAnswer = try await community.askUAsk(question: full, mode: "simplified", cid: record.chapterID).answer }
                catch { uaskError = error.localizedDescription }
            }
        }
        .font(.caption)
        .buttonStyle(.bordered)
    }
}

/// Legal-scrubbed AMBOSS Concept Card Sheet (replaces raw textbook passage display everywhere).
struct SourcePassageSheet: View {
    let citation: Citation
    @Environment(ContentStore.self) private var content
    @Environment(\.dismiss) private var dismiss
    @State private var concept: ConceptCard?
    @State private var loaded = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Text(citation.bookTitle).font(.rounded(.headline))
                    Text(citation.chapterTitle + (citation.page.map { " · p. \($0) (manual tipărit)" } ?? ""))
                        .font(.subheadline).foregroundStyle(Theme.textSecondary)
                    if let c = concept {
                        Text(c.title).font(.rounded(.title3, weight: .semibold)).foregroundStyle(Theme.accent)
                        if let cutoffs = c.cutoffs, !cutoffs.isEmpty {
                            VStack(alignment: .leading, spacing: 6) {
                                Text("Valori prag & cifre").font(.caption.weight(.bold)).foregroundStyle(Theme.terracotta)
                                ForEach(cutoffs, id: \.self) { Text("• " + $0).font(.callout) }
                            }
                            .surface(padding: 12)
                        }
                        ForEach(c.bullets, id: \.self) { b in
                            Text("• " + b).font(.reading(.callout)).fixedSize(horizontal: false, vertical: true)
                        }
                    } else if loaded {
                        Text("Verifică detaliile complete în manualul tipărit la pagina indicată.")
                            .font(.callout).foregroundStyle(Theme.textSecondary)
                    } else {
                        ProgressView()
                    }
                }
                .padding(20)
            }
            .screenBackground()
            .navigationTitle("Card concept")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Gata") { dismiss() } } }
            .task {
                if let body = try? await content.chapter(citation.chapterID), let list = body.concepts {
                    concept = list.first { $0.title.lowercased() == citation.heading?.lowercased() }
                        ?? list.first { c in citation.page.map { c.printedPages.contains($0) } ?? false }
                        ?? list.first
                }
                loaded = true
            }
        }
        .presentationDetents([.medium, .large])
    }
}

struct ConceptCardSheet: View {
    let chapterID: String
    let concept: ConceptCard
    @Environment(ContentStore.self) private var content
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if let ch = content.chapterInfo(chapterID) {
                        Text("\(content.book(ch.book)?.short ?? ch.book) · \(ch.title) · p. \(concept.printedPages.map(String.init).joined(separator: ", "))")
                            .font(.footnote).foregroundStyle(Theme.textSecondary)
                    }
                    Text(concept.title).font(.rounded(.title3, weight: .bold))
                    if let cutoffs = concept.cutoffs, !cutoffs.isEmpty {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Valori prag & cifre").font(.caption.weight(.bold)).foregroundStyle(Theme.terracotta)
                            ForEach(cutoffs, id: \.self) { Text("• " + $0).font(.callout) }
                        }
                        .surface(padding: 12)
                    }
                    ForEach(concept.bullets, id: \.self) { b in
                        Text("• " + b).font(.reading(.callout)).fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(20)
            }
            .screenBackground()
            .navigationTitle("Card concept")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Gata") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
    }
}

struct ReportQuestionSheet: View {
    let record: QuestionRecord
    @Environment(CommunityService.self) private var community
    @Environment(\.dismiss) private var dismiss
    @State private var reason = "wrong_key"
    @State private var note = ""
    @State private var status: String?

    var body: some View {
        NavigationStack {
            Form {
                Picker("Motiv", selection: $reason) {
                    Text("Barem / răspuns corect greșit").tag("wrong_key")
                    Text("Enunț sau variantă ambiguă").tag("ambiguous")
                    Text("Pagină din manual incorectă").tag("wrong_page")
                    Text("Greșeală de tastare").tag("typo")
                }
                TextField("Detalii opționale…", text: $note, axis: .vertical).lineLimit(3...6)
                if let status { Text(status).font(.footnote).foregroundStyle(Theme.accent) }
            }
            .navigationTitle("Raportează eroare")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Anulează") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Trimite") {
                        Task {
                            try? await community.reportQuestion(qid: record.id, chapter: record.chapterID ?? "",
                                                                page: record.page, reason: reason, note: note)
                            dismiss()
                        }
                    }
                }
            }
        }
        .presentationDetents([.medium])
    }
}
