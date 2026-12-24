import Foundation

/// Pure, testable analytics and filtering helpers shared across iOS screens (mirrors Web `domain.js` & view filters).
enum SpecialtyPredictor {
    struct Prediction: Equatable, Sendable {
        let projected: Int
        let scaleMax: Int
        let passMin: Int
        let passed: Bool
        let centers: [String]
        let admitted: [ROCutoffs.Specialty]
        let close: [ROCutoffs.Specialty]
    }

    static func predict(score: Double, maxScore: Double, cutoffs: ROCutoffs, center: String, closeMargin: Int = 35) -> Prediction {
        let centers = Array(cutoffs.specialties.first?.centers.keys.sorted() ?? ["București"])
        let safeMax = max(maxScore, 0)
        let ratio = safeMax > 0 ? max(0, min(1, score / safeMax)) : 0
        let projected = Int((ratio * Double(cutoffs.scaleMax)).rounded())
        let passMin = Int((Double(cutoffs.scaleMax) * cutoffs.passThresholdFraction).rounded())
        let admitted = cutoffs.specialties.filter { ($0.centers[center] ?? Int.max) <= projected }
        let close = cutoffs.specialties.filter {
            guard let threshold = $0.centers[center] else { return false }
            return threshold > projected && (threshold - projected) <= closeMargin
        }
        return Prediction(projected: projected, scaleMax: cutoffs.scaleMax, passMin: passMin,
                          passed: projected >= passMin, centers: centers, admitted: admitted, close: close)
    }
}

enum MistakeDNA {
    struct AnswerSample: Sendable {
        let qid: String
        let selected: [String]
        let exact: Bool
    }

    struct ChapterWeakness: Equatable, Sendable {
        let chapterID: String
        let misses: Int
    }

    struct Summary: Equatable, Sendable {
        let totalWrong: Int
        let cmOverSelect: Int
        let cmUnderSelect: Int
        let negationTraps: Int
        let numericTraps: Int
        let topWeakChapters: [ChapterWeakness]
    }

    static func analyze(answers: [AnswerSample], records: [String: QuestionRecord], topLimit: Int = 5) -> Summary {
        var totalWrong = 0
        var cmOver = 0
        var cmUnder = 0
        var negTraps = 0
        var numTraps = 0
        var chapterMisses: [String: Int] = [:]

        for a in answers where !a.exact {
            guard let rec = records[a.qid] else { continue }
            totalWrong += 1
            if let ch = rec.chapterID, !ch.isEmpty {
                chapterMisses[ch, default: 0] += 1
            }
            if !rec.isSingleAnswer {
                let corr = Set(rec.correct)
                let sel = Set(a.selected)
                if !sel.subtracting(corr).isEmpty { cmOver += 1 }
                if !corr.subtracting(sel).isEmpty { cmUnder += 1 }
            }
            if rec.pattern == "negation" || hasNegation(rec.stem) { negTraps += 1 }
            if rec.pattern == "numeric" || hasNumeric(rec.stem) { numTraps += 1 }
        }

        let topWeak = chapterMisses
            .map { ChapterWeakness(chapterID: $0.key, misses: $0.value) }
            .sorted { $0.misses != $1.misses ? $0.misses > $1.misses : $0.chapterID < $1.chapterID }
            .prefix(topLimit)

        return Summary(totalWrong: totalWrong, cmOverSelect: cmOver, cmUnderSelect: cmUnder,
                       negationTraps: negTraps, numericTraps: numTraps, topWeakChapters: Array(topWeak))
    }

    static func hasNegation(_ text: String) -> Bool {
        let f = TextTools.fold(text)
        let needles = ["cu exceptia", "exceptand", "nu este", "nu sunt", "falsa", "false", "incorect", "eronat"]
        return needles.contains { f.contains($0) }
    }

    static func hasNumeric(_ text: String) -> Bool {
        let f = TextTools.fold(text)
        let pattern = #"(\d+\s*(%|mg|g/dl|mmhg|mmol|ui|ml|cm|mm|ani|zile|ore|luni|bpm)|[<>≤≥]\s*\d+)"#
        return f.range(of: pattern, options: .regularExpression) != nil
    }
}

