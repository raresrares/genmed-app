import Foundation
import Testing
@testable import GenMed

/// Exam scoring, blanks, text normalisation (checked against app/server.py output), scheduling and streaks.
struct ScoringTests {
    @Test func singleAnswerIsAllOrNothing() {
        #expect(Scoring.grade(correct: ["C"], selected: ["C"]) == GradeResult(exact: true, points: 4, maxPoints: 4))
        #expect(Scoring.grade(correct: ["C"], selected: ["B"]) == GradeResult(exact: false, points: 0, maxPoints: 4))
        #expect(Scoring.grade(correct: ["C"], selected: ["B", "C"]).points == 0)
        #expect(Scoring.grade(correct: ["C"], selected: []).points == 0)
    }

    @Test func multipleAnswerScoresEachOption() {
        // Same values as server.grade() for these inputs.
        #expect(Scoring.grade(correct: ["B", "D"], selected: ["B", "D", "E"]) == GradeResult(exact: false, points: 4, maxPoints: 5))
        #expect(Scoring.grade(correct: ["B", "D"], selected: ["B", "D"]) == GradeResult(exact: true, points: 5, maxPoints: 5))
        #expect(Scoring.grade(correct: ["B", "D"], selected: ["A", "C"]).points == 1)
    }

    @Test func multipleAnswerNeedsTwoToFourMarks() {
        #expect(Scoring.grade(correct: ["B", "D"], selected: ["B"]).points == 0)
        #expect(Scoring.grade(correct: ["A", "B", "C", "D"], selected: ["A", "B", "C", "D", "E"]).points == 0)
    }

    @Test func unknownLettersAreIgnored() {
        #expect(Scoring.grade(correct: ["A"], selected: ["A", "Z"]).exact)
    }

    @Test func examTimeScalesWithLength() {
        #expect(Scoring.examTimeLimit(questionCount: 200) == 4 * 3600)
        #expect(Scoring.examTimeLimit(questionCount: 50) == 3600)
    }
}

struct ClozeCheckerTests {
    @Test func ignoresCaseAndDiacritics() {
        #expect(ClozeChecker.isCorrect(answer: "Ciroza Hepatica", expected: "ciroza hepatică"))
        #expect(ClozeChecker.isCorrect(answer: "  tesut ", expected: "ţesut"))
    }

    @Test func allowsOneTypoOnLongTerms() {
        #expect(ClozeChecker.isCorrect(answer: "colecistia", expected: "colecistita"))
        #expect(ClozeChecker.isCorrect(answer: "colecistitta", expected: "colecistita"))
        #expect(!ClozeChecker.isCorrect(answer: "colecistia_x", expected: "colecistita"))
    }

    @Test func shortTermsMustMatchExactly() {
        #expect(!ClozeChecker.isCorrect(answer: "ARM", expected: "ARN"))
        #expect(!ClozeChecker.isCorrect(answer: "", expected: "ARN"))
    }
}

struct TextToolsTests {
    let stop: Set<String> = ["si", "in", "la"]

    @Test func foldMatchesServer() {
        #expect(TextTools.fold("Ţesutul cardiac și Insuficiența") == "tesutul cardiac si insuficienta")
    }

    @Test func wordsAndStemsMatchServer() {
        let t = "Ţesutul cardiac și Insuficiența renală acută (IRA) apar în 2024 la pacienţii vârstnici."
        #expect(TextTools.words(t) == ["tesutul", "cardiac", "si", "insuficienta", "renala", "acuta", "ira", "apar", "in",
                                       "2024", "la", "pacientii", "varstnici"])
        #expect(TextTools.contentStems(t, stopwords: stop) == ["tesutu", "cardia", "insufi", "renala", "acuta", "apar",
                                                               "pacien", "varstn"])
    }

    @Test func sentencesMatchServer() {
        let s = TextTools.sentences("Prima propoziție este aici. A doua urmează; (paranteză) apoi. și final fără majusculă. Gata!")
        #expect(s == ["Prima propoziție este aici.", "A doua urmează;", "(paranteză) apoi. și final fără majusculă.", "Gata!"])
    }

    @Test func searchIsAccentInsensitive() {
        #expect(TextTools.matches("Insuficiență cardiacă", query: "insuficienta"))
        #expect(TextTools.matches("orice", query: "  "))
        #expect(!TextTools.matches("ficat", query: "rinichi"))
    }
}

