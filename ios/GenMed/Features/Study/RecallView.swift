import SwiftData
import SwiftUI

/// Which grader evaluates an active-recall answer.
enum RecallGraderChoice: String, CaseIterable, Identifiable {
    case keywords, onDevice, server
    var id: String { rawValue }

    var title: String {
        switch self {
        case .keywords: "Automat (idei cheie)"
        case .onDevice: "AI pe dispozitiv (Apple)"
        case .server: "AI pe serverul comunității"
        }
    }
}

@MainActor
@Observable
final class RecallModel {
    var chapterID: String
    var section: RecallSection?
    var answer = ""
    var result: RecallResult?
    var isGrading = false
    var error: String?
    var grader: RecallGraderChoice = .keywords

    init(chapterID: String) { self.chapterID = chapterID }

    func originalText(in body: ChapterContent) -> String {
        guard let section else { return "" }
        let byID = Dictionary(uniqueKeysWithValues: body.paragraphs.map { ($0.pid, $0.text) })
        return section.pids.compactMap { byID[$0] }.joined(separator: "\n\n")
    }

    func grade(body: ChapterContent, content: ContentStore, community: CommunityService, context: ModelContext) async {
        guard let section, !answer.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        isGrading = true
        error = nil
        defer { isGrading = false }
        let original = originalText(in: body)
        var r: RecallResult
        do {
            switch grader {
            case .keywords:
                r = KeywordRecallGrader(lexicon: try await content.lexicon()).grade(ideas: section.ideas, originalText: original, answer: answer)
            case .onDevice:
                r = try await OnDeviceGrader.grade(heading: section.heading, original: original, ideas: section.ideas, answer: answer)
                let builtin = KeywordRecallGrader(lexicon: try await content.lexicon())
                    .grade(ideas: section.ideas, originalText: original, answer: answer)
                r.missingTerms = builtin.missingTerms
                r.foundTerms = builtin.foundTerms
            case .server:
                r = try await community.gradeOnServer(sectionKey: section.key, answer: answer)
            }
        } catch {
            // A model grader failed (offline, unavailable): grade on the device and say so.
            AppLog.grading.error("\(grader.rawValue) grading failed: \(error.localizedDescription)")
            do {
                r = KeywordRecallGrader(lexicon: try await content.lexicon()).grade(ideas: section.ideas, originalText: original, answer: answer)
                r.warning = "\(grader.title) nu a răspuns (\(error.localizedDescription)); am folosit evaluarea automată."
            } catch {
                self.error = error.localizedDescription
                return
            }
        }
        result = r
        context.insert(RecallAttempt(sectionKey: section.key, heading: section.heading, chapterID: chapterID, answer: answer, result: r))
        context.recordActivity(.recall)
        context.saveOrLog("recall attempt")
        Haptics.answer(correct: r.score >= 60)
    }

    func pick(_ s: RecallSection?) {
        section = s
        answer = ""
        result = nil
        error = nil
    }
}

struct RecallView: View {
    @Environment(ContentStore.self) private var content
    @State private var chapterID: String

    init(initialChapter: String?) {
        _chapterID = State(initialValue: initialChapter ?? "")
    }

