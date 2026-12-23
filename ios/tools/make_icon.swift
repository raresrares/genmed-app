// Renders the 1024×1024 genMed app icon: "GM" in SF Pro Rounded on Deep Eucalyptus, with a terracotta bar.
// The in-app LogoMark view (GenMed/Theme/LogoMark.swift) draws the same mark.
// Usage: swift tools/make_icon.swift GenMed/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon.png
import AppKit
import CoreGraphics
import CoreText

let size: CGFloat = 1024
let space = CGColorSpace(name: CGColorSpace.sRGB)!
let ctx = CGContext(data: nil, width: Int(size), height: Int(size), bitsPerComponent: 8, bytesPerRow: 0, space: space,
                    bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!

func rgb(_ hex: UInt32) -> CGColor {
    CGColor(srgbRed: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
}

// Background: soft vertical gradient of the accent (iOS applies the rounded mask).
let gradient = CGGradient(colorsSpace: space, colors: [rgb(0x26857D), rgb(0x175650)] as CFArray, locations: [0, 1])!
ctx.drawLinearGradient(gradient, start: CGPoint(x: 0, y: size), end: .zero, options: [])

// "GM" in SF Pro Rounded, heavy.
var font = NSFont.systemFont(ofSize: 470, weight: .heavy)
if let rounded = font.fontDescriptor.withDesign(.rounded) { font = NSFont(descriptor: rounded, size: 470) ?? font }
let attributes: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: NSColor(cgColor: rgb(0xF7F5F0))!,
                                                 .kern: -12]
let line = CTLineCreateWithAttributedString(NSAttributedString(string: "GM", attributes: attributes))
let bounds = CTLineGetBoundsWithOptions(line, .useGlyphPathBounds)
let barHeight: CGFloat = 46, gap: CGFloat = 70
let blockHeight = bounds.height + gap + barHeight
let baseY = (size - blockHeight) / 2 + barHeight + gap - bounds.minY
ctx.textPosition = CGPoint(x: (size - bounds.width) / 2 - bounds.minX, y: baseY)
CTLineDraw(line, ctx)

// Terracotta bar under the letters.
let barWidth = bounds.width * 0.42
ctx.setFillColor(rgb(0xC85A32))
ctx.addPath(CGPath(roundedRect: CGRect(x: (size - barWidth) / 2, y: (size - blockHeight) / 2, width: barWidth, height: barHeight),
                   cornerWidth: barHeight / 2, cornerHeight: barHeight / 2, transform: nil))
ctx.fillPath()

let image = ctx.makeImage()!
let rep = NSBitmapImageRep(cgImage: image)
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
print("wrote", CommandLine.arguments[1])
