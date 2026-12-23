import Foundation
import SwiftData
import Testing
@testable import GenMed

// MARK: - Content loading (fixtures, including malformed data)

/// In-memory content files for tests.
struct FixtureSource: ContentSource {
    var files: [String: String]

    func data(named name: String) throws -> Data {
        guard let s = files[name] else { throw ContentError.missingFile(name + ".json") }
        return Data(s.utf8)
    }

    static let index = """
    {"format":1,"version":"test","builtAt":"2026-12-20T10:00:00Z","studyModel":"m","questionModel":"g",
     "books":[{"id":"Kumar","title":"Kumar & Clark","short":"Kumar","field":"Medicină internă"}],
     "chapters":[{"id":"c0","book":"Kumar","title":"Cap 1. Test","pageFrom":1,"pageTo":3,"questionCount":2,
                  "paragraphCount":1,"hasSummary":false,"hasAIMindmap":false,"recallCount":0,"clozeCount":1}]}
    """

    static func question(_ id: String, chapter: String = "c0", options: Int = 5, correct: String = "[\"A\"]") -> String {
        let opts = (0..<options).map { "\"o\($0)\"" }.joined(separator: ",")
        let ev = (0..<5).map { _ in "\"\"" }.joined(separator: ",")
        return """
        {"id":"\(id)","stem":"S","options":[\(opts)],"correct":\(correct),"pid":"Kumar/1#1","chapter":"\(chapter)",
         "page":2,"heading":"H","explanation":"E","evidence":[\(ev)]}
        """
    }

    static let chapter = """
    {"id":"c0","summary":null,"sections":[],"concepts":[],"pageGuides":[],
     "mindmap":{"center":"C","generated":false,"branches":[]},"recall":[],
     "cloze":[{"pid":"Kumar/1#1","page":2,"heading":"H","generated":true,"parts":[{"text":"A "},{"blank":"b"},{"text":"."}]}]}
    """

    static var valid: FixtureSource {
        FixtureSource(files: ["content-index": index, "content-questions": "[\(question("q1")),\(question("q2"))]",
                              "content-chapter-c0": chapter])
    }
}

@MainActor
struct ContentStoreTests {
    @Test func loadsValidContent() async throws {
        let store = ContentStore(source: FixtureSource.valid)
        await store.load()
        #expect(store.state == .ready)
        #expect(store.questions.count == 2)
        #expect(store.questionIDsByChapter["c0"] == ["q1", "q2"])
        let body = try await store.chapter("c0")
        #expect(body.cloze.first?.blanks == ["b"])
    }