struct SM2Tests {
    let now = Date(timeIntervalSince1970: 1_800_000_000)

    @Test func againRelearnsInTenMinutesAndLowersEase() {
        let s = SM2.review(CardSchedule(ease: 2.5, intervalDays: 10, reps: 4), grade: .again, now: now)
        #expect(s.reps == 0 && s.lapses == 1 && s.intervalDays == 0)
        #expect(abs(s.ease - 2.3) < 1e-9)
        #expect(s.due == now.addingTimeInterval(600))
    }

    @Test func firstStepsThenGrowth() {
        var s = SM2.review(CardSchedule(), grade: .good, now: now)
        #expect(s.intervalDays == 1 && s.reps == 1)
        s = SM2.review(s, grade: .good, now: now)
        #expect(s.intervalDays == 6)
        s = SM2.review(s, grade: .good, now: now)
        #expect(abs(s.intervalDays - 15) < 1e-9)
        #expect(s.due == now.addingTimeInterval(15 * 86_400))
    }

    @Test func easyFirstReviewSkipsAhead() {
        #expect(SM2.review(CardSchedule(), grade: .easy, now: now).intervalDays == 3)
    }

    @Test func easeNeverDropsBelowMinimum() {
        var s = CardSchedule(ease: 1.35)
        for _ in 0..<5 { s = SM2.review(s, grade: .again, now: now) }
        #expect(s.ease == SM2.minimumEase)
    }
}

struct WrongReviewTests {
    let t0 = Date(timeIntervalSince1970: 1_800_000_000)
    func at(_ days: Double) -> Date { t0.addingTimeInterval(days * 86_400) }

    @Test func wrongAnswerIsDueImmediately() {
        let q = WrongReview.dueQueue(from: [.init(qid: "q1", exact: false, at: t0)], now: t0)
        #expect(q == ["q1"])
    }

    @Test func correctAnswersMoveThroughBoxes() {
        let attempts: [WrongReview.Attempt] = [.init(qid: "q", exact: false, at: at(0)), .init(qid: "q", exact: true, at: at(0.1))]
        #expect(WrongReview.dueQueue(from: attempts, now: at(0.5)).isEmpty)  // next review after 1 day
        #expect(WrongReview.dueQueue(from: attempts, now: at(1.2)) == ["q"])
    }

    @Test func threeCorrectInARowRetireTheQuestion() {
        let attempts: [WrongReview.Attempt] = [.init(qid: "q", exact: false, at: at(0)), .init(qid: "q", exact: true, at: at(1)),
                                               .init(qid: "q", exact: true, at: at(4)), .init(qid: "q", exact: true, at: at(11))]
        #expect(WrongReview.states(from: attempts)["q"]?.mastered == true)
        #expect(WrongReview.dueQueue(from: attempts, now: at(100)).isEmpty)
    }

    @Test func aNewMistakeResetsTheStreak() {
        let attempts: [WrongReview.Attempt] = [.init(qid: "q", exact: false, at: at(0)), .init(qid: "q", exact: true, at: at(1)),
                                               .init(qid: "q", exact: false, at: at(2))]
        let s = WrongReview.states(from: attempts)["q"]
        #expect(s?.correctStreak == 0 && s?.timesWrong == 2)
    }

    @Test func neverWrongIsNeverTracked() {
        #expect(WrongReview.states(from: [.init(qid: "q", exact: true, at: t0)]).isEmpty)
    }

    @Test func mostMissedComeFirst() {
        let attempts: [WrongReview.Attempt] = [.init(qid: "a", exact: false, at: at(0)), .init(qid: "b", exact: false, at: at(0)),
                                               .init(qid: "b", exact: false, at: at(0.5))]
        #expect(WrongReview.dueQueue(from: attempts, now: at(1)) == ["b", "a"])
    }
}

