import SwiftData
import SwiftUI
import UniformTypeIdentifiers

struct SettingsView: View {
    @Environment(ContentStore.self) private var content
    @Environment(CommunityService.self) private var community
    @Environment(StoreKitManager.self) private var storeKit
    @Environment(CandidateProfileStore.self) private var profile

    private var proActive: Bool { storeKit.isPro || community.isProOnServer }
    private var profileDetail: String {
        profile.coveredChapters.isEmpty ? profile.stage.label : "\(profile.stage.label) · \(profile.coveredChapters.count) cap."
    }

    var body: some View {
        List {
            Section {
                NavigationLink { CandidateProfileView(onboarding: false) } label: {
                    LabeledContent {
                        Text(profileDetail)
                    } label: {
                        Label("Etapă & capitole parcurse", systemImage: "person.text.rectangle")
                    }
                }
                .accessibilityIdentifier("settings.profileLink")

                Stepper("Obiectiv zilnic: \(profile.dailyGoal) grile", value: Binding(
                    get: { profile.dailyGoal },
                    set: { profile.setDailyGoal($0) }
                ), in: 10...300, step: 10)
            } header: {
                Text("Profil de candidat")
            } footer: {
                Text("Personalizează ecranul Acasă și pre-filtrează testele pe capitolele tale.")
            }
            Section("Cont, Sync & Abonament") {
                NavigationLink { CommunityAccountView() } label: {
                    LabeledContent {
                        Text(community.accountName ?? "neconectat")
                    } label: {
                        Label("Cont & Cloud Sync", systemImage: "person.crop.circle")
                    }
                }
                .accessibilityIdentifier("settings.accountLink")

                NavigationLink { UpgradeView() } label: {
                    LabeledContent {
                        Text(proActive ? "Activ" : "Season Pass")
                            .foregroundStyle(proActive ? Theme.success : Theme.accent)
                    } label: {
                        Label("Abonament genMed Pro", systemImage: "sparkles")
                    }
                }
                .accessibilityIdentifier("settings.upgradeLink")
            }
            Section("Avertisment și surse") {
                NavigationLink { DisclaimerView(mode: .reference) } label: {
                    Label("Avertisment medical", systemImage: "cross.case")
                }
                NavigationLink(value: Route.sources) { Label("Referințe și surse", systemImage: "books.vertical") }
                NavigationLink { PrivacyPolicyView() } label: { Label("Confidențialitate", systemImage: "hand.raised") }
            }
            Section("Evaluare AI la active recall") {
                switch OnDeviceGrader.availability() {
                case .available:
                    Label("Modelul Apple de pe dispozitiv este disponibil.", systemImage: "checkmark.circle")
                case .unavailable(let why):
                    Label(why, systemImage: "info.circle").foregroundStyle(Theme.textSecondary)
                }
                if community.isSignedIn {
                    if let ai = community.serverAI, ai.available {
                        Label("Serverul comunității evaluează cu \(ai.model ?? "un model local").", systemImage: "server.rack")
                    } else {
                        Label("Serverul comunității nu are un model AI pornit.", systemImage: "server.rack").foregroundStyle(Theme.textSecondary)
                    }
                }
                Text("Evaluarea automată pe idei cheie funcționează mereu, fără internet.").font(.footnote).foregroundStyle(Theme.textSecondary)
            }
            Section("Datele mele") {
                NavigationLink { DataManagementView() } label: { Label("Copie de siguranță și ștergere", systemImage: "externaldrive") }
            }
            Section("Diagnostic") {
                NavigationLink { DiagnosticsView() } label: { Label("Rapoarte de erori și jurnal", systemImage: "stethoscope") }
            }
            Section {
                HStack(spacing: 14) {
                    LogoMark(size: 44)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("genMed").font(.rounded(.headline))
                        Text("Pregătire pentru rezidențiat").font(.footnote).foregroundStyle(Theme.textSecondary)
                    }
                }
                LabeledContent("Versiune", value: appVersion)
                LabeledContent("Conținut", value: content.index?.version ?? "–")
            }
        }
        .readableColumn()
        .screenBackground()
        .navigationTitle("Setări")
    }

    private var appVersion: String {
        let i = Bundle.main.infoDictionary
        return "\(i?["CFBundleShortVersionString"] ?? "?") (\(i?["CFBundleVersion"] ?? "?"))"
    }
}