    @Test func dropsMalformedQuestionsInsteadOfFailing() async {
        var source = FixtureSource.valid
        source.files["content-questions"] = "[\(FixtureSource.question("ok")),\(FixtureSource.question("four", options: 4)),"
            + "\(FixtureSource.question("bad-letter", correct: "[\"Z\"]")),\(FixtureSource.question("orphan", chapter: "c9")),"
            + "\(FixtureSource.question("ok"))]"
        let store = ContentStore(source: source)
        await store.load()
        #expect(store.state == .ready)
        #expect(Array(store.questions.keys) == ["ok"])
        #expect(store.droppedQuestions == 4)
    }

    @Test func missingFileFailsWithMessage() async {
        var source = FixtureSource.valid
        source.files["content-questions"] = nil
        let store = ContentStore(source: source)
        await store.load()
        guard case .failed(let message) = store.state else { Issue.record("expected failure"); return }
        #expect(message.contains("content-questions.json"))
    }

    @Test func corruptJSONFailsWithMessage() async {
        var source = FixtureSource.valid
        source.files["content-index"] = "{\"format\": 1, \"version\": "
        let store = ContentStore(source: source)
        await store.load()
        guard case .failed(let message) = store.state else { Issue.record("expected failure"); return }
        #expect(message.contains("content-index"))
    }

    @Test func newerFormatIsRefused() async {
        var source = FixtureSource.valid
        source.files["content-index"] = FixtureSource.index.replacingOccurrences(of: "\"format\":1", with: "\"format\":99")
        let store = ContentStore(source: source)
        await store.load()
        #expect(store.state == .failed(ContentError.unsupportedFormat(99).localizedDescription))
    }

    @Test func unknownChapterThrows() async {
        let store = ContentStore(source: FixtureSource.valid)
        await store.load()
        await #expect(throws: ContentError.unknownChapter("c7")) { try await store.chapter("c7") }
    }

    @Test func loadsFormatV2PerChapterFilesAndCutoffs() async throws {
        let idx2 = """
        {"format":2,"version":"v2test","builtAt":"2026-12-24T00:00:00Z","erataVersion":"MS-2026",
         "books":[{"id":"Kumar","title":"Kumar & Clark","short":"Kumar","field":"Medicină internă","examWeight":0.52}],
         "chapters":[{"id":"c7","book":"Kumar","title":"Cap. 30. Cardiologie","pageFrom":1045,"pageTo":1128,
                      "questionCount":1,"csCount":0,"cmCount":1,"multihopCount":1,"conceptCount":1,"cutoffDrillCount":1,
                      "estRealExamHits":40,"yieldTier":"hot","hasSummary":true,"hasAIMindmap":true,"recallCount":0,"clozeCount":0}]}
        """
        let q7 = """
        [{"id":"ms_v2-1","kind":"multihop","pattern":"synthesis","stem":"S","options":["a","b","c","d","e"],
          "correct":["A","B"],"chapter":"c7","page":1082,"printedPages":[1082],"heading":"IC",
          "hint":"Indiciu","explanation":"Obiectiv","optionRationales":["C","C","G","G","G"],"conceptIds":["c7-ic"]}]
        """
        let cut = """
        {"drills":[{"id":"cut-1","chapter":"c7","book":"Kumar","printedPage":1082,"category":"cutoff",
                    "heading":"IC","prompt":"FEVS redusă?","answer":"< 40%","source":"Kumar · p. 1082"}],
         "roCutoffs":{"scaleMax":950,"passThresholdFraction":0.6,"specialties":[{"name":"Cardiologie","centers":{"București":832}}]}}
        """
        let src = FixtureSource(files: ["content-index": idx2, "content-questions-c7": q7, "content-cutoffs": cut])
        let store = ContentStore(source: src)
        await store.load()
        #expect(store.state == .ready)
        #expect(store.questions["ms_v2-1"]?.page == 1082)
        #expect(store.questions["ms_v2-1"]?.hint == "Indiciu")
        let bundle = await store.cutoffs()
        #expect(bundle.drills.count == 1)
        #expect(bundle.roCutoffs?.scaleMax == 950)
    }
}

// MARK: - Backup export and restore

@MainActor
struct BackupTests {
    func populated() throws -> ModelContainer {
        let container = try Store.makeContainer(inMemory: true)
        let ctx = container.mainContext
        let t = TestSession(title: "Simulare", mode: .exam, live: false, timeLimit: 3600,
                            items: [TestItem(qid: "q1", perm: [4, 3, 2, 1, 0])], now: Date(timeIntervalSince1970: 1_000))
        t.finishedAt = Date(timeIntervalSince1970: 2_000)
        t.score = 4
        ctx.insert(t)
        let a = Answer(qid: "q1", selected: ["C"], grade: GradeResult(exact: true, points: 4, maxPoints: 4), at: Date(timeIntervalSince1970: 1_500))
        a.test = t
        ctx.insert(a)
        ctx.insert(Note(title: "Notă", body: "„citat”", tags: ["cardio"], chapterID: "c0", pid: "Kumar/1#1", page: 2))
        let deck = Deck(name: "Set")
        ctx.insert(deck)
        let card = Card(front: "F", back: "B")
        card.schedule = CardSchedule(ease: 2.1, intervalDays: 6, reps: 2, lapses: 1, due: Date(timeIntervalSince1970: 9_000))
        card.deck = deck
        ctx.insert(card)
        ctx.insert(UserQuestion(stem: "Q", options: ["a", "b", "c", "d", "e"], correct: ["A"], explanation: "", chapterID: nil,
                                visibility: .shared))
        try ctx.save()
        return container
    }