    var body: some View {
        Group {
            if chapterID.isEmpty {
                List {
                    Section {
                        Text("Alegi o secțiune din manual, scrii tot ce îți amintești despre ea, apoi răspunsul tău este comparat cu ideile esențiale ale secțiunii.")
                            .font(.callout).foregroundStyle(Theme.textSecondary)
                    }
                    ForEach(content.books) { book in
                        Section(book.title) {
                            ForEach(content.chapters(inBook: book.id).filter { $0.recallCount > 0 }) { ch in
                                Button {
                                    chapterID = ch.id
                                } label: {
                                    HStack {
                                        Text(ch.title).foregroundStyle(Theme.textPrimary)
                                        Spacer()
                                        Text("\(ch.recallCount)").font(.footnote).foregroundStyle(Theme.textSecondary)
                                    }
                                }
                            }
                        }
                    }
                }
            } else {
                RecallChapterView(chapterID: chapterID)
                    .id(chapterID)
            }
        }
        .readableColumn()
        .screenBackground()
        .navigationTitle("Active recall")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct RecallChapterView: View {
    let chapterID: String
    @Environment(ContentStore.self) private var content
    @Environment(CommunityService.self) private var community
    @Environment(\.modelContext) private var context
    @State private var model: RecallModel
    @State private var showOriginal = false
    @Query private var history: [RecallAttempt]
    @FocusState private var editing: Bool

    init(chapterID: String) {
        self.chapterID = chapterID
        _model = State(initialValue: RecallModel(chapterID: chapterID))
        _history = Query(filter: #Predicate<RecallAttempt> { $0.chapterID == chapterID }, sort: \RecallAttempt.createdAt, order: .reverse)
    }

    var body: some View {
        ChapterLoader(chapterID: chapterID) { info, body in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text(info.title).font(.rounded(.headline)).foregroundStyle(Theme.textSecondary)
                    sectionPicker(body)
                    if let section = model.section {
                        promptCard(section)
                        if let result = model.result {
                            RecallResultView(result: result, section: section)
                            originalCard(section, body)
                            Button("Altă secțiune") { model.pick(body.recall.randomElement()) }.buttonStyle(.secondary)
                        } else {
                            editor(body)
                        }
                    }
                    if !history.isEmpty { historyList }
                }
                .padding(16)
                .readableColumn(ReadableWidth.reading)
            }
            .scrollDismissesKeyboard(.interactively)
            .onAppear { if model.section == nil { model.pick(body.recall.randomElement()) } }
        }
        .toolbar { ToolbarItemGroup(placement: .keyboard) { Spacer(); Button("Gata") { editing = false } } }
    }

    private func sectionPicker(_ body: ChapterContent) -> some View {
        Menu {
            Button("La întâmplare", systemImage: "shuffle") { model.pick(body.recall.randomElement()) }
            ForEach(body.recall) { s in
                Button("\(s.heading) · p. \(s.page)") { model.pick(s) }
            }
        } label: {
            HStack {
                Text(model.section?.heading ?? "Alege secțiunea").font(.rounded(.title3, weight: .semibold))
                    .foregroundStyle(Theme.textPrimary).multilineTextAlignment(.leading)
                Spacer()
                Image(systemName: "chevron.up.chevron.down").foregroundStyle(Theme.accent)
            }
            .surface(padding: 14)
        }
        .accessibilityLabel("Secțiunea: \(model.section?.heading ?? "nealeasă"). Schimbă secțiunea")
    }

    private func promptCard(_ s: RecallSection) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Scrie din memorie tot ce știi despre „\(s.heading)”.").font(.body)
            Text("Pagina \(s.page) · \(s.ideas.count) idei esențiale" + (s.ideasGenerated ? " extrase de AI" : " (propozițiile textului)"))
                .font(.footnote).foregroundStyle(Theme.textSecondary)
        }
    }

    private func editor(_ body: ChapterContent) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            TextEditor(text: $model.answer)
                .focused($editing)
                .autocorrectionDisabled()  // grading looks for the student's own terms
                .font(.reading())
                .frame(minHeight: 200)
                .padding(8)
                .scrollContentBackground(.hidden)
                .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(editing ? Theme.accent : Theme.border))
                .accessibilityLabel("Răspunsul tău")
            Picker("Evaluare", selection: $model.grader) {
                ForEach(availableGraders, id: \.self) { Text($0.title).tag($0) }
            }
            graderNote
            if let error = model.error { Text(error).font(.footnote).foregroundStyle(Theme.danger) }
            Button {
                editing = false
                Task { await model.grade(body: body, content: content, community: community, context: context) }
            } label: {
                if model.isGrading { ProgressView().tint(Theme.onAccent) } else { Text("Evaluează") }
            }
            .buttonStyle(.primary)
            .disabled(model.answer.trimmingCharacters(in: .whitespacesAndNewlines).count < 20 || model.isGrading)
        }
    }

    private var availableGraders: [RecallGraderChoice] {
        var g: [RecallGraderChoice] = [.keywords]
        if AppConfig.current.flags.onDeviceAI, OnDeviceGrader.availability() == .available { g.append(.onDevice) }
        if community.isSignedIn, community.serverAI?.available == true { g.append(.server) }
        return g
    }

    @ViewBuilder private var graderNote: some View {
        let text: String = switch model.grader {
        case .keywords:
            switch OnDeviceGrader.availability() {
            case .available: "Rulează pe dispozitiv. Verifică acoperirea ideilor, nu corectitudinea afirmațiilor."
            case .unavailable(let why): "Rulează pe dispozitiv. Verifică acoperirea ideilor, nu corectitudinea afirmațiilor. Evaluarea AI pe dispozitiv: \(why)"
            }
        case .onDevice: "Modelul Apple rulează pe dispozitiv; răspunsul nu este trimis nicăieri. Semnalează și afirmațiile greșite."
        case .server: "Răspunsul este trimis serverului comunității, care îl evaluează cu modelul lui (\(community.serverAI?.model ?? "local"))."
        }
        Text(text).font(.footnote).foregroundStyle(Theme.textSecondary)
    }

    private func originalCard(_ s: RecallSection, _ body: ChapterContent) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Button {
                withAnimation { showOriginal.toggle() }
            } label: {
                Label(showOriginal ? "Ascunde textul din manual" : "Compară cu textul din manual",
                      systemImage: showOriginal ? "chevron.up" : "book")
            }
            if showOriginal {
                SelectableTextView(text: model.originalText(in: body),
                                   source: PassageSource(chapterID: chapterID, pid: s.pids.first, page: s.page, heading: s.heading))
            }
        }
        .surface()
    }

    private var historyList: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Încercări anterioare", trailing: "\(history.count)")
            ForEach(history.prefix(10)) { a in
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(a.heading).font(.subheadline).lineLimit(1)
                        Text(DateFormatting.short(a.createdAt) + " · " + graderLabel(a.grader)).font(.caption).foregroundStyle(Theme.textSecondary)
                    }
                    Spacer()
                    Text("\(a.score)%").font(.rounded(.headline))
                }
                .accessibilityElement(children: .combine)
                Divider()
            }
        }
        .surface()
    }

    private func graderLabel(_ g: String) -> String {
        g.hasPrefix("on-device") ? "AI pe dispozitiv" : g.hasPrefix("server") ? "AI pe server" : "automată"
    }
}