struct CommunityAccountView: View {
    @Environment(CommunityService.self) private var community
    @Environment(\.modelContext) private var context
    @State private var server = ""
    @State private var name = ""
    @State private var email = ""
    @State private var password = ""
    @State private var registering = false
    @State private var busy = false
    @State private var message: String?
    @State private var statusInfo: String?
    @State private var health: String?
    @State private var confirmDeleteAccount = false
    @State private var showForgot = false
    @State private var resetEmail = ""
    @State private var resetToken = ""
    @State private var resetNewPassword = ""
    @State private var resetCodeSent = false

    var body: some View {
        Form {
            Section {
                TextField("https://genmed.ro", text: $server)
                    .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                Button("Verifică serverul") { Task { await checkServer() } }.disabled(busy)
                if let health { Text(health).font(.footnote).foregroundStyle(Theme.textSecondary) }
            } header: {
                Text("Server")
            } footer: {
                Text("Serverul genMed folosit pentru sincronizare Web ↔ iOS, UAsk AI și abonament. Se acceptă doar HTTPS (HTTP doar pentru localhost).")
            }
            if community.isSignedIn {
                Section("Cont & Cloud Sync") {
                    LabeledContent("Utilizator", value: community.accountName ?? "")
                    NavigationLink { UpgradeView() } label: {
                        LabeledContent("Plan activ", value: community.isProOnServer ? "genMed Pro (\(community.entitlement?.tier ?? ""))" : "Free")
                    }
                    if let last = community.lastCloudSync ?? community.lastSync {
                        LabeledContent("Ultima sincronizare", value: DateFormatting.short(last))
                    }
                    if let e = community.lastError { Text(e).font(.footnote).foregroundStyle(Theme.terracotta) }
                    Button("Sincronizează progresul (Web ↔ iOS)") { Task { await syncCloud() } }
                        .disabled(community.isSyncing || busy)
                        .accessibilityIdentifier("account.syncCloudButton")
                    if community.enabled {
                        Button("Sincronizează grilele comunității") { Task { await community.sync(context: context) } }
                            .disabled(community.isSyncing)
                    }
                    Button("Deconectează-te", role: .destructive) { Task { await community.signOut() } }
                    Button("Șterge contul definitiv", role: .destructive) { confirmDeleteAccount = true }
                        .accessibilityIdentifier("account.deleteButton")
                }
                .confirmationDialog("Ștergi definitiv contul?", isPresented: $confirmDeleteAccount, titleVisibility: .visible) {
                    Button("Șterge definitiv", role: .destructive) {
                        Task {
                            do { try await community.deleteAccount() } catch { message = error.localizedDescription }
                        }
                    }
                } message: {
                    Text("Contul tău și toate datele asociate de pe server vor fi șterse ireversibil (Apple 5.1.1 / GDPR).")
                }
            } else {
                Section {
                    Picker("", selection: $registering) {
                        Text("Am cont").tag(false)
                        Text("Cont nou").tag(true)
                    }
                    .pickerStyle(.segmented)
                    TextField(registering ? "Nume de utilizator" : "Nume de utilizator sau email", text: $name)
                        .textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled()
                    if registering {
                        TextField("Email (pentru recuperare parolă)", text: $email)
                            .keyboardType(.emailAddress).textContentType(.emailAddress)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                    }
                    SecureField("Parolă", text: $password)
                        .textContentType(registering ? .newPassword : .password)
                    Button(registering ? "Creează contul" : "Conectează-te") { Task { await signIn() } }
                        .disabled(busy || name.trimmingCharacters(in: .whitespaces).isEmpty || password.count < (registering ? 8 : 1))
                } header: {
                    Text("Cont")
                } footer: {
                    Text(registering ? "Parola trebuie să aibă cel puțin 8 caractere. Emailul îți permite recuperarea parolei și sincronizarea Web ↔ iOS."
                                     : "Autentifică-te pentru sincronizare Web ↔ iOS, UAsk AI și abonamentul genMed Pro.")
                }

                if !registering {
                    Section {
                        DisclosureGroup("Ai uitat parola?", isExpanded: $showForgot) {
                            TextField("Adresa de email a contului", text: $resetEmail)
                                .keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                            Button("Trimite cod de resetare") { Task { await requestPasswordReset() } }
                                .disabled(busy || resetEmail.trimmingCharacters(in: .whitespaces).isEmpty)
                            if resetCodeSent {
                                TextField("Codul de resetare primit", text: $resetToken)
                                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                                SecureField("Parola nouă (min. 8 caractere)", text: $resetNewPassword)
                                    .textContentType(.newPassword)
                                Button("Setează parola nouă") { Task { await confirmPasswordReset() } }
                                    .disabled(busy || resetToken.trimmingCharacters(in: .whitespaces).isEmpty || resetNewPassword.count < 8)
                            }
                        }
                    }
                }
            }
            if let statusInfo { Text(statusInfo).font(.footnote).foregroundStyle(Theme.accent) }
            if let message { Text(message).foregroundStyle(Theme.danger) }
        }
        .readableColumn()
        .screenBackground()
        .navigationTitle("Cont & Cloud Sync")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { server = community.serverURL?.absoluteString ?? "" }
    }

