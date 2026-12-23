import Foundation

/// Read-only learning content shipped in the app bundle (Format v2, legal-scrubbed — ZERO raw textbook prose).
/// Built by `sprints/factory/build_content_v2.py` and verified by `check_legal_scrub.py`.

struct ContentIndex: Codable, Sendable {
    let format: Int
    let version: String
    let builtAt: String
    let erataVersion: String?
    let studyModel: String?
    let questionModel: String?
    let totalQuestions: Int?
    let totalCS: Int?
    let totalCM: Int?
    let books: [Book]
    let chapters: [ChapterInfo]
}

struct Book: Codable, Sendable, Identifiable, Hashable {
    let id: String
    let title: String
    let short: String
    let field: String
    let examWeight: Double?
}

struct ChapterInfo: Codable, Sendable, Identifiable, Hashable {
    let id: String
    let book: String
    let title: String
    let pageFrom: Int
    let pageTo: Int
    let printedRanges: [[Int]]?
    let examWeight: Double?
    let questionCount: Int
    let csCount: Int?
    let cmCount: Int?
    let multihopCount: Int?
    let conceptCount: Int?
    let cutoffDrillCount: Int?
    let estRealExamHits: Int?
    let yieldTier: String?
    let hasSummary: Bool
    let hasAIMindmap: Bool
    let recallCount: Int
    let clozeCount: Int
}

/// One question of the bank: five options, 1–4 correct letters, 10-second objective, per-option rationales, and official printed page.
struct BankQuestion: Codable, Sendable, Identifiable, Hashable {
    let id: String
    let kind: String?
    let pattern: String?
    let stem: String
    let options: [String]
    let correct: [String]
    let pid: String?
    let chapter: String
    let page: Int
    let printedPages: [Int]?
    let heading: String
    let hint: String?
    let explanation: String
    let optionRationales: [String]?
    let evidence: [String]?
    let conceptIds: [String]?
    let verifiedBy: String?

    var rationales: [String] { optionRationales ?? evidence ?? Array(repeating: "", count: 5) }

    /// Structural check; malformed entries are dropped at load time instead of crashing the quiz.
    var isWellFormed: Bool {
        options.count == 5 && rationales.count == 5 && (1...4).contains(correct.count)
            && Set(correct).isSubset(of: Letters.all) && !stem.isEmpty
    }
}

struct ChapterContent: Codable, Sendable {
    let id: String
    let printedRanges: [[Int]]?
    let summary: ChapterSummary?
    let sections: [SectionPoints]
    let concepts: [ConceptCard]?
    let pageGuides: [PageGuide]?
    let mindmap: Mindmap
    let recall: [RecallSection]
    let cloze: [ClozeItem]
}

struct ConceptCard: Codable, Sendable, Identifiable, Hashable {
    let id: String
    let title: String
    let printedPages: [Int]
    let bullets: [String]
    let cutoffs: [String]?
    let traps: [String]?
}

struct PageGuide: Codable, Sendable, Hashable {
    let pageFrom: Int
    let pageTo: Int
    let questionCount: Int
    let concepts: [String]?
    let highlightTips: [String]?
    let recallKeys: [String]?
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

/// A section a student can reproduce from memory, graded against its synthesized key ideas.
struct RecallSection: Codable, Sendable, Identifiable, Hashable {
    let key: String
    let heading: String
    let page: Int
    let printedPages: [Int]?
    let pids: [String]?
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

struct CutoffDrill: Codable, Sendable, Identifiable, Hashable {
    let id: String
    let chapter: String
    let book: String
    let printedPage: Int
    let category: String
    let heading: String
    let prompt: String
    let answer: String
    let source: String
}

struct ROCutoffs: Codable, Sendable, Hashable {
    struct Specialty: Codable, Sendable, Hashable {
        let name: String
        let centers: [String: Int]
    }
    let scaleMax: Int
    let passThresholdFraction: Double
    let note: String?
    let specialties: [Specialty]
}

struct CutoffsBundle: Codable, Sendable {
    let drills: [CutoffDrill]
    let roCutoffs: ROCutoffs?
}

/// Stop words and IDF weights for the offline keyword recall checker.
struct Lexicon: Codable, Sendable {
    let stopwords: [String]
    let idf: [String: Double]
}

enum Letters {
    static let ordered = ["A", "B", "C", "D", "E"]
    static let all: Set<String> = Set(ordered)
}

/// Bibliographic pointer (book, chapter, official printed page) — never distributes raw book prose.
struct Citation: Hashable, Sendable {
    let bookTitle: String
    let chapterTitle: String
    let chapterID: String
    let heading: String?
    let page: Int?
    let pid: String?
    let quote: String?

    var shortText: String {
        var parts = [bookTitle, chapterTitle]
        if let page { parts.append("p. \(page)") }
        return parts.joined(separator: " · ")
    }
}