struct StreakTests {
    /// Activity is stored as UTC instants; days are counted in the student's own time zone.
    var bucharest: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "Europe/Bucharest")!
        return c
    }

    func local(_ y: Int, _ m: Int, _ d: Int, _ h: Int) -> Date {
        bucharest.date(from: DateComponents(year: y, month: m, day: d, hour: h))!
    }

    @Test func countsConsecutiveLocalDays() {
        let dates = [local(2026, 12, 18, 9), local(2026, 12, 19, 23), local(2026, 12, 20, 7)]
        #expect(Streak.current(activity: dates, now: local(2026, 12, 20, 20), calendar: bucharest) == 3)
    }

    @Test func yesterdayKeepsTheStreakAlive() {
        let dates = [local(2026, 12, 18, 9), local(2026, 12, 19, 9)]
        #expect(Streak.current(activity: dates, now: local(2026, 12, 20, 8), calendar: bucharest) == 2)
        #expect(Streak.current(activity: dates, now: local(2026, 12, 21, 8), calendar: bucharest) == 0)
    }

    @Test func lateEveningCountsForThatLocalDay() {
        // 23:30 in Bucharest is 21:30 UTC the same day, 00:30 is 22:30 UTC the previous UTC day.
        let dates = [local(2026, 12, 19, 23), local(2026, 12, 20, 0)]
        #expect(Streak.current(activity: dates, now: local(2026, 12, 20, 12), calendar: bucharest) == 2)
    }
}

struct TestBuilderTests {
    func q(_ id: String, correct: [String], chapter: String, page: Int) -> QuestionRecord {
        QuestionRecord(id: id, stem: id, options: ["a", "b", "c", "d", "e"], correct: correct, chapterID: chapter, page: page,
                       heading: nil, pid: nil, explanation: "", evidence: Array(repeating: "", count: 5), source: .bank, author: nil)
    }

    var lookup: [String: QuestionRecord] {
        ["m1": q("m1", correct: ["A", "B"], chapter: "c0", page: 1), "s2": q("s2", correct: ["C"], chapter: "c1", page: 5),
         "s1": q("s1", correct: ["A"], chapter: "c0", page: 9), "m2": q("m2", correct: ["B", "E"], chapter: "c0", page: 2)]
    }

    @Test func examLayoutPutsSingleAnswerFirstInManualOrder() throws {
        var rng = SystemRandomNumberGenerator()
        var config = TestConfig(mode: .exam, count: 10)
        config.shuffleQuestions = false
        let built = try TestBuilder.build(config: config, pool: ["m1", "s2", "s1", "m2", "m1"], lookup: lookup,
                                          chapterOrder: { Int($0.dropFirst()) ?? 0 }, rng: &rng)
        #expect(built.items.map(\.qid) == ["s1", "s2", "m1", "m2"])
        #expect(built.poolSize == 4)
        #expect(built.timeLimit == Scoring.examTimeLimit(questionCount: 4))
    }

    @Test func optionPermutationsAreValid() throws {
        var rng = SystemRandomNumberGenerator()
        let built = try TestBuilder.build(config: TestConfig(mode: .practice, count: 3), pool: Array(lookup.keys),
                                          lookup: lookup, chapterOrder: { _ in 0 }, rng: &rng)
        #expect(built.items.count == 3)
        #expect(built.timeLimit == 0)
        for item in built.items { #expect(item.perm.sorted() == [0, 1, 2, 3, 4]) }
    }

    @Test func unknownIdsAndEmptyPoolsFail() {
        var rng = SystemRandomNumberGenerator()
        #expect(throws: TestBuildError.emptyPool) {
            try TestBuilder.build(config: TestConfig(mode: .practice), pool: ["deleted"], lookup: lookup,
                                  chapterOrder: { _ in 0 }, rng: &rng)
        }
    }

    @Test func permutationMapsBothWays() {
        let p = OptionPermutation(perm: [3, 0, 4, 1, 2])  // screen A shows original D, screen B shows original A, …
        #expect(p.toOriginal(["A", "B"]) == ["A", "D"])
        #expect(p.toScreen(["A", "D"]) == ["A", "B"])
        #expect(p.toScreen(p.toOriginal(["C", "E"])) == ["C", "E"])
    }
}

struct ValidationTests {
    @Test func questionValidation() {
        let five = ["a", "b", "c", "d", "e"]
        #expect(QuestionValidation.validate(stem: "Q?", options: five, correct: ["A"]) == nil)
        #expect(QuestionValidation.validate(stem: " ", options: five, correct: ["A"]) != nil)
        #expect(QuestionValidation.validate(stem: "Q?", options: ["a", "b", "c", "d", ""], correct: ["A"]) != nil)
        // Options that differ only by case or diacritics count as duplicates (same rule as the server).
        #expect(QuestionValidation.validate(stem: "Q?", options: ["a", "b", "c", "d", "Ă"], correct: ["A"]) != nil)
        #expect(QuestionValidation.validate(stem: "Q?", options: ["a", "b", "c", "d", "A"], correct: ["A"]) != nil)
        #expect(QuestionValidation.validate(stem: "Q?", options: five, correct: []) != nil)
        #expect(QuestionValidation.validate(stem: "Q?", options: five, correct: ["A", "B", "C", "D", "E"]) != nil)
    }

