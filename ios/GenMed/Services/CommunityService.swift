import Foundation
import Observation
import SwiftData

/// Account on the community server and two-way sync of shared questions.
/// Private questions are never uploaded. A question is uploaded only when its author marks it as shared.
@MainActor
@Observable
final class CommunityService {
    private(set) var serverURL: URL?
    private(set) var accountName: String?
    private(set) var isSyncing = false
    private(set) var lastSync: Date?
    private(set) var lastCloudSync: Date?
    private(set) var lastError: String?
    /// Whether the server offers model-based recall grading (its own local LLM).
    private(set) var serverAI: API.Me.LLM?
    private(set) var entitlement: API.EntitlementInfo?

    let enabled: Bool
    @ObservationIgnored private let keychain: any TokenStorage
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let urlSession: URLSession

    private static let serverKey = "community.serverURL"
    private static let accountKey = "community.account"
    private static let lastSyncKey = "community.lastSync"
    private static let cloudCursorKey = "cloud.cursor"
    private static let cloudLastPushKey = "cloud.lastPushAt"
    private static let cloudLastSyncKey = "cloud.lastSync"
    private static let tokenAccount = "session-token"

    init(config: AppConfig = .current, keychain: any TokenStorage = KeychainStore(), defaults: UserDefaults = .standard,
         urlSession: URLSession = .shared) {
        self.enabled = config.flags.community
        self.keychain = keychain
        self.defaults = defaults
        self.urlSession = urlSession
        serverURL = defaults.string(forKey: Self.serverKey).flatMap(ServerAddress.validate) ?? config.defaultServerURL
        accountName = defaults.string(forKey: Self.accountKey)
        lastSync = defaults.object(forKey: Self.lastSyncKey) as? Date
        lastCloudSync = defaults.object(forKey: Self.cloudLastSyncKey) as? Date
        if accountName != nil, keychain.read(Self.tokenAccount) == nil { accountName = nil }
    }

    var isSignedIn: Bool { accountName != nil && token != nil }
    var isProOnServer: Bool { (entitlement?.tier ?? "free") != "free" }

    private var token: String? { keychain.read(Self.tokenAccount) }

    private func api(authenticated: Bool = true) throws -> CommunityAPI {
        guard let serverURL else { throw APIError.notConfigured }
        return CommunityAPI(baseURL: serverURL, token: authenticated ? token : nil, session: urlSession)
    }

    // MARK: Server and account

    func setServer(_ text: String) -> Bool {
        guard let url = ServerAddress.validate(text) else { return false }
        if url != serverURL { signOutLocally() }
        serverURL = url
        defaults.set(url.absoluteString, forKey: Self.serverKey)
        return true
    }

    func checkHealth() async -> Result<API.Health, APIError> {
        do { return .success(try await api(authenticated: false).health()) } catch {
            return .failure(error as? APIError ?? .network(error.localizedDescription))
        }
    }

    func signIn(name: String, password: String, register: Bool, email: String? = nil) async throws {
        let client = try api(authenticated: false)
        let session = register ? try await client.register(name: name, password: password, email: email)
                               : try await client.login(name: name, password: password)
        guard keychain.write(session.token, for: Self.tokenAccount) else {
            throw APIError.invalidResponse("nu am putut salva sesiunea în Keychain")
        }
        accountName = session.name
        defaults.set(session.name, forKey: Self.accountKey)
        lastError = nil
        AppLog.network.info("Signed in to genMed server")
        await refreshServerInfo()
    }

    func forgotPassword(email: String) async throws -> API.ForgotResponse {
        try await api(authenticated: false).forgotPassword(email: email.trimmingCharacters(in: .whitespacesAndNewlines))
    }

    func resetPassword(token: String, newPassword: String) async throws {
        try await api(authenticated: false).resetPassword(
            token: token.trimmingCharacters(in: .whitespacesAndNewlines),
            newPassword: newPassword
        )
    }

    func fetchPricing() async throws -> API.PricingInfo {
        try await api(authenticated: false).pricing()
    }

    func signOut() async {
        if isSignedIn { try? await api().logout() }
        signOutLocally()
    }

    func deleteAccount() async throws {
        try await api().deleteAccount()
        signOutLocally()
    }

    func reportQuestion(qid: String, chapter: String, page: Int?, reason: String, note: String) async throws {
        try await api(authenticated: isSignedIn).reportQuestion(
            API.ReportBody(qid: qid, chapter: chapter, page: page, reason: reason, note: note)
        )
    }