    private func applyServer() -> Bool {
        guard community.setServer(server) else {
            message = "Adresă invalidă. Folosește https:// (sau http:// doar pentru localhost)."
            return false
        }
        return true
    }

    private func checkServer() async {
        message = nil; statusInfo = nil
        guard applyServer() else { return }
        busy = true
        defer { busy = false }
        switch await community.checkHealth() {
        case .success(let h): health = "Serverul răspunde (\(h.status)" + (h.questions.map { ", \($0) grile" } ?? "") + ")."
        case .failure(let e): health = e.localizedDescription
        }
    }

    private func signIn() async {
        message = nil; statusInfo = nil
        guard applyServer() else { return }
        busy = true
        defer { busy = false }
        do {
            try await community.signIn(
                name: name.trimmingCharacters(in: .whitespaces),
                password: password,
                register: registering,
                email: registering ? email : nil
            )
            password = ""
            try? await community.syncCloudProgress(context: context)
            if community.enabled { await community.sync(context: context) }
        } catch {
            message = error.localizedDescription
        }
    }

    private func syncCloud() async {
        message = nil; statusInfo = nil
        do {
            try await community.syncCloudProgress(context: context)
            statusInfo = "Progres sincronizat cu succes (Web ↔ iOS)."
        } catch {
            message = error.localizedDescription
        }
    }

    private func requestPasswordReset() async {
        message = nil; statusInfo = nil
        guard applyServer() else { return }
        busy = true
        defer { busy = false }
        do {
            let res = try await community.forgotPassword(email: resetEmail)
            resetCodeSent = true
            if let dev = res.dev_reset_token { resetToken = dev }
            statusInfo = "Dacă există un cont cu acest email, codul de resetare a fost generat. Introdu-l mai jos."
        } catch {
            message = error.localizedDescription
        }
    }

    private func confirmPasswordReset() async {
        message = nil; statusInfo = nil
        guard applyServer() else { return }
        busy = true
        defer { busy = false }
        do {
            try await community.resetPassword(token: resetToken, newPassword: resetNewPassword)
            resetToken = ""; resetNewPassword = ""; resetCodeSent = false; showForgot = false
            statusInfo = "Parola a fost actualizată! Te poți autentifica acum."
        } catch {
            message = error.localizedDescription
        }
    }
}

/// Backup export/import and full reset.
struct DataManagementView: View {
    @Environment(\.modelContext) private var context
    @Environment(ContentStore.self) private var content
    @State private var exportURL: URL?
    @State private var importing = false
    @State private var pending: Backup.File?
    @State private var confirmReset = false
    @State private var message: String?

