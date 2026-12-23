import SwiftUI

/// The genMed mark: "GM" with a terracotta bar, on the accent colour. Same design as the app icon
/// (tools/make_icon.swift), drawn as vectors so it stays sharp at any size and follows dark mode.
struct LogoMark: View {
    var size: CGFloat = 64

    var body: some View {
        RoundedRectangle(cornerRadius: size * 0.225, style: .continuous)
            .fill(LinearGradient(colors: [Color(light: 0x26857D, dark: 0x2E968D), Color(light: 0x175650, dark: 0x1F6E68)],
                                 startPoint: .top, endPoint: .bottom))
            .frame(width: size, height: size)
            .overlay {
                VStack(spacing: size * 0.07) {
                    Text("GM")
                        .font(.system(size: size * 0.46, weight: .heavy, design: .rounded))
                        .kerning(-size * 0.012)
                        .foregroundStyle(Color(light: 0xF7F5F0, dark: 0xF7F5F0))
                    Capsule()
                        .fill(Theme.terracotta)
                        .frame(width: size * 0.25, height: size * 0.045)
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("genMed")
    }
}