    @Test func serverAddresses() {
        #expect(ServerAddress.validate("https://grile.exemplu.ro/")?.absoluteString == "https://grile.exemplu.ro")
        #expect(ServerAddress.validate("http://localhost:8790") != nil)
        #expect(ServerAddress.validate("http://grile.exemplu.ro") == nil)  // plain HTTP only for local servers
        #expect(ServerAddress.validate("ftp://x.ro") == nil)
        #expect(ServerAddress.validate("nu este adresă") == nil)
        #expect(ServerAddress.validate("https://x.ro/?q=1") == nil)
    }

    @Test func featureFlagsParseBuildSettings() {
        let flags = FeatureFlags(info: ["AMFeatureCommunity": "NO", "AMFeatureOnDeviceAI": "YES"])
        #expect(!flags.community && flags.onDeviceAI)
        #expect(FeatureFlags(info: [:]).community)
        #expect(AppConfig(info: ["AMCommunityBaseURL": ""]).defaultServerURL == nil)
    }
}

struct FormattingTests {
    @Test func romanianPlurals() {
        #expect(DateFormatting.count(1, "grilă", "grile") == "1 grilă")
        #expect(DateFormatting.count(0, "grilă", "grile") == "0 grile")
        #expect(DateFormatting.count(7, "grilă", "grile") == "7 grile")
        #expect(DateFormatting.count(20, "grilă", "grile") == "20 de grile")
        #expect(DateFormatting.count(101, "grilă", "grile") == "101 grile")
        #expect(DateFormatting.count(3807, "grilă", "grile") == "3.807 grile")  // last two digits 01–19: no "de"
        #expect(DateFormatting.count(3820, "grilă", "grile") == "3.820 de grile")
        #expect(DateFormatting.count(100, "grilă", "grile") == "100 de grile")
    }

    @Test func percentagesKeepSmallProgressVisible() {
        #expect(DateFormatting.percent(0, of: 3807) == "0%")
        #expect(DateFormatting.percent(1, of: 3807) == "<0,1%")
        #expect(DateFormatting.percent(10, of: 3807) == "0,3%")
        #expect(DateFormatting.percent(1904, of: 3807) == "50%")
        #expect(DateFormatting.percent(5, of: 0) == "0%")
    }
}


struct OfficialExamFormatTests {
    @Test func officialExamEnforces50CSAnd150CM() throws {
        var lookup: [String: QuestionRecord] = [:]
        var pool: [String] = []
        for i in 0..<80 {
            let id = "cs\(i)"
            pool.append(id)
            lookup[id] = QuestionRecord(id: id, stem: "S", options: ["a", "b", "c", "d", "e"], correct: ["A"],
                                        chapterID: "c0", page: i + 1, heading: "H", pid: nil, explanation: "",
                                        evidence: Array(repeating: "", count: 5), source: .bank, author: nil)
        }
        for i in 0..<200 {
            let id = "cm\(i)"
            pool.append(id)
            lookup[id] = QuestionRecord(id: id, stem: "M", options: ["a", "b", "c", "d", "e"], correct: ["A", "B"],
                                        chapterID: "c0", page: i + 1, heading: "H", pid: nil, explanation: "",
                                        evidence: Array(repeating: "", count: 5), source: .bank, author: nil)
        }
        var rng = SystemRandomNumberGenerator()
        let built = try TestBuilder.build(config: TestConfig(mode: .exam, count: 200, shuffleQuestions: false),
                                          pool: pool, lookup: lookup, chapterOrder: { _ in 0 }, rng: &rng)
        let cs = built.items.filter { lookup[$0.qid]!.isSingleAnswer }.count
        let cm = built.items.filter { !lookup[$0.qid]!.isSingleAnswer }.count
        #expect(cs == 50)
        #expect(cm == 150)
        #expect(cs * 4 + cm * 5 == 950)
    }
}
