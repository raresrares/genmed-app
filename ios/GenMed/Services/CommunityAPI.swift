import Foundation

enum APIError: LocalizedError, Equatable {
    case notConfigured
    case offline
    case timeout
    case network(String)
    case unauthorized
    case rateLimited(retryAfter: Int?)
    case server(status: Int, message: String?)
    case invalidResponse(String)

    var errorDescription: String? {
        switch self {
        case .notConfigured: "Serverul comunității nu este configurat."
        case .offline: "Nu există conexiune la internet."
        case .timeout: "Serverul nu a răspuns la timp."
        case .network(let d): "Eroare de rețea: \(d)"
        case .unauthorized: "Sesiunea a expirat. Autentifică-te din nou."
        case .rateLimited(let s): "Prea multe cereri. Reîncearcă\(s.map { " peste \($0) s" } ?? " puțin mai târziu")."
        case .server(let status, let m): m ?? "Serverul a răspuns cu eroarea \(status)."
        case .invalidResponse(let d): "Răspuns neașteptat de la server (\(d))."
        }
    }
}

/// Wire types of app/server.py.
enum API {
    struct Health: Decodable, Sendable { let status: String; let questions: Int?; let version: String? }
    struct Session: Decodable, Sendable { let id: Int; let name: String; let token: String }
    struct EntitlementInfo: Decodable, Sendable {
        let tier: String
        let expires_at: Double?
    }

    struct SyncChangeDTO: Codable, Sendable {
        let store: String
        let record_id: String
        let payload: [String: String]?
        let deleted: Bool
        let updated_at: Double
    }

    struct SyncRemoteChangeDTO: Decodable, Sendable {
        let seq: Int
        let store: String
        let record_id: String
        let payload: [String: String]?
        let deleted: Bool
        let updated_at: Double

        private enum CodingKeys: String, CodingKey {
            case seq, store, record_id, payload, deleted, updated_at
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            seq = try c.decode(Int.self, forKey: .seq)
            store = try c.decode(String.self, forKey: .store)
            record_id = try c.decode(String.self, forKey: .record_id)
            deleted = (try? c.decode(Bool.self, forKey: .deleted)) ?? false
            updated_at = (try? c.decode(Double.self, forKey: .updated_at)) ?? 0
            // Server payloads from Web may include nested numbers/arrays; decode string fields safely without failing the batch.
            payload = try? c.decode([String: String].self, forKey: .payload)
        }
    }

    struct SyncResponseDTO: Decodable, Sendable {
        let cursor: Int
        let applied: Int
        let skipped: Int
        let changes: [SyncRemoteChangeDTO]?
    }

    struct ForgotResponse: Decodable, Sendable {
        let ok: Bool?
        let dev_reset_token: String?
    }

    struct PricingInfo: Decodable, Sendable {
        let exam_date: String
        let days_left: Int
        let monthly_ron: Int
        let season_ron: Int
        let currency: String
    }

    struct Me: Decodable, Sendable {
        struct User: Decodable, Sendable { let id: Int; let name: String }
        struct LLM: Decodable, Sendable { let available: Bool; let model: String?; let reason: String? }
        let user: User?
        let llm: LLM?
        let entitlement: EntitlementInfo?
    }
    struct SharedQuestion: Decodable, Sendable {
        let qid: String
        let question: String
        let options: [String]
        let correct: [String]
        let explanation: String?
        let cid: String?
        let author: String?
        let mine: Bool?
        let updated: Double?

        var remoteID: Int? { qid.hasPrefix("u-") ? Int(qid.dropFirst(2)) : nil }
    }
    struct CommunityList: Decodable, Sendable { let questions: [SharedQuestion] }
    struct Created: Decodable, Sendable { let id: Int }
    struct OK: Decodable, Sendable { let ok: Bool? }
    struct ErrorBody: Decodable, Sendable { let error: String }

    struct QuestionBody: Encodable, Sendable {
        let question: String
        let options: [String]
        let correct: [String]
        let explanation: String
        let cid: String
        let visibility: String
    }

    struct ChatCitation: Decodable, Sendable, Hashable {
        let n: Int
        let cid: String?
        let book: String
        let chapter: String
        let heading: String?
        let page: Int?
        let modality: String?
    }

    struct ChatResponse: Decodable, Sendable {
        let answer: String
        let citations: [ChatCitation]
        let mode: String
        let generator: String
        let warning: String?
    }

    struct ReportBody: Encodable, Sendable {
        let qid: String
        let chapter: String
        let page: Int?
        let reason: String
        let note: String
    }

    struct RecallGrade: Decodable, Sendable {
        let score: Int
        let ideas: [IdeaVerdict]
        let errors: [String]?
        let feedback: String?
        let missing_terms: [String]?
        let found_terms: [String]?
        let grader: String
        let warning: String?
    }
}

/// HTTP client for the community server (app/server.py). Stateless apart from the base URL and token;
/// every call maps transport and HTTP failures to `APIError`.
struct CommunityAPI: Sendable {
    let baseURL: URL
    var token: String?
    var session: URLSession = .shared
    var timeout: TimeInterval = 20

    func health() async throws -> API.Health { try await send("GET", "/health", auth: false) }

    func login(name: String, password: String) async throws -> API.Session {
        try await send("POST", "/api/login", body: ["name": name, "password": password, "client": "native"], auth: false)
    }

