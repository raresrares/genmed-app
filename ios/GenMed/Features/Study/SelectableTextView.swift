import SwiftData
import SwiftUI
import UIKit

/// Where a selection came from, so notes and cards keep their citation.
struct PassageSource: Hashable {
    let chapterID: String
    let pid: String?
    let page: Int?
    let heading: String?
}

/// Read-only serif text with native selection. The edit menu gets two extra actions, "Notiță" and
/// "Flashcard", which open editors pre-filled with the selected passage and its source.
struct SelectableTextView: View {
    let text: String
    var highlight: String?
    let source: PassageSource
    @State private var draft: SelectionDraft?

    struct SelectionDraft: Identifiable {
        let id = UUID()
        let text: String
        let kind: Kind
        enum Kind { case note, card }
    }

    var body: some View {
        SelectableTextRepresentable(text: text, highlight: highlight) { selected, kind in
            draft = SelectionDraft(text: selected, kind: kind)
        }
        .sheet(item: $draft) { d in
            switch d.kind {
            case .note:
                NoteEditorSheet(note: nil, preset: NoteDraft(title: source.heading ?? "", body: "„\(d.text)”",
                                                             chapterID: source.chapterID, pid: source.pid, page: source.page))
            case .card:
                CardEditorSheet(card: nil, preset: CardDraft(front: "", back: d.text, chapterID: source.chapterID,
                                                             pid: source.pid, page: source.page))
            }
        }
    }
}

private struct SelectableTextRepresentable: UIViewRepresentable {
    let text: String
    let highlight: String?
    let onAction: (String, SelectableTextView.SelectionDraft.Kind) -> Void

    func makeUIView(context: Context) -> UITextView {
        let v = UITextView()
        v.isEditable = false
        v.isSelectable = true
        v.isScrollEnabled = false
        v.backgroundColor = .clear
        v.textContainerInset = .zero
        v.textContainer.lineFragmentPadding = 0
        v.adjustsFontForContentSizeCategory = true
        v.delegate = context.coordinator
        v.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        return v
    }

    func updateUIView(_ v: UITextView, context: Context) {
        context.coordinator.onAction = onAction
        let style = NSMutableParagraphStyle()
        style.lineSpacing = 4
        let attributed = NSMutableAttributedString(string: text, attributes: [
            .font: UIFont.readingFont(),
            .foregroundColor: UIColor(Theme.textPrimary),
            .paragraphStyle: style,
        ])
        if let highlight, !highlight.isEmpty {
            let range = (text as NSString).range(of: highlight, options: [.caseInsensitive, .diacriticInsensitive])
            if range.location != NSNotFound {
                attributed.addAttribute(.backgroundColor, value: UIColor(Theme.accent).withAlphaComponent(0.18), range: range)
            }
        }
        if v.attributedText != attributed { v.attributedText = attributed }
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UITextView, context: Context) -> CGSize? {
        let width = proposal.width ?? UIScreen.main.bounds.width - 32
        let size = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))
        return CGSize(width: width, height: ceil(size.height))
    }

    func makeCoordinator() -> Coordinator { Coordinator(onAction: onAction) }

    final class Coordinator: NSObject, UITextViewDelegate {
        var onAction: (String, SelectableTextView.SelectionDraft.Kind) -> Void

        init(onAction: @escaping (String, SelectableTextView.SelectionDraft.Kind) -> Void) {
            self.onAction = onAction
        }

        func textView(_ textView: UITextView, editMenuForTextIn range: NSRange, suggestedActions: [UIMenuElement]) -> UIMenu? {
            guard range.length > 0, let selected = (textView.text as NSString?)?.substring(with: range) else { return nil }
            let note = UIAction(title: "Notiță", image: UIImage(systemName: "note.text.badge.plus")) { [weak self] _ in
                self?.onAction(selected, .note)
            }
            let card = UIAction(title: "Flashcard", image: UIImage(systemName: "rectangle.badge.plus")) { [weak self] _ in
                self?.onAction(selected, .card)
            }
            return UIMenu(children: [note, card] + suggestedActions)
        }
    }
}
