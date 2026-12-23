import SwiftData
import SwiftUI

struct MyQuestionsView: View {
    @Environment(\.modelContext) private var context
    @Environment(ContentStore.self) private var content
    @Environment(CommunityService.self) private var community
    @Environment(Router.self) private var router
    @Query(filter: #Predicate<UserQuestion> { !$0.pendingDeletion }, sort: \UserQuestion.updatedAt, order: .reverse)
    private var questions: [UserQuestion]
    @State private var editing: UserQuestion?
    @State private var adding = false
    @State private var error: String?

    var body: some View {
        List {
            if !questions.isEmpty {
                Section {
                    Button {
                        startTest()
                    } label: {
                        Label("Test din grilele mele (\(questions.count))", systemImage: "play.fill")
                    }
                    if let error { Text(error).font(.footnote).foregroundStyle(Theme.danger) }
                }
            }
            Section {
                ForEach(questions) { q in
                    Button { editing = q } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(q.stem).lineLimit(3).foregroundStyle(Theme.textPrimary)
                            HStack(spacing: 6) {
                                Pill(text: q.correct.count == 1 ? "CS" : "CM")
                                Pill(text: q.visibility == .shared ? "Partajată" : "Privată",
                                     systemImage: q.visibility == .shared ? "person.2" : "lock",
                                     tint: q.visibility == .shared ? Theme.accent : Theme.textSecondary)
                                if q.visibility == .shared && q.needsSync {
                                    Pill(text: community.isSignedIn ? "Se trimite" : "Neconectat", systemImage: "icloud.and.arrow.up",
                                         tint: Theme.terracotta)
                                }
                            }
                            if let ch = q.chapterID.flatMap(content.chapterInfo) {
                                Text(ch.title).font(.caption).foregroundStyle(Theme.textSecondary)
                            }
                        }
                    }
                }
                .onDelete(perform: delete)
            } footer: {
                Text("Grilele private rămân doar pe dispozitiv. Cele partajate sunt trimise serverului comunității când ești conectat.")
            }
        }
        .overlay {
            if questions.isEmpty {
                ContentUnavailableView("Nicio grilă proprie", systemImage: "square.and.pencil",
                                       description: Text("Scrie grile cu 5 variante și 1–4 răspunsuri corecte."))
            }
        }
        .readableColumn()
        .screenBackground()
        .navigationTitle("Grilele mele")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { adding = true } label: { Image(systemName: "plus") }.accessibilityLabel("Grilă nouă")
            }
        }
        .sheet(item: $editing) { QuestionEditorSheet(question: $0) }
        .sheet(isPresented: $adding) { QuestionEditorSheet(question: nil) }
        .refreshable { await community.sync(context: context) }
    }

    private func delete(_ offsets: IndexSet) {
        for i in offsets {
            let q = questions[i]
            if q.remoteID != nil {
                // Still on the server: hide now, withdraw on the next sync.
                q.pendingDeletion = true
                q.needsSync = true
            } else {
                context.delete(q)
            }
        }
        context.saveOrLog("delete my questions")
        Task { await community.sync(context: context) }
    }

    private func startTest() {
        do {
            let config = TestConfig(mode: .practice, count: questions.count, includeBank: false, includeMine: true, live: true)
            let id = try TestPool(content: content, context: context).create(config: config, title: "Grilele mele")
            router.push(.test(id))
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// Validation shared by the editor and tests; mirrors `uq_validate` in app/server.py.
enum QuestionValidation {
    static func validate(stem: String, options: [String], correct: Set<String>) -> String? {
        if stem.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "Scrie enunțul grilei." }
        let opts = options.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        if opts.count != 5 || opts.contains(where: \.isEmpty) { return "Completează toate cele 5 variante." }
        if Set(opts.map(TextTools.fold)).count < 5 { return "Variantele trebuie să fie diferite." }
        if !(1...4).contains(correct.count) { return "Alege între 1 și 4 variante corecte." }
        return nil
    }
}

struct QuestionEditorSheet: View {
    let question: UserQuestion?
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    @Environment(ContentStore.self) private var content
    @Environment(CommunityService.self) private var community
    @State private var stem = ""
    @State private var options = Array(repeating: "", count: 5)
    @State private var correct: Set<String> = []
    @State private var explanation = ""
    @State private var chapterID = ""
    @State private var visibility: Visibility = .private
    @State private var loaded = false

    private var started: Bool { !stem.isEmpty || options.contains { !$0.isEmpty } || !correct.isEmpty }

    var body: some View {
        let problem = QuestionValidation.validate(stem: stem, options: options, correct: correct)
        NavigationStack {
            Form {
                Section("Enunț") {
                    TextField("Care dintre următoarele…", text: $stem, axis: .vertical).lineLimit(2...6).autocorrectionDisabled()
                }
                Section {
                    ForEach(0..<5, id: \.self) { i in
                        let L = Letters.ordered[i]
                        HStack(alignment: .top) {
                            Button {
                                if correct.contains(L) { correct.remove(L) } else { correct.insert(L) }
                                Haptics.selection()
                            } label: {
                                Image(systemName: correct.contains(L) ? "checkmark.square.fill" : "square")
                                    .foregroundStyle(correct.contains(L) ? Theme.success : Theme.textSecondary)
                                    .font(.title3)
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("Varianta \(L) corectă")
                            .accessibilityValue(correct.contains(L) ? "da" : "nu")
                            TextField("Varianta \(L)", text: $options[i], axis: .vertical)
                                .autocorrectionDisabled()  // medical terms must not be "corrected"
                        }
                    }
                } header: {
                    Text("Variante (bifează-le pe cele corecte)")
                } footer: {
                    Text(correct.count == 1 ? "Complement simplu (CS), 4 puncte." : correct.count > 1 ? "Complement multiplu (CM), 5 puncte." : "")
                }
                Section("Explicație") {
                    TextField("De ce sunt corecte variantele alese", text: $explanation, axis: .vertical).lineLimit(2...10).autocorrectionDisabled()
                }
                Section {
                    Picker("Capitol", selection: $chapterID) {
                        Text("Fără capitol").tag("")
                        ForEach(content.chapters) { Text($0.title).tag($0.id) }
                    }
                    if community.enabled {
                        Picker("Vizibilitate", selection: $visibility) {
                            ForEach(Visibility.allCases, id: \.self) { Text($0.label).tag($0) }
                        }
                    }
                } footer: {
                    if visibility == .shared {
                        Text(community.isSignedIn ? "Grila și numele tău de utilizator vor fi vizibile pentru ceilalți studenți."
                                                  : "Conectează-te la comunitate din Setări ca să fie trimisă.")
                    }
                }
                if let problem, loaded, started {
                    Text(problem).font(.footnote).foregroundStyle(Theme.terracotta)
                }
            }
            .navigationTitle(question == nil ? "Grilă nouă" : "Editează grila")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Anulează") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Salvează") { save() }.disabled(problem != nil) }
            }
            .onAppear {
                guard !loaded else { return }
                loaded = true
                if let q = question {
                    stem = q.stem
                    options = q.options.count == 5 ? q.options : Array(repeating: "", count: 5)
                    correct = Set(q.correct)
                    explanation = q.explanation
                    chapterID = q.chapterID ?? ""
                    visibility = q.visibility
                }
            }
        }
    }

    private func save() {
        guard QuestionValidation.validate(stem: stem, options: options, correct: correct) == nil else { return }
        let clean = options.map { String($0.trimmingCharacters(in: .whitespacesAndNewlines).prefix(1000)) }
        let s = String(stem.trimmingCharacters(in: .whitespacesAndNewlines).prefix(2000))
        let e = String(explanation.prefix(5000))
        let ch = chapterID.isEmpty ? nil : chapterID
        if let q = question {
            let wasShared = q.visibility == .shared || q.remoteID != nil
            q.stem = s
            q.options = clean
            q.correct = correct.sorted()
            q.explanation = e
            q.chapterID = ch
            q.visibility = visibility
            q.updatedAt = .now
            q.needsSync = wasShared || visibility == .shared
        } else {
            context.insert(UserQuestion(stem: s, options: clean, correct: correct.sorted(), explanation: e, chapterID: ch,
                                        visibility: visibility))
        }
        context.saveOrLog("user question")
        Haptics.tap()
        Task { await community.sync(context: context) }
        dismiss()
    }
}

