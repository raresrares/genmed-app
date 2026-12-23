import SwiftUI
import UIKit

/// "Botanical Scrubs & Warm Parchment": a low-glare palette for long reading sessions.
/// Every colour has a light and a dark value; nothing here flips automatically.
enum Theme {
    /// Warm Alabaster / Deep Slate Charcoal.
    static let background = Color(light: 0xF7F5F0, dark: 0x141918)
    /// Soft Linen surfaces for cards.
    static let surface = Color(light: 0xFFFFFF, dark: 0x1E2625)
    /// Slightly recessed surface for grouped content inside a card.
    static let surfaceMuted = Color(light: 0xF1EEE7, dark: 0x19201F)
    /// 1 pt card borders.
    static let border = Color(light: 0xE2DFD7, dark: 0x2D3836)
    /// Deep Eucalyptus / Surgical Teal.
    static let accent = Color(light: 0x1F6E68, dark: 0x3BA39B)
    /// Text or icons placed on top of `accent`.
    static let onAccent = Color(light: 0xFFFFFF, dark: 0x0E1413)
    /// Muted Terracotta: high-yield warnings, the study streak. Used sparingly.
    static let terracotta = Color(light: 0xC85A32, dark: 0xE07A54)

    /// Status colours are reserved for right/wrong answers and always ship with an icon and a label.
    static let success = Color(light: 0x2E7D32, dark: 0x7CC47F)
    static let danger = Color(light: 0xB3261E, dark: 0xF2867D)
    static let successFill = Color(light: 0xE6F2E6, dark: 0x1D3120)
    static let dangerFill = Color(light: 0xFBE9E7, dark: 0x3A2220)

    static let textPrimary = Color(light: 0x1C2321, dark: 0xE6EAE8)
    static let textSecondary = Color(light: 0x5A6461, dark: 0xA3AEAB)

    static let cornerRadius: CGFloat = 14
}

extension Color {
    /// A dynamic colour that resolves per trait collection (light/dark, increased contrast handled by the system).
    init(light: UInt32, dark: UInt32) {
        self.init(uiColor: UIColor { traits in
            UIColor(rgb: traits.userInterfaceStyle == .dark ? dark : light)
        })
    }
}

extension UIColor {
    convenience init(rgb: UInt32) {
        self.init(red: CGFloat((rgb >> 16) & 0xFF) / 255,
                  green: CGFloat((rgb >> 8) & 0xFF) / 255,
                  blue: CGFloat(rgb & 0xFF) / 255,
                  alpha: 1)
    }
}