    func askUAsk(question: String, mode: String = "simplified", cid: String? = nil) async throws -> API.ChatResponse {
        try await api().chat(question: question, mode: mode, cid: cid)
    }

    private func signOutLocally() {
        keychain.delete(Self.tokenAccount)
        accountName = nil
        serverAI = nil
        entitlement = nil
        defaults.removeObject(forKey: Self.accountKey)
    }

    func refreshServerInfo() async {
        guard isSignedIn else { return }
        do {
            let me = try await api().me()
            if me.user == nil { signOutLocally(); return }
            serverAI = me.llm
            entitlement = me.entitlement
        } catch APIError.unauthorized {
            signOutLocally()
        } catch {
            serverAI = nil
        }
    }

    /// Bi-directional Cloud Sync of study progress (notes, decks, cards, events) via POST /api/v1/sync.
    /// Runs independently of the UGC `community.enabled` flag so all signed-in iOS users can sync with Web.
    func syncCloudProgress(context: ModelContext) async throws {
        guard isSignedIn, !isSyncing else { return }
        isSyncing = true
        defer { isSyncing = false }

        let cursor = defaults.integer(forKey: Self.cloudCursorKey)
        let lastPush = defaults.double(forKey: Self.cloudLastPushKey)
        var changes: [API.SyncChangeDTO] = []

        for note in try context.fetch(FetchDescriptor<Note>()) where note.updatedAt.timeIntervalSince1970 >= lastPush - 1 {
            var payload: [String: String] = [
                "id": note.id.uuidString,
                "title": note.title,
                "body": note.body,
            ]
            if let ch = note.chapterID { payload["chapterID"] = ch }
            if let pg = note.page { payload["page"] = String(pg) }
            changes.append(API.SyncChangeDTO(
                store: "notes",
                record_id: note.id.uuidString,
                payload: payload,
                deleted: false,
                updated_at: note.updatedAt.timeIntervalSince1970
            ))
        }

        for deck in try context.fetch(FetchDescriptor<Deck>()) where deck.createdAt.timeIntervalSince1970 >= lastPush - 1 {
            changes.append(API.SyncChangeDTO(
                store: "decks",
                record_id: deck.id.uuidString,
                payload: ["id": deck.id.uuidString, "name": deck.name],
                deleted: false,
                updated_at: deck.createdAt.timeIntervalSince1970
            ))
        }

        for ev in try context.fetch(FetchDescriptor<StudyEvent>()) where ev.at.timeIntervalSince1970 >= lastPush - 1 {
            let ts = ev.at.timeIntervalSince1970
            changes.append(API.SyncChangeDTO(
                store: "events",
                record_id: "ev-\(Int(ts * 1000))-\(ev.kindRaw)",
                payload: ["kind": ev.kindRaw, "at": String(Int(ts * 1000))],
                deleted: false,
                updated_at: ts
            ))
        }

        do {
            let res = try await api().syncDelta(sinceCursor: cursor, changes: Array(changes.prefix(500)))
            // Merge remote notes pulled from Web / other devices
            if let remoteChanges = res.changes, !remoteChanges.isEmpty {
                let existingNotes = Dictionary(uniqueKeysWithValues: (try context.fetch(FetchDescriptor<Note>())).map { ($0.id.uuidString, $0) })
                for rc in remoteChanges where rc.store == "notes" {
                    if rc.deleted, let existing = existingNotes[rc.record_id] {
                        context.delete(existing)
                    } else if !rc.deleted, let p = rc.payload {
                        let title = p["title"] ?? ""
                        let body = p["body"] ?? ""
                        if let existing = existingNotes[rc.record_id] {
                            if rc.updated_at > existing.updatedAt.timeIntervalSince1970 {
                                existing.title = title
                                existing.body = body
                                existing.updatedAt = Date(timeIntervalSince1970: rc.updated_at)
                            }
                        } else if let uid = UUID(uuidString: rc.record_id), !title.isEmpty || !body.isEmpty {
                            let n = Note(title: title, body: body, chapterID: p["chapterID"], page: p["page"].flatMap(Int.init),
                                         now: Date(timeIntervalSince1970: rc.updated_at))
                            n.id = uid
                            context.insert(n)
                        }
                    }
                }
                try context.save()
            }

            let now = Date.now
            defaults.set(res.cursor, forKey: Self.cloudCursorKey)
            defaults.set(now.timeIntervalSince1970, forKey: Self.cloudLastPushKey)
            defaults.set(now, forKey: Self.cloudLastSyncKey)
            lastCloudSync = now
            lastError = nil
        } catch APIError.unauthorized {
            signOutLocally()
            lastError = APIError.unauthorized.localizedDescription
            throw APIError.unauthorized
        } catch {
            lastError = (error as? APIError)?.localizedDescription ?? error.localizedDescription
            throw error
        }
    }

