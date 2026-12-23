import SwiftUI
import UIKit

/// Type ramp. All fonts are built from text styles, so they follow Dynamic Type.
extension Font {
    /// SF Pro Rounded for titles and headers.
    static func rounded(_ style: Font.TextStyle, weight: Font.Weight = .semibold) -> Font {
        .system(style, design: .rounded, weight: weight)
    }

    /// New York serif for long passages from the manual and AI summaries.
    static func reading(_ style: Font.TextStyle = .body) -> Font {
        .system(style, design: .serif)
    }
}

extension UIFont {
    /// UIKit counterpart of `Font.reading`, for the selectable text view. Scales with Dynamic Type.
    static func readingFont(_ style: UIFont.TextStyle = .body) -> UIFont {
        let base = UIFont.preferredFont(forTextStyle: style)
        guard let serif = base.fontDescriptor.withDesign(.serif) else { return base }
        return UIFontMetrics(forTextStyle: style).scaledFont(for: UIFont(descriptor: serif, size: base.pointSize))
    }
}
