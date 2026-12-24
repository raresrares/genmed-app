import Foundation
import SwiftData
import Testing
@testable import GenMed

/// Thread-safe in-memory token store for deterministic unit tests without Keychain entitlements.
final class MemoryTokenStore: TokenStorage, @unchecked Sendable {
    private let lock = NSLock()
    private var values: [String: String] = [:]
    var failWrites = false

    func read(_ account: String) -> String? {
        lock.lock(); defer { lock.unlock() }
        return values[account]
    }

    @discardableResult
    func write(_ value: String, for account: String) -> Bool {
        lock.lock(); defer { lock.unlock() }
        if failWrites { return false }
        values[account] = value
        return true
    }

    func delete(_ account: String) {
        lock.lock(); defer { lock.unlock() }
        values.removeValue(forKey: account)
    }
}

/// Dedicated URLProtocol for CommunityServiceTests so parallel execution never races with CommunityAPITests.StubProtocol.
final class ServiceStubProtocol: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var respond: (URLRequest) throws -> (Int, [String: String], Data) = { _ in (200, [:], Data()) }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        do {
            let (status, headers, body) = try Self.respond(request)
            let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: body)
            client?.urlProtocolDidFinishLoading(self)
        } catch {
            client?.urlProtocol(self, didFailWithError: error)
        }
    }
}

@MainActor
@Suite(.serialized)
struct CommunityServiceTests {
    func makeService(communityEnabled: Bool = true, defaultURL: String = "https://api.test.invalid") -> (CommunityService, MemoryTokenStore, String) {
        let suite = "ro.genmed.tests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        let tokens = MemoryTokenStore()
        let cfg = URLSessionConfiguration.ephemeral
        cfg.protocolClasses = [ServiceStubProtocol.self]
        let appConfig = AppConfig(info: [
            "AMCommunityBaseURL": defaultURL,
            "AMFeatureCommunity": communityEnabled ? "YES" : "NO",
        ])
        let svc = CommunityService(config: appConfig, keychain: tokens, defaults: defaults, urlSession: URLSession(configuration: cfg))
        return (svc, tokens, suite)
    }