    // MARK: Sync

    /// Pushes pending changes of the student's shared questions, then refreshes the community cache.
    /// Safe to call repeatedly; failures leave `needsSync` set so the next call retries.
    func sync(context: ModelContext) async {
        guard enabled, isSignedIn, !isSyncing else { return }
        isSyncing = true
        defer { isSyncing = false }
        do {
            let client = try api()
            try await push(context: context, client: client)
            try await pull(context: context, client: client)
            lastSync = .now
            defaults.set(lastSync, forKey: Self.lastSyncKey)
            lastError = nil
        } catch APIError.unauthorized {
            signOutLocally()
            lastError = APIError.unauthorized.localizedDescription
        } catch {
            lastError = (error as? APIError)?.localizedDescription ?? error.localizedDescription
            AppLog.network.error("Sync failed: \(lastError ?? "")")
        }
    }

    private func push(context: ModelContext, client: CommunityAPI) async throws {
        let pending = try context.fetch(FetchDescriptor<UserQuestion>(predicate: #Predicate { $0.needsSync }))
        for q in pending {
            if q.pendingDeletion || q.visibility == .private {
                // Withdrawn from the community (deleted, or made private again).
                if let remote = q.remoteID {
                    do { try await client.delete(remoteID: remote) } catch APIError.server(status: 404, _) {}
                    q.remoteID = nil
                }
                if q.pendingDeletion { context.delete(q) } else { q.needsSync = false }
            } else {
                let body = API.QuestionBody(question: q.stem, options: q.options, correct: q.correct.sorted(),
                                            explanation: q.explanation, cid: q.chapterID ?? "", visibility: "shared")
                if let remote = q.remoteID {
                    do {
                        try await client.update(remoteID: remote, body)
                    } catch APIError.server(status: 404, _) {
                        q.remoteID = try await client.create(body)
                    }
                } else {
                    q.remoteID = try await client.create(body)
                }
                q.needsSync = false
            }
            try context.save()
        }
    }

    private func pull(context: ModelContext, client: CommunityAPI) async throws {
        let remote = try await client.community().filter { $0.mine != true }
        let now = Date.now
        var byID: [Int: CommunityQuestion] = [:]
        for q in try context.fetch(FetchDescriptor<CommunityQuestion>()) { byID[q.remoteID] = q }
        var keep = Set<Int>()
        for r in remote {
            guard let rid = r.remoteID, r.options.count == 5, (1...4).contains(r.correct.count),
                  Set(r.correct).isSubset(of: Letters.all) else { continue }
            keep.insert(rid)
            let updated = r.updated.map { Date(timeIntervalSince1970: $0) } ?? now
            if let local = byID[rid] {
                local.author = r.author ?? "anonim"
                local.stem = r.question
                local.options = r.options
                local.correct = r.correct
                local.explanation = r.explanation ?? ""
                local.chapterID = (r.cid?.isEmpty ?? true) ? nil : r.cid
                local.updatedAt = updated
                local.fetchedAt = now
            } else {
                context.insert(CommunityQuestion(remoteID: rid, author: r.author ?? "anonim", stem: r.question,
                                                 options: r.options, correct: r.correct, explanation: r.explanation ?? "",
                                                 chapterID: (r.cid?.isEmpty ?? true) ? nil : r.cid, updatedAt: updated,
                                                 fetchedAt: now))
            }
        }
        for (rid, local) in byID where !keep.contains(rid) { context.delete(local) }
        try context.save()
    }

    func gradeOnServer(sectionKey: String, answer: String) async throws -> RecallResult {
        let r = try await api().gradeRecall(sectionKey: sectionKey, answer: answer)
        return RecallResult(score: max(0, min(100, r.score)), ideas: r.ideas, missingTerms: r.missing_terms ?? [],
                            foundTerms: r.found_terms ?? [], errors: r.errors ?? [], feedback: r.feedback ?? "",
                            grader: "server:" + r.grader, warning: r.warning)
    }
}
