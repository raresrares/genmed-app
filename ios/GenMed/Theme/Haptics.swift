import UIKit

/// Subtle haptic feedback for card flips and answers. Respects the system setting automatically
/// (UIKit generators do nothing when haptics are off or unsupported).
@MainActor
enum Haptics {
    static func tap() {
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
    }

    static func flip() {
        UIImpactFeedbackGenerator(style: .soft).impactOccurred(intensity: 0.8)
    }

    static func selection() {
        UISelectionFeedbackGenerator().selectionChanged()
    }

    static func answer(correct: Bool) {
        UINotificationFeedbackGenerator().notificationOccurred(correct ? .success : .error)
    }

    static func warning() {
        UINotificationFeedbackGenerator().notificationOccurred(.warning)
    }
}