    @Test func signInRefreshSignOutAndServerSwitchLifecycle() async throws {
        let (svc, tokens, suite) = makeService()
        defer { UserDefaults(suiteName: suite)?.removePersistentDomain(forName: suite) }

        ServiceStubProtocol.respond = { req in
            switch (req.httpMethod, req.url?.path) {
            case ("POST", "/api/register"):
                return (200, [:], Data(#"{"id":7,"name":"maria","token":"tok_abc123"}"#.utf8))
            case ("GET", "/api/me"):
                return (200, [:], Data(#"{"user":{"id":7,"name":"maria"},"llm":{"available":true,"model":"qwen38","reason":null}}"#.utf8))
            case ("POST", "/api/logout"):
                return (200, [:], Data(#"{"ok":true}"#.utf8))
            default:
                return (404, [:], Data())
            }
        }

        try await svc.signIn(name: "maria", password: "password123", register: true)
        #expect(svc.isSignedIn && svc.accountName == "maria")
        #expect(tokens.read("session-token") == "tok_abc123")
        #expect(svc.serverAI?.available == true)

        // Switching to a different valid server signs out locally
        #expect(!svc.setServer("http://insecure.example.com"))
        #expect(svc.setServer("https://other.test.invalid/"))
        #expect(svc.serverURL?.absoluteString == "https://other.test.invalid")
        #expect(!svc.isSignedIn && tokens.read("session-token") == nil)

        // Sign back in then sign out explicitly
        try await svc.signIn(name: "maria", password: "password123", register: true)
        #expect(svc.isSignedIn)
        await svc.signOut()
        #expect(!svc.isSignedIn && svc.accountName == nil && svc.serverAI == nil)
    }

    @Test func deleteAccountReportAndUAskWorkEndToEnd() async throws {
        let (svc, tokens, suite) = makeService()
        defer { UserDefaults(suiteName: suite)?.removePersistentDomain(forName: suite) }

        ServiceStubProtocol.respond = { req in
            switch (req.httpMethod, req.url?.path) {
            case ("POST", "/api/login"):
                return (200, [:], Data(#"{"id":3,"name":"alex","token":"tok_xyz"}"#.utf8))
            case ("GET", "/api/me"):
                return (200, [:], Data(#"{"user":{"id":3,"name":"alex"},"llm":{"available":false,"model":null,"reason":"off"}}"#.utf8))
            case ("POST", "/api/reports"):
                return (200, [:], Data(#"{"ok":true}"#.utf8))
            case ("POST", "/api/chat"):
                return (200, [:], Data(#"{"answer":"Răspuns clinic.","citations":[{"n":1,"cid":"c7","book":"Kumar","chapter":"Cap. 30","heading":"IC","page":1082,"modality":"concept"}],"mode":"simplified","generator":"vllm","warning":null}"#.utf8))
            case ("DELETE", "/api/account"):
                return (200, [:], Data(#"{"ok":true}"#.utf8))
            default:
                return (404, [:], Data())
            }
        }

        try await svc.signIn(name: "alex", password: "secret", register: false)
        try await svc.reportQuestion(qid: "synth-1", chapter: "c7", page: 1082, reason: "wrong_key", note: "Erata")
        let chat = try await svc.askUAsk(question: "Tratament IC?", mode: "simplified", cid: "c7")
        #expect(chat.answer == "Răspuns clinic." && chat.citations.first?.page == 1082)

        try await svc.deleteAccount()
        #expect(!svc.isSignedIn && tokens.read("session-token") == nil)
    }

    @Test func refreshServerInfoSignsOutOnUnauthorized() async throws {
        let (svc, tokens, suite) = makeService()
        defer { UserDefaults(suiteName: suite)?.removePersistentDomain(forName: suite) }

        ServiceStubProtocol.respond = { req in
            if req.url?.path == "/api/login" { return (200, [:], Data(#"{"id":1,"name":"ana","token":"t1"}"#.utf8)) }
            return (401, [:], Data())
        }
        try await svc.signIn(name: "ana", password: "pass", register: false)
        // /api/me returned 401 during signIn -> session cleared automatically
        #expect(!svc.isSignedIn && tokens.read("session-token") == nil)
    }

    @Test func syncPushesPullsPrunesAndRecoversFrom404() async throws {
        let (svc, _, suite) = makeService(communityEnabled: true)
        defer { UserDefaults(suiteName: suite)?.removePersistentDomain(forName: suite) }
        let container = try Store.makeContainer(inMemory: true)
        let ctx = container.mainContext

        let qCreate = UserQuestion(stem: "New", options: ["a", "b", "c", "d", "e"], correct: ["A"], explanation: "", chapterID: "c7", visibility: .shared)
        let qLost = UserQuestion(stem: "Lost", options: ["a", "b", "c", "d", "e"], correct: ["B"], explanation: "", chapterID: "c7", visibility: .shared)
        qLost.remoteID = 99
        let qDel = UserQuestion(stem: "Del", options: ["a", "b", "c", "d", "e"], correct: ["C"], explanation: "", chapterID: "c7", visibility: .shared)
        qDel.remoteID = 55; qDel.pendingDeletion = true; qDel.needsSync = true
        let staleComm = CommunityQuestion(remoteID: 1, author: "old", stem: "Old", options: ["a", "b", "c", "d", "e"], correct: ["A"], explanation: "", chapterID: nil, updatedAt: .now, fetchedAt: .now)
        ctx.insert(qCreate); ctx.insert(qLost); ctx.insert(qDel); ctx.insert(staleComm)
        try ctx.save()

        var nextID = 200
        ServiceStubProtocol.respond = { req in
            switch (req.httpMethod, req.url?.path) {
            case ("POST", "/api/login"):
                return (200, [:], Data(#"{"id":1,"name":"ana","token":"tok"}"#.utf8))
            case ("GET", "/api/me"):
                return (200, [:], Data(#"{"user":{"id":1,"name":"ana"},"llm":null}"#.utf8))
            case ("POST", "/api/myquestions"):
                nextID += 1
                return (200, [:], Data(#"{"id":\#(nextID)}"#.utf8))
            case ("PUT", "/api/myquestions/99"):
                return (404, [:], Data(#"{"error":"missing"}"#.utf8))
            case ("DELETE", "/api/myquestions/55"):
                return (200, [:], Data(#"{"ok":true}"#.utf8))
            case ("GET", "/api/community"):
                let payload = """
                {"questions":[
                  {"qid":"u-10","question":"Good?","options":["a","b","c","d","e"],"correct":["A"],"author":"ion","cid":"c7","updated":1000,"mine":false},
                  {"qid":"u-11","question":"Mine","options":["a","b","c","d","e"],"correct":["A"],"author":"ana","cid":"c7","updated":1000,"mine":true},
                  {"qid":"u-12","question":"Bad","options":["only-one"],"correct":["A"],"author":"x","cid":"c7","updated":1000,"mine":false}
                ]}
                """
                return (200, [:], Data(payload.utf8))
            default:
                return (404, [:], Data())
            }
        }

        try await svc.signIn(name: "ana", password: "pass", register: false)
        await svc.sync(context: ctx)

        #expect(svc.lastError == nil && svc.lastSync != nil)
        #expect(qCreate.remoteID != nil && !qCreate.needsSync)
        #expect(qLost.remoteID != 99 && qLost.remoteID != nil && !qLost.needsSync)
        let remainingMine = try ctx.fetch(FetchDescriptor<UserQuestion>())
        #expect(remainingMine.count == 2)  // qDel removed after DELETE
        let comm = try ctx.fetch(FetchDescriptor<CommunityQuestion>())
        #expect(comm.map(\.remoteID) == [10])  // stale id=1 pruned, mine & malformed skipped
    }

    @Test func gradeOnServerClampsScoreAndPrefixesGrader() async throws {
        let (svc, _, suite) = makeService()
        defer { UserDefaults(suiteName: suite)?.removePersistentDomain(forName: suite) }

        ServiceStubProtocol.respond = { req in
            switch req.url?.path {
            case "/api/login": return (200, [:], Data(#"{"id":1,"name":"ana","token":"t"}"#.utf8))
            case "/api/me": return (200, [:], Data(#"{"user":{"id":1,"name":"ana"},"llm":null}"#.utf8))
            case "/api/recall/grade":
                return (200, [:], Data(#"{"score":140,"ideas":[{"idea":"i1","status":"covered"}],"missing_terms":[],"found_terms":["t1"],"errors":[],"feedback":"Bun","grader":"vllm","warning":null}"#.utf8))
            default: return (404, [:], Data())
            }
        }
        try await svc.signIn(name: "ana", password: "pass", register: false)
        let r = try await svc.gradeOnServer(sectionKey: "c7|IC", answer: "FEVS scăzută")
        #expect(r.score == 100 && r.grader == "server:vllm" && r.foundTerms == ["t1"])
    }

    @Test func cloudSyncAndPasswordResetWorkEvenWhenCommunityUGCIsDisabled() async throws {
        let (svc, _, suite) = makeService(communityEnabled: false)
        defer { UserDefaults(suiteName: suite)?.removePersistentDomain(forName: suite) }
        let container = try Store.makeContainer(inMemory: true)
        let ctx = container.mainContext

        let localNote = Note(title: "Notiță locală", body: "Sepsis qSOFA", chapterID: "c13", page: 199)
        ctx.insert(localNote)
        try ctx.save()

        let remoteID = UUID().uuidString
        var sawSyncPost = false
        var sawForgot = false
        var sawReset = false

        ServiceStubProtocol.respond = { req in
            switch (req.httpMethod, req.url?.path) {
            case ("POST", "/api/register"):
                return (200, [:], Data(#"{"id":9,"name":"rares","token":"tok_pro"}"#.utf8))
            case ("GET", "/api/me"):
                return (200, [:], Data(#"{"user":{"id":9,"name":"rares"},"llm":null,"entitlement":{"tier":"pro_season","expires_at":1999999999}}"#.utf8))
            case ("POST", "/api/v1/sync"):
                sawSyncPost = true
                let body = """
                {"cursor":42,"applied":1,"skipped":0,"changes":[
                  {"seq":42,"store":"notes","record_id":"\(remoteID)","payload":{"id":"\(remoteID)","title":"Din Web","body":"Sync OK","chapterID":"c7","page":"1082"},"deleted":false,"updated_at":1700000000}
                ]}
                """
                return (200, [:], Data(body.utf8))
            case ("POST", "/api/v1/auth/forgot-password"):
                sawForgot = true
                return (200, [:], Data(#"{"ok":true,"dev_reset_token":"tok_reset_123456"}"#.utf8))
            case ("POST", "/api/v1/auth/reset-password"):
                sawReset = true
                return (200, [:], Data(#"{"ok":true}"#.utf8))
            default:
                return (404, [:], Data())
            }
        }

        try await svc.signIn(name: "rares", password: "password123", register: true, email: "rares@umf.ro")
        #expect(svc.isProOnServer)

        try await svc.syncCloudProgress(context: ctx)
        #expect(sawSyncPost && svc.lastCloudSync != nil)
        let notes = try ctx.fetch(FetchDescriptor<Note>())
        #expect(notes.count == 2)
        #expect(notes.contains { $0.title == "Din Web" && $0.page == 1082 })

        let forgot = try await svc.forgotPassword(email: "rares@umf.ro")
        #expect(sawForgot && forgot.dev_reset_token == "tok_reset_123456")
        try await svc.resetPassword(token: "tok_reset_123456", newPassword: "newpassword99")
        #expect(sawReset)
    }
}