    var body: some View {
        Form {
            Section {
                Button("Pregătește copia de siguranță") { makeExport() }
                if let exportURL {
                    ShareLink(item: exportURL) { Label("Salvează sau trimite fișierul", systemImage: "square.and.arrow.up") }
                }
            } header: {
                Text("Export")
            } footer: {
                Text("Un fișier JSON cu testele, răspunsurile, notițele, flashcardurile, grilele tale și încercările de recall. Rămâne la tine.")
            }
            Section {
                Button("Restaurează dintr-un fișier…") { importing = true }
            } header: {
                Text("Restaurare")
            } footer: {
                Text("Înlocuiește toate datele de pe dispozitiv cu cele din fișier. Grilele partajate revin ca private.")
            }
            Section {
                Button("Șterge tot progresul", role: .destructive) { confirmReset = true }
            }
            if let message { Text(message).font(.footnote) }
        }
        .readableColumn()
        .screenBackground()
        .navigationTitle("Datele mele")
        .navigationBarTitleDisplayMode(.inline)
        .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { result in
            do {
                let url = try result.get()
                let scoped = url.startAccessingSecurityScopedResource()
                defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                pending = try Backup.parse(try Data(contentsOf: url))
            } catch {
                message = error.localizedDescription
            }
        }
        .confirmationDialog("Înlocuiești datele actuale?", isPresented: Binding(get: { pending != nil }, set: { if !$0 { pending = nil } }),
                            titleVisibility: .visible) {
            Button("Restaurează", role: .destructive) { restore() }
        } message: {
            if let p = pending {
                Text("Copia din \(DateFormatting.short(p.exportedAt)): \(p.tests.count) teste, \(p.notes.count) notițe, \(p.decks.reduce(0) { $0 + $1.cards.count }) carduri. Datele actuale vor fi înlocuite.")
            }
        }
        .confirmationDialog("Ștergi tot progresul?", isPresented: $confirmReset, titleVisibility: .visible) {
            Button("Șterge definitiv", role: .destructive) { reset() }
        } message: {
            Text("Testele, notițele, flashcardurile și grilele tale vor fi șterse de pe dispozitiv. Acțiunea nu poate fi anulată; exportă întâi o copie dacă vrei să le păstrezi.")
        }
    }

    private func makeExport() {
        do {
            let data = try Backup.export(context: context, contentVersion: content.index?.version)
            let stamp = Date.now.formatted(.iso8601.year().month().day())
            let url = FileManager.default.temporaryDirectory.appendingPathComponent("genMed-\(stamp).json")
            try data.write(to: url, options: .atomic)
            exportURL = url
            message = nil
        } catch {
            message = error.localizedDescription
        }
    }

    private func restore() {
        guard let p = pending else { return }
        do {
            try Backup.restore(p, into: context)
            message = "Datele au fost restaurate."
        } catch {
            message = "Restaurarea a eșuat; datele actuale nu au fost modificate. \(error.localizedDescription)"
        }
        pending = nil
    }

    private func reset() {
        do {
            try Backup.restore(Backup.File(format: Backup.format, app: "genMed", exportedAt: .now, contentVersion: nil, tests: [],
                                           notes: [], questions: [], decks: [], recall: [], cloze: [], events: []), into: context)
            message = "Progresul a fost șters."
        } catch {
            message = error.localizedDescription
        }
    }
}

struct DiagnosticsView: View {
    @State private var reports: [URL] = []

    var body: some View {
        List {
            Section {
                Text("Rapoartele de erori vin de la sistem (MetricKit) la pornirea următoare după o eroare. Nimic nu este trimis automat: le partajezi tu, dacă vrei, cu cine întreține aplicația.")
                    .font(.footnote).foregroundStyle(Theme.textSecondary)
            }
            Section("Jurnal") {
                ForEach(LogFile.shared.files(), id: \.self) { url in
                    ShareLink(item: url) { Label(url.lastPathComponent, systemImage: "doc.text") }
                }
            }
            Section("Rapoarte de erori (\(reports.count))") {
                if reports.isEmpty { Text("Niciun raport.").foregroundStyle(Theme.textSecondary) }
                ForEach(reports, id: \.self) { url in
                    ShareLink(item: url) { Label(url.lastPathComponent, systemImage: "ladybug") }
                }
            }
        }
        .readableColumn()
        .screenBackground()
        .navigationTitle("Diagnostic")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { reports = Diagnostics.reports() }
    }
}