    @Test func restoreReproducesTheExport() throws {
        let source = try populated()
        let data = try Backup.export(context: source.mainContext, contentVersion: "v1")
        let target = try Store.makeContainer(inMemory: true)
        target.mainContext.insert(Note(title: "va fi înlocuită", body: ""))
        try Backup.restore(try Backup.parse(data), into: target.mainContext)

        let ctx = target.mainContext
        let tests = try ctx.fetch(FetchDescriptor<TestSession>())
        #expect(tests.count == 1)
        #expect(tests[0].items == [TestItem(qid: "q1", perm: [4, 3, 2, 1, 0])])
        #expect(tests[0].answers.first?.selected == ["C"])
        #expect(tests[0].finishedAt == Date(timeIntervalSince1970: 2_000))
        let notes = try ctx.fetch(FetchDescriptor<Note>())
        #expect(notes.map(\.title) == ["Notă"])
        let cards = try ctx.fetch(FetchDescriptor<Card>())
        #expect(cards.first?.schedule == CardSchedule(ease: 2.1, intervalDays: 6, reps: 2, lapses: 1, due: Date(timeIntervalSince1970: 9_000)))
        #expect(cards.first?.deck?.name == "Set")
        let questions = try ctx.fetch(FetchDescriptor<UserQuestion>())
        #expect(questions.first?.visibility == .private)  // must be shared again explicitly
        // A second export of the restored data equals the first apart from the timestamp.
        let again = try Backup.parse(try Backup.export(context: ctx, contentVersion: "v1"))
        let first = try Backup.parse(data)
        #expect(again.tests.count == first.tests.count && again.notes.count == first.notes.count)
    }

    /// `web-backup.json` is written by the web app (web/tests/backup.test.mjs) and fails there if the export changes.
    @Test func restoresABackupMadeByTheWebApp() throws {
        let url = try #require(Bundle(for: StubProtocol.self).url(forResource: "web-backup", withExtension: "json"))
        let file = try Backup.parse(try Data(contentsOf: url))
        let container = try Store.makeContainer(inMemory: true)
        let ctx = container.mainContext
        try Backup.restore(file, into: ctx)

        let tests = try ctx.fetch(FetchDescriptor<TestSession>(sortBy: [SortDescriptor(\.createdAt)]))
        #expect(tests.map(\.mode) == [.exam, .practice])
        #expect(tests[0].items.first == TestItem(qid: "q1", perm: [4, 3, 2, 1, 0]))
        #expect(tests[0].answers.map(\.selected) == [["C"]])
        #expect(tests[0].finishedAt == (try? Date("2026-12-20T09:00:00Z", strategy: .iso8601)))
        #expect(tests[1].finishedAt == nil && tests[1].score == nil)
        let notes = try ctx.fetch(FetchDescriptor<Note>())
        #expect(Set(notes.map(\.title)) == ["Notă", "Fără sursă"])
        let card = try #require(try ctx.fetch(FetchDescriptor<Card>()).first)
        #expect(card.ease == 2.15 && card.intervalDays == 7.2 && card.reps == 3 && card.deck?.name == "Flashcarduri")
        let question = try #require(try ctx.fetch(FetchDescriptor<UserQuestion>()).first)
        #expect(question.visibility == .private && question.chapterID == "c0")
        let recall = try #require(try ctx.fetch(FetchDescriptor<RecallAttempt>()).first)
        #expect(recall.result?.ideas.map(\.status) == [.covered, .missing, .partial])
        #expect(try ctx.fetchCount(FetchDescriptor<ClozeAttempt>()) == 1)
        #expect(try ctx.fetchCount(FetchDescriptor<StudyEvent>()) == 2)
    }