    func register(name: String, password: String, email: String? = nil) async throws -> API.Session {
        var body: [String: String] = ["name": name, "password": password, "client": "native"]
        if let email = email?.trimmingCharacters(in: .whitespacesAndNewlines), !email.isEmpty {
            body["email"] = email
        }
        return try await send("POST", "/api/register", body: body, auth: false)
    }

    func forgotPassword(email: String) async throws -> API.ForgotResponse {
        try await send("POST", "/api/v1/auth/forgot-password", body: ["email": email], auth: false)
    }

    func resetPassword(token: String, newPassword: String) async throws {
        let _: API.OK = try await send("POST", "/api/v1/auth/reset-password", body: ["token": token, "new_password": newPassword], auth: false)
    }

    func pricing() async throws -> API.PricingInfo {
        try await send("GET", "/api/v1/billing/pricing", auth: false)
    }

    func logout() async throws { let _: API.OK = try await send("POST", "/api/logout", body: [String: String]()) }

    func me() async throws -> API.Me { try await send("GET", "/api/me") }

    func community() async throws -> [API.SharedQuestion] {
        let list: API.CommunityList = try await send("GET", "/api/community")
        return list.questions
    }

    func create(_ q: API.QuestionBody) async throws -> Int {
        let c: API.Created = try await send("POST", "/api/myquestions", body: q)
        return c.id
    }

    func update(remoteID: Int, _ q: API.QuestionBody) async throws {
        let _: API.OK = try await send("PUT", "/api/myquestions/\(remoteID)", body: q)
    }

    func delete(remoteID: Int) async throws {
        let _: API.OK = try await send("DELETE", "/api/myquestions/\(remoteID)", body: [String: String]())
    }

    func gradeRecall(sectionKey: String, answer: String) async throws -> API.RecallGrade {
        let body: [String: String] = ["key": sectionKey, "answer": answer]
        return try await send("POST", "/api/recall/grade", body: body, timeout: 200)
    }

    func deleteAccount() async throws {
        let _: API.OK = try await send("DELETE", "/api/account", body: [String: String]())
    }

    func reportQuestion(_ report: API.ReportBody) async throws {
        let _: API.OK = try await send("POST", "/api/reports", body: report, auth: false)
    }

    func chat(question: String, mode: String = "simplified", cid: String? = nil) async throws -> API.ChatResponse {
        var body: [String: String] = ["question": question, "mode": mode]
        if let cid, !cid.isEmpty { body["cid"] = cid }
        return try await send("POST", "/api/chat", body: body, timeout: 120)
    }

    func syncDelta(sinceCursor: Int, changes: [API.SyncChangeDTO]) async throws -> API.SyncResponseDTO {
        struct Body: Encodable { let since_cursor: Int; let changes: [API.SyncChangeDTO] }
        return try await send("POST", "/api/v1/sync", body: Body(since_cursor: sinceCursor, changes: changes))
    }

    // MARK: Transport

    private func send<T: Decodable>(_ method: String, _ path: String, auth: Bool = true,
                                    timeout: TimeInterval? = nil) async throws -> T {
        try await perform(method, path, bodyData: nil, auth: auth, timeout: timeout)
    }

    private func send<T: Decodable, B: Encodable>(_ method: String, _ path: String, body: B, auth: Bool = true,
                                                  timeout: TimeInterval? = nil) async throws -> T {
        let data: Data
        do { data = try JSONEncoder().encode(body) } catch { throw APIError.invalidResponse("cerere") }
        return try await perform(method, path, bodyData: data, auth: auth, timeout: timeout)
    }

    private func perform<T: Decodable>(_ method: String, _ path: String, bodyData: Data?, auth: Bool,
                                       timeout: TimeInterval?) async throws -> T {
        guard let url = URL(string: path, relativeTo: baseURL) else { throw APIError.notConfigured }
        var req = URLRequest(url: url, timeoutInterval: timeout ?? self.timeout)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        if let bodyData {
            req.httpBody = bodyData
            req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        }
        if auth {
            guard let token else { throw APIError.unauthorized }
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        let data: Data, response: URLResponse
        let target = "\(url.host() ?? "?")\(url.port.map { ":\($0)" } ?? "")"
        do {
            (data, response) = try await session.data(for: req)
        } catch let e as URLError {
            AppLog.network.error("\(method) \(target)\(path): URLError \(e.code.rawValue)")
            switch e.code {
            case .notConnectedToInternet, .networkConnectionLost, .dataNotAllowed: throw APIError.offline
            case .timedOut: throw APIError.timeout
            default: throw APIError.network(e.localizedDescription)
            }
        }
        guard let http = response as? HTTPURLResponse else { throw APIError.invalidResponse("fără HTTP") }
        guard (200..<300).contains(http.statusCode) else {
            let message = try? JSONDecoder().decode(API.ErrorBody.self, from: data).error
            AppLog.network.error("\(method) \(target)\(path): HTTP \(http.statusCode)")
            switch http.statusCode {
            case 401: throw APIError.unauthorized
            case 429: throw APIError.rateLimited(retryAfter: (http.value(forHTTPHeaderField: "Retry-After")).flatMap { Int($0) })
            default: throw APIError.server(status: http.statusCode, message: message)
            }
        }
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            AppLog.network.error("\(method) \(target)\(path): undecodable response")
            throw APIError.invalidResponse("format")
        }
    }
}
