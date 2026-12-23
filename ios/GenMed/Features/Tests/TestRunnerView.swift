import SwiftData
import SwiftUI

struct TestRunnerView: View {
    let testID: UUID
    @Environment(ContentStore.self) private var content
    @Environment(\.modelContext) private var context
    @State private var model: TestRunnerModel?
    @State private var missing = false

    var body: some View {
        Group {
            if let model {
                TestRunnerScreen(model: model)
            } else if missing {
                ContentUnavailableView("Testul nu mai există", systemImage: "questionmark.folder")
            } else {
                ProgressView()
            }
        }
        .onAppear {
            guard model == nil else { return }
            let id = testID
            var d = FetchDescriptor<TestSession>(predicate: #Predicate { $0.id == id })
            d.fetchLimit = 1
            if let session = (try? context.fetch(d))?.first {
                model = TestRunnerModel(session: session, resolver: QuestionResolver(content: content, context: context),
                                        context: context)
            } else {
                missing = true
            }
        }
    }
}

private struct TestRunnerScreen: View {
    let model: TestRunnerModel
    @Environment(Router.self) private var router
    @State private var showNavigator = false
    @State private var confirmFinish = false
    /// Set when "end test" is chosen in the grid sheet: the dialog can only appear once the sheet is gone.
    @State private var finishAfterSheet = false
    @State private var struckByQid: [String: Set<String>] = [:]
    @State private var hintShown: Set<String> = []