    @Test func datesAreWrittenInUTC() throws {
        let container = try populated()  // keep the container alive while its context is used
        let data = try Backup.export(context: container.mainContext, contentVersion: nil)
        let text = String(decoding: data, as: UTF8.self)
        #expect(text.contains("\"1970-01-01T00:33:20Z\""))  // 2 000 s after the epoch, finishedAt
    }

    @Test func invalidFilesAreRejectedBeforeTouchingData() {
        #expect(throws: (any Error).self) { try Backup.parse(Data("nu e json".utf8)) }
        #expect(throws: (any Error).self) { try Backup.parse(Data("{\"app\":\"alta\"}".utf8)) }
        let badPerm = """
        {"format":1,"app":"genMed","exportedAt":"2026-12-20T10:00:00Z","tests":[{"id":"\(UUID())","title":"x","mode":"exam",
         "createdAt":"2026-12-20T10:00:00Z","live":false,"timeLimit":0,"items":[{"qid":"q","perm":[0,0,0,0,0]}],"flagged":[],
         "currentIndex":0,"answers":[]}],"notes":[],"questions":[],"decks":[],"recall":[],"cloze":[],"events":[]}
        """
        #expect(throws: (any Error).self) { try Backup.parse(Data(badPerm.utf8)) }
        let future = """
        {"format":9,"app":"genMed","exportedAt":"2026-12-20T10:00:00Z","tests":[],"notes":[],"questions":[],"decks":[],
         "recall":[],"cloze":[],"events":[]}
        """
        #expect(throws: (any Error).self) { try Backup.parse(Data(future.utf8)) }
    }
}

// MARK: - Community API: failures are mapped, never crash

/// Serves canned responses to URLSession.
final class StubProtocol: URLProtocol, @unchecked Sendable {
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

@Suite(.serialized)
struct CommunityAPITests {
    var api: CommunityAPI {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return CommunityAPI(baseURL: URL(string: "https://test.invalid")!, token: "ab12cd34ef56ab12cd34", session: URLSession(configuration: config))
    }