struct RecallResultView: View {
    let result: RecallResult
    let section: RecallSection

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 16) {
                ZStack {
                    Circle().stroke(Theme.border, lineWidth: 8)
                    Circle().trim(from: 0, to: CGFloat(result.score) / 100)
                        .stroke(Theme.accent, style: StrokeStyle(lineWidth: 8, lineCap: .round))
                        .rotationEffect(.degrees(-90))
                    Text("\(result.score)%").font(.rounded(.title3, weight: .bold))
                }
                .frame(width: 76, height: 76)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Scor \(result.score) la sută")
                VStack(alignment: .leading, spacing: 4) {
                    Text(result.score >= 80 ? "Foarte bine" : result.score >= 50 ? "Pe drumul cel bun" : "Mai citește secțiunea")
                        .font(.rounded(.headline))
                    Text("\(result.ideas.filter { $0.status == .covered }.count) din \(result.ideas.count) idei acoperite")
                        .font(.subheadline).foregroundStyle(Theme.textSecondary)
                }
            }
            if let w = result.warning { Label(w, systemImage: "exclamationmark.triangle").font(.footnote).foregroundStyle(Theme.terracotta) }
            if !result.feedback.isEmpty { Text(result.feedback).font(.callout).foregroundStyle(Theme.textSecondary) }
            if !result.errors.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Label("Afirmații care contrazic manualul", systemImage: "exclamationmark.octagon").font(.rounded(.subheadline))
                        .foregroundStyle(Theme.danger)
                    ForEach(result.errors, id: \.self) { Text("• " + $0).font(.callout) }
                }
            }
            VStack(alignment: .leading, spacing: 8) {
                Text("Idei esențiale").font(.rounded(.subheadline))
                ForEach(result.ideas, id: \.self) { v in
                    HStack(alignment: .top, spacing: 8) {
                        Image(systemName: icon(v.status)).foregroundStyle(color(v.status))
                        VStack(alignment: .leading, spacing: 2) {
                            Text(v.idea).font(.reading(.callout)).fixedSize(horizontal: false, vertical: true)
                            Text(v.status.label).font(.caption).foregroundStyle(color(v.status))
                        }
                    }
                    .accessibilityElement(children: .combine)
                }
            }
            if !result.missingTerms.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Termeni cheie care lipsesc").font(.rounded(.subheadline))
                    FlowLayout(spacing: 6, lineSpacing: 6) {
                        ForEach(result.missingTerms, id: \.self) { Pill(text: $0, tint: Theme.terracotta) }
                    }
                }
            }
            if !section.ideasGenerated {
                Text("Pentru această secțiune ideile esențiale sunt propozițiile textului.").font(.caption).foregroundStyle(Theme.textSecondary)
            }
        }
        .surface()
    }

    private func icon(_ s: IdeaStatus) -> String {
        switch s {
        case .covered: "checkmark.circle.fill"
        case .partial: "circle.lefthalf.filled"
        case .missing: "circle"
        }
    }

    private func color(_ s: IdeaStatus) -> Color {
        switch s {
        case .covered: Theme.success
        case .partial: Theme.terracotta
        case .missing: Theme.textSecondary
        }
    }
}