    var body: some View {
        VStack(spacing: 0) {
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        if let record = model.record {
                            QuestionHeader(number: model.index + 1, total: model.count, record: record)
                                .id("top")
                            optionList(record)
                            if model.isRevealed {
                                ExplanationPanel(record: record, options: model.options(of: record),
                                                 evidence: model.evidence(of: record),
                                                 correctLetters: model.correctScreenLetters(of: record).sorted(),
                                                 result: model.answer.map { GradeResult(exact: $0.exact, points: $0.points, maxPoints: $0.maxPoints) })
                                    .transition(.move(edge: .bottom).combined(with: .opacity))
                            }
                        } else {
                            ContentUnavailableView("Grila nu mai există", systemImage: "trash",
                                                   description: Text("A fost ștearsă după ce ai început testul."))
                        }
                    }
                    .padding(16)
                    .readableColumn(ReadableWidth.reading)
                    .animation(.spring(response: 0.35, dampingFraction: 0.85), value: model.isRevealed)
                }
                .onChange(of: model.index) { _, _ in withAnimation { proxy.scrollTo("top", anchor: .top) } }
            }
            bottomBar
        }
        .screenBackground()
        .navigationTitle(model.session.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) { timerView }
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button { model.toggleFlag() } label: {
                    Image(systemName: model.isFlagged ? "flag.fill" : "flag")
                }
                .tint(Theme.terracotta)
                .accessibilityLabel(model.isFlagged ? "Elimină marcajul" : "Marchează pentru revenire")
                Button { showNavigator = true } label: { Image(systemName: "square.grid.3x3") }
                    .accessibilityLabel("Toate grilele")
            }
        }
        .sheet(isPresented: $showNavigator, onDismiss: {
            if finishAfterSheet {
                finishAfterSheet = false
                confirmFinish = true
            }
        }) { navigator }
        .toolbar(.hidden, for: .tabBar)
        .confirmationDialog("Închei testul?", isPresented: $confirmFinish, titleVisibility: .visible) {
            Button("Încheie și vezi rezultatele") { finish() }
            Button("Continuă testul", role: .cancel) {}
        } message: {
            let missing = model.count - model.answeredCount
            Text(missing > 0 ? "Ai \(missing) grile fără răspuns; vor primi 0 puncte." : "Ai răspuns la toate grilele.")
        }
        // Hardware keyboard: A–E select, Return checks or advances.
        .background {
            Group {
                ForEach(Letters.ordered, id: \.self) { L in
                    Button("") { model.toggle(L) }.keyboardShortcut(KeyEquivalent(Character(L.lowercased())), modifiers: [])
                }
                Button("") { primaryAction() }.keyboardShortcut(.return, modifiers: [])
            }
            .opacity(0)
            .accessibilityHidden(true)
        }
        .onAppear {
            // An exam whose time ran out while the app was closed ends on reopening.
            if let left = model.remaining, left <= 0 { finish() }
        }
    }

    private func optionList(_ record: QuestionRecord) -> some View {
        let options = model.options(of: record)
        let correct = model.correctScreenLetters(of: record)
        let struck = struckByQid[record.id] ?? []
        let hintOpen = hintShown.contains(record.id)
        return VStack(alignment: .leading, spacing: 8) {
            if !model.isRevealed, model.session.mode != .exam, !record.hint.isEmpty {
                Button(hintOpen ? "Ascunde indiciu" : "Indiciu (AMBOSS)") {
                    if hintOpen { hintShown.remove(record.id) } else { hintShown.insert(record.id) }
                }
                .font(.caption.weight(.semibold))
                .buttonStyle(.bordered)
                if hintOpen {
                    Text("Indiciu: \(record.hint)")
                        .font(.footnote)
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Theme.terracotta.opacity(0.1), in: RoundedRectangle(cornerRadius: 8))
                }
            }
            ForEach(0..<5, id: \.self) { i in
                let L = Letters.ordered[i]
                OptionRow(letter: L, text: options[i], mark: mark(L, correct: correct), multiple: !record.isSingleAnswer,
                          struck: struck.contains(L), onToggleStrike: {
                    var s = struckByQid[record.id] ?? []
                    if s.contains(L) { s.remove(L) } else { s.insert(L) }
                    struckByQid[record.id] = s
                    Haptics.tap()
                }) {
                    struckByQid[record.id]?.remove(L)
                    model.toggle(L)
                }
            }
            if !model.isRevealed {
                Text(record.isSingleAnswer ? "Alege un singur răspuns." : "Alege între 2 și 4 răspunsuri.")
                    .font(.footnote).foregroundStyle(Theme.textSecondary).frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    private func mark(_ L: String, correct: Set<String>) -> OptionMark {
        if model.isRevealed { return .revealed(correct: correct.contains(L), marked: model.selection.contains(L)) }
        return model.selection.contains(L) ? .selected : .idle
    }

    private var bottomBar: some View {
        HStack(spacing: 10) {
            Button { model.previous() } label: { Image(systemName: "chevron.left").frame(width: 44, height: 44) }
                .disabled(model.index == 0)
                .accessibilityLabel("Grila anterioară")
            Button(primaryLabel) { primaryAction() }
                .buttonStyle(.primary)
                .disabled(model.session.live && !model.isRevealed && model.selection.isEmpty)
            Button { model.next() } label: { Image(systemName: "chevron.right").frame(width: 44, height: 44) }
                .disabled(model.index >= model.count - 1)
                .accessibilityLabel("Grila următoare")
        }
        .font(.headline)
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .readableColumn(ReadableWidth.reading)
        .background(.bar)
    }

    private var primaryLabel: String {
        if model.session.live && !model.isRevealed { return "Verifică" }
        return model.index >= model.count - 1 ? "Încheie testul" : "Următoarea"
    }

    private func primaryAction() {
        if model.session.live && !model.isRevealed {
            withAnimation { _ = model.check() }
        } else if model.index >= model.count - 1 {
            confirmFinish = true
        } else {
            model.next()
        }
    }

    @ViewBuilder private var timerView: some View {
        if model.session.deadline != nil {
            TimelineView(.periodic(from: .now, by: 1)) { ctx in
                let left = max(0, Int(model.session.deadline!.timeIntervalSince(ctx.date)))
                Label(DateFormatting.duration(left), systemImage: "timer")
                    .font(.rounded(.subheadline).monospacedDigit())
                    .foregroundStyle(left < 600 ? Theme.terracotta : Theme.textPrimary)
                    .accessibilityLabel("Timp rămas \(left / 3600) ore \((left % 3600) / 60) minute")
                    .onChange(of: left == 0) { _, expired in if expired { finish() } }
            }
        } else {
            Text("\(model.answeredCount) / \(model.count)").font(.rounded(.subheadline).monospacedDigit())
        }
    }

    private var navigator: some View {
        NavigationStack {
            ScrollView {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 48), spacing: 8)], spacing: 8) {
                    ForEach(0..<model.count, id: \.self) { i in
                        Button {
                            model.go(to: i)
                            showNavigator = false
                        } label: {
                            VStack(spacing: 1) {
                                Text("\(i + 1)")
                                    .font(.rounded(.subheadline, weight: i == model.index ? .bold : .regular))
                                if let icon = statusIcon(model.status(at: i)) {
                                    Image(systemName: icon).font(.system(size: 9, weight: .bold))
                                }
                            }
                                .frame(width: 48, height: 44)
                                .foregroundStyle(Theme.textPrimary)
                                .background(cellColor(model.status(at: i)), in: RoundedRectangle(cornerRadius: 8))
                                .overlay(RoundedRectangle(cornerRadius: 8)
                                    .strokeBorder(i == model.index ? Theme.accent : Theme.border, lineWidth: i == model.index ? 2 : 1))
                        }
                        .accessibilityLabel("Grila \(i + 1), \(statusLabel(model.status(at: i)))")
                    }
                }
                .padding(16)
                legend.padding(.horizontal, 16)
                Button("Încheie testul") {
                    finishAfterSheet = true
                    showNavigator = false
                }
                .buttonStyle(.secondary)
                .padding(16)
            }
            .navigationTitle("\(model.answeredCount) din \(model.count) cu răspuns")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Gata") { showNavigator = false } } }
        }
        .presentationDetents([.medium, .large])
    }

    private var legend: some View {
        HStack(spacing: 14) {
            ForEach([TestRunnerModel.QuestionStatus.answered, .flagged, .right, .wrong], id: \.self) { s in
                HStack(spacing: 4) {
                    RoundedRectangle(cornerRadius: 3).fill(cellColor(s)).frame(width: 14, height: 14)
                        .overlay(RoundedRectangle(cornerRadius: 3).strokeBorder(Theme.border))
                    Text(statusLabel(s)).font(.caption).foregroundStyle(Theme.textSecondary)
                }
            }
        }
    }

    private func cellColor(_ s: TestRunnerModel.QuestionStatus) -> Color {
        switch s {
        case .unanswered: Theme.surface
        case .answered: Theme.accent.opacity(0.2)
        case .flagged: Theme.terracotta.opacity(0.25)
        case .right: Theme.successFill
        case .wrong: Theme.dangerFill
        }
    }

    private func statusIcon(_ s: TestRunnerModel.QuestionStatus) -> String? {
        switch s {
        case .unanswered: nil
        case .answered: "circle.fill"
        case .flagged: "flag.fill"
        case .right: "checkmark"
        case .wrong: "xmark"
        }
    }

    private func statusLabel(_ s: TestRunnerModel.QuestionStatus) -> String {
        switch s {
        case .unanswered: "fără răspuns"
        case .answered: "cu răspuns"
        case .flagged: "marcată"
        case .right: "corectă"
        case .wrong: "greșită"
        }
    }

    private func finish() {
        guard !model.session.isFinished else { return }
        model.finish()
        Haptics.warning()
        router.replaceTop(with: .results(model.session.id))
    }
}
