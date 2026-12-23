import Foundation
import Observation

enum ContentError: LocalizedError, Equatable {
    case missingFile(String)
    case unreadable(String, String)
    case unsupportedFormat(Int)
    case unknownChapter(String)

    var errorDescription: String? {
        switch self {
        case .missingFile(let name):
            "Lipsește fișierul de conținut „\(name)”. Rulează build_content_v2.py și recompilează aplicația."
        case .unreadable(let name, let detail):
            "Fișierul de conținut „\(name)” este deteriorat (\(detail))."
        case .unsupportedFormat(let f):
            "Conținutul are formatul \(f), mai nou decât această versiune a aplicației."
        case .unknownChapter(let id):
            "Capitolul \(id) nu există în conținut."
        }
    }
}

/// Where content files are read from. The app uses the main bundle; tests inject fixtures.
protocol ContentSource: Sendable {
    func data(named name: String) throws -> Data
}

struct BundleContentSource: ContentSource {
    let bundle: Bundle

    func data(named name: String) throws -> Data {
        guard let url = bundle.url(forResource: name, withExtension: "json") else {
            throw ContentError.missingFile(name + ".json")
        }
        do { return try Data(contentsOf: url) } catch {
            throw ContentError.unreadable(name, error.localizedDescription)
        }
    }
}

/// Loads and indexes the bundled Format v2 content (legal-scrubbed, split per chapter).
@MainActor
@Observable
final class ContentStore {
    nonisolated static let supportedFormat = 2

    enum State: Equatable {
        case loading
        case ready
        case failed(String)
    }

    private(set) var state: State = .loading
    private(set) var index: ContentIndex?
    private(set) var questions: [String: BankQuestion] = [:]
    private(set) var questionIDsByChapter: [String: [String]] = [:]
    private(set) var droppedQuestions = 0

    @ObservationIgnored private var chapterCache: [String: ChapterContent] = [:]
    @ObservationIgnored private var lexiconCache: Lexicon?
    @ObservationIgnored private var cutoffsCache: CutoffsBundle?
    @ObservationIgnored private let source: any ContentSource

    init(source: any ContentSource = BundleContentSource(bundle: .main)) {
        self.source = source
    }

    var chapters: [ChapterInfo] { index?.chapters ?? [] }
    var books: [Book] { index?.books ?? [] }

    func load() async {
        guard state != .ready else { return }
        state = .loading
        let source = self.source
        do {
            let loaded = try await Task.detached(priority: .userInitiated) {
                try Self.decodeCore(source: source)
            }.value
            index = loaded.index
            questions = loaded.questions
            questionIDsByChapter = loaded.byChapter
            droppedQuestions = loaded.dropped
            if loaded.dropped > 0 {
                AppLog.content.error("Dropped \(loaded.dropped) malformed questions")
            }
            AppLog.content.info("Content v\(loaded.index.format) (\(loaded.index.version)): \(loaded.questions.count) questions, \(loaded.index.chapters.count) chapters")
            state = .ready
        } catch {
            AppLog.content.fault("Content failed to load: \(error.localizedDescription)")
            state = .failed(error.localizedDescription)
        }
    }

    private struct Core: Sendable {
        let index: ContentIndex
        let questions: [String: BankQuestion]
        let byChapter: [String: [String]]
        let dropped: Int
    }

    nonisolated private static func decodeCore(source: any ContentSource) throws -> Core {
        let index: ContentIndex = try decode("content-index", source: source)
        guard index.format <= supportedFormat else { throw ContentError.unsupportedFormat(index.format) }
        let known = Set(index.chapters.map(\.id))
        var all: [BankQuestion] = []
        if index.format == 1 {
            all = try decode("content-questions", source: source)
        } else {
            for ch in index.chapters {
                let list: [BankQuestion] = try decode("content-questions-\(ch.id)", source: source)
                all.append(contentsOf: list)
            }
        }
        var map: [String: BankQuestion] = [:]
        var byChapter: [String: [String]] = [:]
        var dropped = 0
        for q in all {
            guard q.isWellFormed, known.contains(q.chapter), map[q.id] == nil else { dropped += 1; continue }
            map[q.id] = q
            byChapter[q.chapter, default: []].append(q.id)
        }
        return Core(index: index, questions: map, byChapter: byChapter, dropped: dropped)
    }

    nonisolated static func decode<T: Decodable>(_ name: String, source: any ContentSource) throws -> T {
        let data = try source.data(named: name)
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch let error as DecodingError {
            throw ContentError.unreadable(name, Self.describe(error))
        }
    }

    nonisolated private static func describe(_ error: DecodingError) -> String {
        switch error {
        case .dataCorrupted(let c): "JSON invalid la \(c.codingPath.map(\.stringValue).joined(separator: "."))"
        case .keyNotFound(let k, _): "lipsește cheia \(k.stringValue)"
        case .typeMismatch(_, let c), .valueNotFound(_, let c):
            "tip greșit la \(c.codingPath.map(\.stringValue).joined(separator: "."))"
        @unknown default: "eroare de decodare"
        }
    }

    // MARK: Lookups

    func chapterInfo(_ id: String) -> ChapterInfo? { chapters.first { $0.id == id } }
    func book(_ id: String) -> Book? { books.first { $0.id == id } }
    func chapters(inBook book: String) -> [ChapterInfo] { chapters.filter { $0.book == book } }
    func chapterOrder(_ id: String) -> Int { chapters.firstIndex { $0.id == id } ?? Int.max }

    func chapter(_ id: String) async throws -> ChapterContent {
        if let cached = chapterCache[id] { return cached }
        guard chapterInfo(id) != nil else { throw ContentError.unknownChapter(id) }
        let source = self.source
        let body: ChapterContent = try await Task.detached(priority: .userInitiated) {
            try Self.decode("content-chapter-\(id)", source: source)
        }.value
        chapterCache[id] = body
        return body
    }

    func lexicon() async throws -> Lexicon {
        if let lexiconCache { return lexiconCache }
        let source = self.source
        let lex: Lexicon = try await Task.detached(priority: .userInitiated) {
            try Self.decode("content-lexicon", source: source)
        }.value
        lexiconCache = lex
        return lex
    }

    func cutoffs() async -> CutoffsBundle {
        if let cutoffsCache { return cutoffsCache }
        let source = self.source
        let bundle = (try? await Task.detached(priority: .userInitiated) {
            try Self.decode("content-cutoffs", source: source) as CutoffsBundle
        }.value) ?? CutoffsBundle(drills: [], roCutoffs: nil)
        cutoffsCache = bundle
        return bundle
    }

    func citation(for q: BankQuestion) -> Citation {
        let ch = chapterInfo(q.chapter)
        return Citation(bookTitle: ch.flatMap { book($0.book)?.short } ?? "",
                        chapterTitle: ch?.title ?? "",
                        chapterID: q.chapter,
                        heading: q.heading,
                        page: q.page,
                        pid: q.pid,
                        quote: nil)
    }

    func citation(chapterID: String, heading: String?, page: Int?, pid: String?, quote: String?) -> Citation {
        let ch = chapterInfo(chapterID)
        return Citation(bookTitle: ch.flatMap { book($0.book)?.short } ?? "", chapterTitle: ch?.title ?? "",
                        chapterID: chapterID, heading: heading, page: page, pid: pid, quote: nil)
    }
}
