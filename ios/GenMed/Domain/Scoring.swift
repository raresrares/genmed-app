import Foundation

/// Residency-exam scoring.
/// - Single answer (CS, one correct letter): 4 points if exactly right, else 0.
/// - Multiple answer (CM, 2–4 correct letters): 1 point for every one of the five options judged right
///   (marked when correct, left blank when wrong); 0 if fewer than 2 or more than 4 options are marked.
struct GradeResult: Equatable, Sendable {
    let exact: Bool
    let points: Double
    let maxPoints: Double
}

enum Scoring {
    static func maxPoints(correctCount: Int) -> Double { correctCount == 1 ? 4 : 5 }

    static func grade(correct: [String], selected: [String]) -> GradeResult {
        let c = Set(correct), s = Set(selected).intersection(Letters.all)
        let exact = c == s
        if c.count == 1 {
            return GradeResult(exact: exact, points: exact ? 4 : 0, maxPoints: 4)
        }
        guard (2...4).contains(s.count) else { return GradeResult(exact: exact, points: 0, maxPoints: 5) }
        let judged = Letters.ordered.filter { s.contains($0) == c.contains($0) }.count
        return GradeResult(exact: exact, points: Double(judged), maxPoints: 5)
    }

    /// The real exam gives 4 hours for 200 questions; shorter simulations scale the time.
    static func examTimeLimit(questionCount n: Int) -> Int {
        Int((4.0 * 3600 * Double(n) / 200).rounded())
    }
}

/// Grades fill-in-the-blank answers: case and diacritics ignored; one typo allowed for terms of 6+ letters.
enum ClozeChecker {
    static func isCorrect(answer: String, expected: String) -> Bool {
        let a = TextTools.fold(answer).trimmingCharacters(in: .whitespacesAndNewlines)
        let b = TextTools.fold(expected).trimmingCharacters(in: .whitespacesAndNewlines)
        if a == b { return true }
        guard b.count >= 6, abs(a.count - b.count) <= 1 else { return false }
        return editDistanceAtMostOne(Array(a), Array(b))
    }

    private static func editDistanceAtMostOne(_ a: [Character], _ b: [Character]) -> Bool {
        var i = 0, j = 0, edits = 0
        while i < a.count && j < b.count {
            if a[i] == b[j] { i += 1; j += 1; continue }
            edits += 1
            if edits > 1 { return false }
            if a.count > b.count { i += 1 } else if b.count > a.count { j += 1 } else { i += 1; j += 1 }
        }
        return edits + (a.count - i) + (b.count - j) <= 1
    }
}
