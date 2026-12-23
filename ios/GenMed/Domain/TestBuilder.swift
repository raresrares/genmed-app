import Foundation

/// Options chosen on a test setup screen.
struct TestConfig: Sendable, Equatable {
    var mode: TestMode
    var chapterIDs: Set<String> = []
    var count: Int = 200
    var includeBank = true
    var includeMine = false
    var includeCommunity = false
    var unseenOnly = false
    var shuffleQuestions = true
    var shuffleOptions = true
    var live = false
    /// Seconds; nil = default for the mode (exam: 4 h per 200 questions, others untimed).
    var timeLimit: Int?
    var pageFrom = 1
    var pageTo = 999
}

enum TestBuildError: LocalizedError, Equatable {
    case emptyPool
    case invalidPageRange

    var errorDescription: String? {
        switch self {
        case .emptyPool: "Nu există grile pentru selecția aleasă."
        case .invalidPageRange: "Intervalul de pagini nu este valid."
        }
    }
}

/// Picks and orders the questions of a test. Pure logic: the caller supplies the candidate pool and lookups.
struct TestBuilder {
    struct Built: Equatable {
        let items: [TestItem]
        let timeLimit: Int
        let poolSize: Int
    }

    /// - Parameters:
    ///   - pool: candidate question ids (deduplicated here, order irrelevant).
    ///   - lookup: question data for ordering.
    ///   - chapterOrder: position of a chapter in the manual, for exam ordering.
    static func build<G: RandomNumberGenerator>(config: TestConfig, pool: [String], lookup: [String: QuestionRecord],
                                                chapterOrder: (String) -> Int, rng: inout G) throws -> Built {
        var seen = Set<String>()
        let unique = pool.filter { lookup[$0] != nil && seen.insert($0).inserted }
        guard !unique.isEmpty else { throw TestBuildError.emptyPool }
        let n = max(1, min(config.count, unique.count))
        var chosen: [String]
        if config.mode == .exam, n < unique.count {
            // Official Romanian Rezidentiat format: 25% CS (50) + 75% CM (150) = 200 questions = 950 max points.
            let csPool = unique.filter { lookup[$0]!.isSingleAnswer }.shuffled(using: &rng)
            let cmPool = unique.filter { !lookup[$0]!.isSingleAnswer }.shuffled(using: &rng)
            let csTarget = Int((Double(n) * 0.25).rounded())
            let cmTarget = n - csTarget
            let takeCS = Array(csPool.prefix(csTarget))
            let takeCM = Array(cmPool.prefix(cmTarget))
            chosen = takeCS + takeCM
            if chosen.count < n {
                let rest = Array(csPool.dropFirst(takeCS.count)) + Array(cmPool.dropFirst(takeCM.count))
                chosen.append(contentsOf: rest.prefix(n - chosen.count))
            }
            if config.shuffleQuestions { chosen.shuffle(using: &rng) }
        } else {
            chosen = Array(unique.shuffled(using: &rng).prefix(n))
        }
        if !config.shuffleQuestions {
            // Exam layout: single-answer questions first, then multiple-answer, each in manual order.
            chosen.sort { a, b in
                let qa = lookup[a]!, qb = lookup[b]!
                let ka = (qa.isSingleAnswer ? 0 : 1, chapterOrder(qa.chapterID ?? ""), qa.page ?? 0, a)
                let kb = (qb.isSingleAnswer ? 0 : 1, chapterOrder(qb.chapterID ?? ""), qb.page ?? 0, b)
                return ka < kb
            }
        }
        let items = chosen.map { id -> TestItem in
            var perm = Array(0..<5)
            if config.shuffleOptions { perm.shuffle(using: &rng) }
            return TestItem(qid: id, perm: perm)
        }
        let limit = config.timeLimit ?? (config.mode == .exam ? Scoring.examTimeLimit(questionCount: n) : 0)
        return Built(items: items, timeLimit: limit, poolSize: unique.count)
    }
}

/// Maps between screen letters and the question's original letters for a shuffled item.
struct OptionPermutation {
    let perm: [Int]

    /// Original option index shown at screen position `i`.
    func original(atScreen i: Int) -> Int { perm[i] }

    func toOriginal(_ screenLetters: [String]) -> [String] {
        screenLetters.compactMap { Letters.ordered.firstIndex(of: $0) }.map { Letters.ordered[perm[$0]] }.sorted()
    }

    func toScreen(_ originalLetters: [String]) -> [String] {
        originalLetters.compactMap { Letters.ordered.firstIndex(of: $0) }
            .compactMap { o in perm.firstIndex(of: o) }.map { Letters.ordered[$0] }.sorted()
    }
}
