import SwiftUI

/// Chapter mindmap: centre → branches → nodes (with details), laid out left to right and joined by curves.
/// Pinch or use the buttons to zoom, tap a branch to fold it, share it as an image, or switch to the outline.
struct MindmapView: View {
    let chapterID: String
    @Environment(ContentStore.self) private var content
    @State private var collapsed: Set<Int> = []
    @State private var scale: CGFloat = 1
    @State private var pinchBase: CGFloat = 1
    @State private var contentSize: CGSize = .zero
    @State private var outline = false
    @State private var exported: Image?

    var body: some View {
        ChapterLoader(chapterID: chapterID) { info, body in
            VStack(spacing: 0) {
                HStack {
                    if body.mindmap.generated { AIBadge(model: content.index?.studyModel) } else {
                        Pill(text: "Provizorie: din titlurile secțiunilor", systemImage: "list.bullet.indent", tint: Theme.textSecondary)
                    }
                    Spacer()
                    Picker("Vizualizare", selection: $outline) {
                        Image(systemName: "point.3.connected.trianglepath.dotted").tag(false).accessibilityLabel("Hartă")
                        Image(systemName: "list.bullet.indent").tag(true).accessibilityLabel("Listă")
                    }
                    .pickerStyle(.segmented)
                    .frame(width: 110)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
                if outline {
                    outlineView(body.mindmap)
                } else {
                    canvas(body.mindmap)
                }
            }
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    if !outline {
                        Button { zoom(by: 1 / 1.25) } label: { Image(systemName: "minus.magnifyingglass") }
                            .accessibilityLabel("Micșorează")
                        Button { zoom(by: 1.25) } label: { Image(systemName: "plus.magnifyingglass") }
                            .accessibilityLabel("Mărește")
                    }
                    if let exported {
                        ShareLink(item: exported, preview: SharePreview(info.title, image: exported)) {
                            Image(systemName: "square.and.arrow.up")
                        }
                        .accessibilityLabel("Exportă imaginea")
                    }
                }
            }
            .task(id: collapsed) { exported = render(body.mindmap) }
        }
        .screenBackground()
        .navigationTitle(content.chapterInfo(chapterID)?.title ?? "Mindmap")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func zoom(by f: CGFloat) {
        withAnimation(.spring(response: 0.3)) { scale = min(2.5, max(0.35, scale * f)) }
        pinchBase = scale
    }

    private func canvas(_ m: Mindmap) -> some View {
        GeometryReader { container in
            ScrollView([.horizontal, .vertical]) {
                MindmapTree(map: m, collapsed: $collapsed)
                    .padding(24)
                    .fixedSize()
                    .onGeometryChange(for: CGSize.self) { $0.size } action: { size in
                        // First layout: fit the whole width on screen (readable minimum 0.45).
                        if contentSize == .zero, size.width > 0 {
                            scale = min(1, max(0.45, container.size.width / size.width))
                            pinchBase = scale
                        }
                        contentSize = size
                    }
                    .scaleEffect(scale, anchor: .topLeading)
                    .frame(width: contentSize.width * scale, height: contentSize.height * scale, alignment: .topLeading)
            }
            .defaultScrollAnchor(.topLeading)
            .gesture(MagnifyGesture()
                .onChanged { scale = min(2.5, max(0.35, pinchBase * $0.magnification)) }
                .onEnded { _ in pinchBase = scale })
        }
    }

    private func outlineView(_ m: Mindmap) -> some View {
        List {
            Section(m.center) {
                ForEach(Array(m.branches.enumerated()), id: \.offset) { _, b in
                    DisclosureGroup {
                        ForEach(Array(b.nodes.enumerated()), id: \.offset) { _, n in
                            VStack(alignment: .leading, spacing: 4) {
                                Text(n.title).font(.rounded(.subheadline))
                                ForEach(n.details, id: \.self) { Text("• " + $0).font(.footnote).foregroundStyle(Theme.textSecondary) }
                            }
                        }
                    } label: {
                        Text(b.title).font(.rounded(.headline))
                    }
                }
            }
        }
        .scrollContentBackground(.hidden)
    }

    @MainActor
    private func render(_ m: Mindmap) -> Image? {
        let renderer = ImageRenderer(content: MindmapTree(map: m, collapsed: .constant(collapsed)).padding(24)
            .background(Theme.background).fixedSize())
        renderer.scale = 2
        return renderer.uiImage.map { Image(uiImage: $0) }
    }
}