    @Test func decodesHealth() async throws {
        StubProtocol.respond = { req in
            #expect(req.url?.path == "/health")
            return (200, [:], Data(#"{"status":"ok","questions":3807}"#.utf8))
        }
        #expect(try await api.health().questions == 3807)
    }

    @Test func sendsBearerToken() async throws {
        StubProtocol.respond = { req in
            #expect(req.value(forHTTPHeaderField: "Authorization") == "Bearer ab12cd34ef56ab12cd34")
            return (200, [:], Data(#"{"questions":[]}"#.utf8))
        }
        #expect(try await api.community().isEmpty)
    }

    @Test func offlineIsReportedAsOffline() async {
        StubProtocol.respond = { _ in throw URLError(.notConnectedToInternet) }
        await #expect(throws: APIError.offline) { try await api.community() }
    }

    @Test func timeoutIsReported() async {
        StubProtocol.respond = { _ in throw URLError(.timedOut) }
        await #expect(throws: APIError.timeout) { try await api.health() }
    }

    @Test func serverErrorKeepsTheServersMessage() async {
        StubProtocol.respond = { _ in (500, [:], Data(#"{"error":"Ceva nu a mers."}"#.utf8)) }
        await #expect(throws: APIError.server(status: 500, message: "Ceva nu a mers.")) { try await api.community() }
    }

    @Test func htmlErrorPageStillMapsToServerError() async {
        StubProtocol.respond = { _ in (502, [:], Data("<html>Bad gateway</html>".utf8)) }
        await #expect(throws: APIError.server(status: 502, message: nil)) { try await api.community() }
    }

    @Test func unauthorizedAndRateLimited() async {
        StubProtocol.respond = { _ in (401, [:], Data()) }
        await #expect(throws: APIError.unauthorized) { try await api.community() }
        StubProtocol.respond = { _ in (429, ["Retry-After": "30"], Data()) }
        await #expect(throws: APIError.rateLimited(retryAfter: 30)) { try await api.community() }
    }

    @Test func unexpectedJSONIsInvalidResponse() async {
        StubProtocol.respond = { _ in (200, [:], Data(#"{"questions":"nu e listă"}"#.utf8)) }
        await #expect(throws: APIError.invalidResponse("format")) { try await api.community() }
    }

    @Test func missingTokenFailsBeforeAnyRequest() async {
        var noToken = api
        noToken.token = nil
        StubProtocol.respond = { _ in Issue.record("no request expected"); return (200, [:], Data()) }
        await #expect(throws: APIError.unauthorized) { try await noToken.community() }
    }

    @Test func deleteAccountReportChatAndSyncDeltaWork() async throws {
        StubProtocol.respond = { req in
            switch (req.httpMethod, req.url?.path) {
            case ("DELETE", "/api/account"):
                return (200, [:], Data(#"{"ok":true}"#.utf8))
            case ("POST", "/api/reports"):
                return (200, [:], Data(#"{"ok":true}"#.utf8))
            case ("POST", "/api/chat"):
                return (200, [:], Data(#"{"answer":"Răspuns","citations":[{"n":1,"cid":"c7","book":"Kumar","chapter":"Cap. 30","heading":"IC","page":1082,"modality":"concept"}],"mode":"simplified","generator":"vllm","warning":null}"#.utf8))
            case ("POST", "/api/v1/sync"):
                return (200, [:], Data(#"{"cursor":5,"applied":1,"skipped":0}"#.utf8))
            default:
                return (404, [:], Data())
            }
        }
        try await api.deleteAccount()
        try await api.reportQuestion(.init(qid: "synth-1", chapter: "c7", page: 1082, reason: "typo", note: ""))
        let chat = try await api.chat(question: "IC tratament", cid: "c7")
        #expect(chat.citations.first?.page == 1082)
        let sync = try await api.syncDelta(sinceCursor: 0, changes: [.init(store: "notes", record_id: "n1", payload: ["id": "n1"], deleted: false, updated_at: 100)])
        #expect(sync.cursor == 5 && sync.applied == 1)
    }
}

// MARK: - Recall grading

struct RecallGraderTests {
    let lexicon = Lexicon(stopwords: ["si", "in", "la", "este", "sunt"],
                          idf: ["litiaz": 5, "biliar": 4, "colest": 6, "ecogra": 5, "calcul": 4])

    @Test func fullAnswerCoversEveryIdea() {
        let ideas = ["Litiaza biliară este frecventă.", "Calculii sunt de colesterol.", "Diagnosticul se face prin ecografie."]
        let r = KeywordRecallGrader(lexicon: lexicon).grade(ideas: ideas, originalText: ideas.joined(separator: " "),
                                                            answer: ideas.joined(separator: " "))
        #expect(r.score == 100)
        #expect(r.ideas.allSatisfy { $0.status == .covered })
        #expect(r.missingTerms.isEmpty)
    }

    @Test func emptyAnswerScoresZeroAndListsMissingTerms() {
        let ideas = ["Calculii sunt de colesterol."]
        let r = KeywordRecallGrader(lexicon: lexicon).grade(ideas: ideas, originalText: "Calculii sunt de colesterol.", answer: "")
        #expect(r.score == 0)
        #expect(r.missingTerms.contains("colesterol"))
    }

    @Test func accentsAndEndingsDoNotMatter() {
        let r = KeywordRecallGrader(lexicon: lexicon).grade(ideas: ["Ecografia confirmă litiaza."], originalText: "",
                                                            answer: "ecografie, litiazei")
        #expect(r.ideas.first?.status == .covered)
    }
}
