import Foundation

enum IdeaStatus: String, Codable, Sendable {
    case covered, partial, missing

    var label: String {
        switch self {
        case .covered: "Acoperită"
        case .partial: "Parțial"
        case .missing: "Lipsește"
        }
    }

    var weight: Double {
        switch self {
        case .covered: 1
        case .partial: 0.5
        case .missing: 0
        }
    }
}

struct IdeaVerdict: Codable, Sendable, Hashable {
    let idea: String
    let status: IdeaStatus
}

/// Result of grading one active-recall answer, whichever grader produced it. Stored with the attempt.
struct RecallResult: Codable, Sendable {
    var score: Int
    var ideas: [IdeaVerdict]
    var missingTerms: [String]
    var foundTerms: [String]
    /// Statements in the answer that contradict the manual. Only model-based graders can find these.
    var errors: [String]
    var feedback: String
    var grader: String
    var warning: String?
}

/// On-device key-idea matcher (port of `grade_recall_builtin` in app/server.py).
/// Each key idea is reduced to IDF-weighted stems; an idea is covered when ≥ 50 % of its weight appears in the
/// answer, partial at ≥ 25 %. It measures coverage only: it cannot tell whether a statement is wrong.
struct KeywordRecallGrader: Sendable {
    let lexicon: Lexicon
    private let stopwords: Set<String>

    init(lexicon: Lexicon) {
        self.lexicon = lexicon
        self.stopwords = Set(lexicon.stopwords)
    }

    static let graderID = "builtin"

    private func idf(_ stem: String) -> Double { lexicon.idf[stem] ?? 3 }

    func grade(ideas: [String], originalText: String, answer: String) -> RecallResult {
        let answerStems = Set(TextTools.contentStems(answer, stopwords: stopwords))
        var verdicts: [IdeaVerdict] = []
        for idea in ideas {
            var seen = Set<String>()
            let stems = TextTools.contentStems(idea, stopwords: stopwords).filter { seen.insert($0).inserted }
            guard !stems.isEmpty else { continue }
            let total = stems.reduce(0) { $0 + idf($1) }
            let hit = stems.filter(answerStems.contains).reduce(0) { $0 + idf($1) }
            let fraction = total > 0 ? hit / total : 0
            verdicts.append(IdeaVerdict(idea: idea, status: fraction >= 0.5 ? .covered : fraction >= 0.25 ? .partial : .missing))
        }
        let score = Int((100 * verdicts.reduce(0) { $0 + $1.status.weight } / Double(max(verdicts.count, 1))).rounded())

        // Key terms of the original: high IDF, boosted by frequency in the section.
        let originalStems = TextTools.contentStems(originalText, stopwords: stopwords)
        var counts: [String: Int] = [:]
        for s in originalStems { counts[s, default: 0] += 1 }
        let ranked = counts.keys.sorted {
            let a = (lexicon.idf[$0] ?? 0) * (1 + log(Double(counts[$0]!)))
            let b = (lexicon.idf[$1] ?? 0) * (1 + log(Double(counts[$1]!)))
            return a == b ? $0 < $1 : a > b
        }.prefix(25)
        let surface = surfaceForms(originalText)
        let missing = ranked.filter { !answerStems.contains($0) }.prefix(12).map { surface[$0] ?? $0 }
        let found = ranked.filter { answerStems.contains($0) }.prefix(12).map { surface[$0] ?? $0 }

        return RecallResult(score: score, ideas: verdicts, missingTerms: Array(missing), foundTerms: Array(found), errors: [],
                            feedback: "Evaluare automată pe dispozitiv: fiecare idee esențială este căutată în răspunsul tău după "
                                + "termenii ei cheie (fără diacritice, după rădăcina cuvântului). Nu verifică dacă afirmațiile "
                                + "tale sunt corecte.",
                            grader: Self.graderID, warning: nil)
    }

    /// First spelling of each stem in the original, so missing terms show as real words.
    private func surfaceForms(_ text: String) -> [String: String] {
        var out: [String: String] = [:]
        let tokens = text.split { !($0.isLetter || $0 == "-") }
        for t in tokens where t.count >= 4 {
            let stem = String(TextTools.fold(String(t)).prefix(6))
            if out[stem] == nil { out[stem] = String(t) }
        }
        return out
    }
}