enum ChapterBreakdown {
    struct Row: Equatable, Identifiable, Sendable {
        let id: String
        let title: String
        var total: Int = 0
        var exact: Int = 0
        var points: Double = 0
        var max: Double = 0

        var fraction: Double { max > 0 ? points / max : 0 }
    }

    static func compute(
        items: [TestItem],
        answersByQID: [String: (points: Double, exact: Bool)],
        records: [String: QuestionRecord],
        chapterTitle: (String) -> String,
        chapterOrder: (String) -> Int
    ) -> [Row] {
        var rows: [String: Row] = [:]
        for item in items {
            let rec = records[item.qid]
            let ch = rec?.chapterID ?? ""
            var row = rows[ch] ?? Row(id: ch, title: chapterTitle(ch))
            row.total += 1
            row.max += Scoring.maxPoints(correctCount: rec?.correct.count ?? 2)
            if let a = answersByQID[item.qid] {
                row.points += a.points
                if a.exact { row.exact += 1 }
            }
            rows[ch] = row
        }
        return rows.values.sorted {
            let oa = chapterOrder($0.id), ob = chapterOrder($1.id)
            return oa != ob ? oa < ob : $0.id < $1.id
        }
    }
}

enum AssistantSearch {
    static func search(questions: [BankQuestion], query: String, chapterID: String = "", limit: Int = 25) -> [BankQuestion] {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty, limit > 0 else { return [] }
        var out: [BankQuestion] = []
        for item in questions {
            if !chapterID.isEmpty, item.chapter != chapterID { continue }
            let hay = item.stem + " " + item.options.joined(separator: " ")
            if TextTools.matches(hay, query: q) {
                out.append(item)
                if out.count >= limit { break }
            }
        }
        return out
    }
}

enum CutoffDrillFilter {
    static func filter(drills: [CutoffDrill], chapterID: String) -> [CutoffDrill] {
        chapterID.isEmpty ? drills : drills.filter { $0.chapter == chapterID }
    }
}

enum CompanionFilter {
    static func questions(_ questions: [BankQuestion], from lo: Int, to hi: Int) -> [BankQuestion] {
        let low = min(lo, hi), high = max(lo, hi)
        return questions.filter { $0.page >= low && $0.page <= high }
    }

    static func concepts(_ concepts: [ConceptCard], from lo: Int, to hi: Int) -> [ConceptCard] {
        let low = min(lo, hi), high = max(lo, hi)
        return concepts.filter { c in c.printedPages.contains(where: { $0 >= low && $0 <= high }) }
    }
}

enum ExamCountdown {
    static let defaultExamDate = "2027-11-14"

    static func daysLeft(examDate: String = defaultExamDate, now: Date = .now) -> Int {
        let fmt = DateFormatter()
        fmt.calendar = Calendar(identifier: .gregorian)
        fmt.locale = Locale(identifier: "en_US_POSIX")
        fmt.timeZone = TimeZone(secondsFromGMT: 0)
        fmt.dateFormat = "yyyy-MM-dd"
        guard let target = fmt.date(from: examDate)?.addingTimeInterval(9 * 3600) else { return 0 }
        let seconds = target.timeIntervalSince(now)
        return max(0, Int(ceil(seconds / 86_400)))
    }
}

enum DailyGoal {
    static let defaultTarget = 50
    static let storageKey = "study.dailyGoal"

    struct Progress: Equatable, Sendable {
        let answered: Int
        let target: Int
        let fraction: Double
        let reached: Bool
    }

    static func progress(answeredToday: Int, target: Int = defaultTarget) -> Progress {
        let safeTarget = max(5, min(500, target))
        let safeAnswered = max(0, answeredToday)
        return Progress(
            answered: safeAnswered,
            target: safeTarget,
            fraction: min(1.0, Double(safeAnswered) / Double(safeTarget)),
            reached: safeAnswered >= safeTarget
        )
    }
}