struct CommunityView: View {
    @Environment(\.modelContext) private var context
    @Environment(ContentStore.self) private var content
    @Environment(CommunityService.self) private var community
    @Environment(Router.self) private var router
    @Query(sort: \CommunityQuestion.updatedAt, order: .reverse) private var questions: [CommunityQuestion]
    @State private var preview: CommunityQuestion?
    @State private var error: String?

    var body: some View {
        List {
            Section {
                if community.isSignedIn {
                    LabeledContent("Conectat ca", value: community.accountName ?? "")
                    if let last = community.lastSync {
                        LabeledContent("Actualizat", value: DateFormatting.relative(last))
                    }
                } else {
                    Text("Conectează-te la serverul comunității din Setări ca să vezi și să partajezi grile.")
                        .foregroundStyle(Theme.textSecondary)
                }
                if let e = community.lastError { Label(e, systemImage: "wifi.exclamationmark").font(.footnote).foregroundStyle(Theme.terracotta) }
                if !questions.isEmpty {
                    Button { startTest() } label: { Label("Test din grilele comunității (\(questions.count))", systemImage: "play.fill") }
                }
                if let error { Text(error).font(.footnote).foregroundStyle(Theme.danger) }
            }
            Section(questions.count == 1 ? "1 grilă partajată" : "\(questions.count) grile partajate") {
                ForEach(questions) { q in
                    Button { preview = q } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(q.stem).lineLimit(3).foregroundStyle(Theme.textPrimary)
                            HStack(spacing: 6) {
                                Pill(text: q.correct.count == 1 ? "CS" : "CM")
                                Text("de \(q.author)").font(.caption).foregroundStyle(Theme.textSecondary)
                                if let ch = q.chapterID.flatMap(content.chapterInfo) {
                                    Text("· " + ch.title).font(.caption).foregroundStyle(Theme.textSecondary).lineLimit(1)
                                }
                            }
                        }
                    }
                }
            }
        }
        .overlay {
            if questions.isEmpty && community.isSignedIn && !community.isSyncing {
                ContentUnavailableView("Nicio grilă partajată încă", systemImage: "person.2",
                                       description: Text("Grilele pe care tu sau colegii le marcați „partajate” apar aici."))
            }
        }
        .readableColumn()
        .screenBackground()
        .navigationTitle("Comunitate")
        .refreshable { await community.sync(context: context) }
        .task { await community.sync(context: context) }
        .sheet(item: $preview) { q in
            QuestionReviewSheet(number: 1, total: 1, record: q.record, item: TestItem(qid: q.record.id, perm: Array(0..<5)),
                                answer: nil, showUnanswered: false)
        }
    }

    private func startTest() {
        do {
            let config = TestConfig(mode: .community, count: questions.count, includeBank: false, includeCommunity: true, live: true)
            let id = try TestPool(content: content, context: context).create(config: config)
            router.push(.test(id))
        } catch {
            self.error = error.localizedDescription
        }
    }
}