private struct NodeAnchorKey: PreferenceKey {
    static let defaultValue: [String: Anchor<CGRect>] = [:]
    static func reduce(value: inout [String: Anchor<CGRect>], nextValue: () -> [String: Anchor<CGRect>]) {
        value.merge(nextValue()) { $1 }
    }
}

/// The tree itself. Each box publishes its bounds; connectors are drawn from parent to child afterwards.
struct MindmapTree: View {
    let map: Mindmap
    @Binding var collapsed: Set<Int>

    var body: some View {
        HStack(alignment: .top, spacing: 56) {
            box(map.center, id: "c", style: .center)
            VStack(alignment: .leading, spacing: 18) {
                ForEach(Array(map.branches.enumerated()), id: \.offset) { bi, branch in
                    HStack(alignment: .center, spacing: 44) {
                        Button {
                            withAnimation(.spring(response: 0.35, dampingFraction: 0.85)) {
                                if collapsed.contains(bi) { collapsed.remove(bi) } else { collapsed.insert(bi) }
                            }
                            Haptics.tap()
                        } label: {
                            box(branch.title + (collapsed.contains(bi) ? "  (+\(branch.nodes.count))" : ""), id: "b\(bi)", style: .branch)
                        }
                        .buttonStyle(.plain)
                        .accessibilityHint(collapsed.contains(bi) ? "Desfășoară ramura" : "Restrânge ramura")
                        if !collapsed.contains(bi) {
                            VStack(alignment: .leading, spacing: 8) {
                                ForEach(Array(branch.nodes.enumerated()), id: \.offset) { ni, node in
                                    nodeBox(node, id: "n\(bi).\(ni)")
                                }
                            }
                        }
                    }
                }
            }
        }
        .backgroundPreferenceValue(NodeAnchorKey.self) { anchors in
            GeometryReader { geo in
                Path { path in
                    for (bi, branch) in map.branches.enumerated() {
                        connect(&path, anchors["c"], anchors["b\(bi)"], geo)
                        guard !collapsed.contains(bi) else { continue }
                        for ni in branch.nodes.indices { connect(&path, anchors["b\(bi)"], anchors["n\(bi).\(ni)"], geo) }
                    }
                }
                .stroke(Theme.accent.opacity(0.55), style: StrokeStyle(lineWidth: 2, lineCap: .round))
            }
        }
    }

    private func connect(_ path: inout Path, _ from: Anchor<CGRect>?, _ to: Anchor<CGRect>?, _ geo: GeometryProxy) {
        guard let from, let to else { return }
        let a = geo[from], b = geo[to]
        let start = CGPoint(x: a.maxX, y: a.midY), end = CGPoint(x: b.minX, y: b.midY)
        let dx = (end.x - start.x) / 2
        path.move(to: start)
        path.addCurve(to: end, control1: CGPoint(x: start.x + dx, y: start.y), control2: CGPoint(x: end.x - dx, y: end.y))
    }

    enum BoxStyle { case center, branch }

    private func box(_ text: String, id: String, style: BoxStyle) -> some View {
        Text(text)
            .font(style == .center ? .rounded(.headline, weight: .bold) : .rounded(.subheadline, weight: .semibold))
            .foregroundStyle(style == .center ? Theme.onAccent : Theme.textPrimary)
            .multilineTextAlignment(.leading)
            .frame(maxWidth: style == .center ? 180 : 200, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .background(style == .center ? Theme.accent : Theme.accent.opacity(0.12),
                        in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .anchorPreference(key: NodeAnchorKey.self, value: .bounds) { [id: $0] }
    }

    private func nodeBox(_ node: MindmapNode, id: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(node.title).font(.rounded(.footnote, weight: .semibold)).foregroundStyle(Theme.textPrimary)
            ForEach(node.details, id: \.self) { d in
                Text("• " + d).font(.caption).foregroundStyle(Theme.textSecondary)
            }
        }
        .frame(maxWidth: 240, alignment: .leading)
        .fixedSize(horizontal: false, vertical: true)
        .padding(10)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(Theme.border))
        .anchorPreference(key: NodeAnchorKey.self, value: .bounds) { [id: $0] }
        .accessibilityElement(children: .combine)
    }
}
