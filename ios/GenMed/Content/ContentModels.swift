import Foundation

/// Read-only learning content shipped in the app bundle (built by `ios/tools/build_content.py`).
/// These types mirror the JSON files exactly; they are value types and safe to pass between threads.

struct ContentIndex: Codable, Sendable {
    let format: Int
    let version: String
    let builtAt: String
    let studyModel: String?
    let questionModel: String?
    let books: [Book]
    let chapters: [ChapterInfo]
}

struct Book: Codable, Sendable, Identifiable, Hashable {
    let id: String
    let title: String
    let short: String
    let field: String
}

struct ChapterInfo: Codable, Sendable, Identifiable, Hashable {
    let id: String
    let book: String
    let title: String
    let pageFrom: Int
    let pageTo: Int
    let questionCount: Int
    let paragraphCount: Int
    let hasSummary: Bool
    let hasAIMindmap: Bool
    let recallCount: Int
    let clozeCount: Int
}

/// One question of the bank: five options, one to four correct letters, with the explanation and a verbatim
/// quote from the manual for every option.
struct BankQuestion: Codable, Sendable, Identifiable, Hashable {
    let id: String
    let stem: String
    let options: [String]
    let correct: [String]
    let pid: String
    let chapter: String
    let page: Int
    let heading: String
    let explanation: String
    let evidence: [String]

    /// Structural check; malformed entries are dropped at load time instead of crashing the quiz.
    var isWellFormed: Bool {
        options.count == 5 && evidence.count == 5 && (1...4).contains(correct.count)
            && Set(correct).isSubset(of: Letters.all) && !stem.isEmpty
    }
}

struct ChapterContent: Codable, Sendable {
    let id: String
    let paragraphs: [Paragraph]
    let summary: ChapterSummary?
    let sections: [SectionPoints]
    let mindmap: Mindmap
    let recall: [RecallSection]
    let cloze: [ClozeItem]
}

struct Paragraph: Codable, Sendable, Identifiable, Hashable {
    let pid: String
    let page: Int
    let heading: String
    let text: String
    let questions: Int
    var id: String { pid }
}

struct ChapterSummary: Codable, Sendable, Hashable {
    let text: String
    let keyPoints: [String]
}

struct SectionPoints: Codable, Sendable, Hashable {
    let heading: String
    let points: [String]
}

struct Mindmap: Codable, Sendable, Hashable {
    let center: String
    let generated: Bool
    let branches: [MindmapBranch]
}

struct MindmapBranch: Codable, Sendable, Hashable {
    let title: String
    let nodes: [MindmapNode]
}

struct MindmapNode: Codable, Sendable, Hashable {
    let title: String
    let details: [String]
}

/// A section of the manual a student can reproduce from memory, with the key ideas it is graded against.
struct RecallSection: Codable, Sendable, Identifiable, Hashable {
    let key: String
    let heading: String
    let page: Int
    let pids: [String]
    let ideas: [String]
    let ideasGenerated: Bool
    var id: String { key }
}

struct ClozeItem: Codable, Sendable, Hashable {
    let pid: String
    let page: Int
    let heading: String
    let generated: Bool
    let parts: [ClozePart]

    var blanks: [String] { parts.compactMap { if case .blank(let b) = $0 { b } else { nil } } }
}

enum ClozePart: Codable, Sendable, Hashable {
    case text(String)
    case blank(String)

    private enum CodingKeys: String, CodingKey { case text, blank }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        if let b = try c.decodeIfPresent(String.self, forKey: .blank) {
            self = .blank(b)
        } else {
            self = .text(try c.decode(String.self, forKey: .text))
        }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .text(let t): try c.encode(t, forKey: .text)
        case .blank(let b): try c.encode(b, forKey: .blank)
        }
    }
}

/// Stop words and IDF weights for the on-device recall grader (same values as the web app).
struct Lexicon: Codable, Sendable {
    let stopwords: [String]
    let idf: [String: Double]
}

enum Letters {
    static let ordered = ["A", "B", "C", "D", "E"]
    static let all: Set<String> = Set(ordered)
}

/// Where a learning item comes from. Every question, summary and flashcard made from the manual carries one,
/// so the student can open the exact passage it rests on.
struct Citation: Hashable, Sendable {
    let bookTitle: String
    let chapterTitle: String
    let chapterID: String
    let heading: String?
    /// Page within the chapter's PDF file (the manual is split per chapter).
    let page: Int?
    let pid: String?
    let quote: String?

    var shortText: String {
        var parts = [bookTitle, chapterTitle]
        if let page { parts.append("p. \(page)") }
        return parts.joined(separator: " · ")
    }
}
