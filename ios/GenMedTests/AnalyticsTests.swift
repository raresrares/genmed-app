import Foundation
import Testing
@testable import GenMed

struct SpecialtyPredictorTests {
    let cutoffs = ROCutoffs(
        scaleMax: 950,
        passThresholdFraction: 0.6,
        note: nil,
        specialties: [
            .init(name: "Cardiologie", centers: ["București": 832, "Cluj-Napoca": 815]),
            .init(name: "Dermatologie", centers: ["București": 850, "Cluj-Napoca": 840]),
            .init(name: "Medicină internă", centers: ["București": 720, "Cluj-Napoca": 710]),
            .init(name: "Medicină de familie", centers: ["București": 590, "Cluj-Napoca": 580]),
        ]
    )

    @Test func projectsScoreAndClassifiesAdmittedAndClose() {
        // 800 / 950 -> admitted to Medicină internă (720) and Medicină de familie (590);
        // close to Cardiologie (832, diff 32 <= 35), NOT Dermatologie (850, diff 50 > 35).
        let pred = SpecialtyPredictor.predict(score: 800, maxScore: 950, cutoffs: cutoffs, center: "București")
        #expect(pred.projected == 800)
        #expect(pred.passMin == 570)
        #expect(pred.passed)
        #expect(pred.admitted.map(\.name) == ["Medicină internă", "Medicină de familie"])
        #expect(pred.close.map(\.name) == ["Cardiologie"])
        #expect(pred.centers == ["București", "Cluj-Napoca"])
    }

    @Test func switchesUniversityCenterThresholds() {
        let pred = SpecialtyPredictor.predict(score: 820, maxScore: 950, cutoffs: cutoffs, center: "Cluj-Napoca")
        #expect(pred.admitted.map(\.name).contains("Cardiologie"))
        #expect(pred.close.map(\.name) == ["Dermatologie"])
    }

    @Test func handlesBelowPassAndZeroMaxScoreSafely() {
        let low = SpecialtyPredictor.predict(score: 50, maxScore: 100, cutoffs: cutoffs, center: "București")
        #expect(low.projected == 475)
        #expect(!low.passed)
        #expect(low.admitted.isEmpty)

        let zero = SpecialtyPredictor.predict(score: 10, maxScore: 0, cutoffs: cutoffs, center: "București")
        #expect(zero.projected == 0 && !zero.passed)
    }
}

struct MistakeDNATests {
    func rec(_ id: String, correct: [String], chapter: String, stem: String = "Enunț", pattern: String = "recall") -> QuestionRecord {
        QuestionRecord(id: id, stem: stem, options: ["a", "b", "c", "d", "e"], correct: correct, chapterID: chapter,
                       page: 10, heading: "H", pid: nil, explanation: "", evidence: Array(repeating: "", count: 5),
                       source: .bank, author: nil, kind: "single", pattern: pattern, hint: "", conceptID: nil)
    }

    @Test func classifiesCMOverUnderNegationNumericAndWeakChapters() {
        let records: [String: QuestionRecord] = [
            "q1": rec("q1", correct: ["A", "B"], chapter: "c7", stem: "Toate sunt adevărate CU EXCEPȚIA:"),
            "q2": rec("q2", correct: ["A", "B", "C"], chapter: "c7", stem: "Pragul HbA1c este >= 6.5% la pacienți:"),
            "q3": rec("q3", correct: ["A", "C"], chapter: "c3", stem: "Normal", pattern: "numeric"),
            "q4": rec("q4", correct: ["B"], chapter: "c3", stem: "Care NU este indicată?"),
            "q5": rec("q5", correct: ["A"], chapter: "c1", stem: "Corectă"),
        ]
        let answers: [MistakeDNA.AnswerSample] = [
            .init(qid: "q1", selected: ["A", "B", "D"], exact: false),  // over-select + negation
            .init(qid: "q2", selected: ["A", "B"], exact: false),       // under-select + numeric
            .init(qid: "q3", selected: ["A", "D"], exact: false),       // both over + under + numeric
            .init(qid: "q4", selected: ["A"], exact: false),            // CS wrong (not counted in CM) + negation
            .init(qid: "q5", selected: ["A"], exact: true),             // exact -> ignored
        ]

        let dna = MistakeDNA.analyze(answers: answers, records: records)
        #expect(dna.totalWrong == 4)
        #expect(dna.cmOverSelect == 2)
        #expect(dna.cmUnderSelect == 2)
        #expect(dna.negationTraps == 2)
        #expect(dna.numericTraps == 2)
        #expect(dna.topWeakChapters == [.init(chapterID: "c3", misses: 2), .init(chapterID: "c7", misses: 2)])
    }
}

struct ChapterBreakdownAndFilterTests {
    func bankQ(_ id: String, chapter: String, page: Int, stem: String, options: [String] = ["a", "b", "c", "d", "e"]) -> BankQuestion {
        BankQuestion(id: id, kind: "single", pattern: "recall", stem: stem, options: options, correct: ["A"],
                     pid: nil, chapter: chapter, page: page, printedPages: [page], heading: "H", hint: nil,
                     explanation: "E", optionRationales: ["1", "2", "3", "4", "5"], evidence: nil,
                     conceptIds: nil, verifiedBy: "ai_dual")
    }

    @Test func chapterBreakdownAggregatesAndSortsInManualOrder() {
        let items = [TestItem(qid: "q1", perm: [0, 1, 2, 3, 4]), TestItem(qid: "q2", perm: [0, 1, 2, 3, 4]),
                     TestItem(qid: "q3", perm: [0, 1, 2, 3, 4])]
        let records: [String: QuestionRecord] = [
            "q1": bankQ("q1", chapter: "c2", page: 10, stem: "S1").record,
            "q2": QuestionRecord(id: "q2", stem: "S2", options: ["a", "b", "c", "d", "e"], correct: ["A", "B"],
                                 chapterID: "c0", page: 5, heading: nil, pid: nil, explanation: "",
                                 evidence: Array(repeating: "", count: 5), source: .bank, author: nil),
            "q3": bankQ("q3", chapter: "c0", page: 6, stem: "S3").record,
        ]
        let rows = ChapterBreakdown.compute(
            items: items,
            answersByQID: ["q1": (4, true), "q2": (3, false)],
            records: records,
            chapterTitle: { "Title \($0)" },
            chapterOrder: { $0 == "c0" ? 0 : 2 }
        )
        #expect(rows.map(\.id) == ["c0", "c2"])
        #expect(rows[0].total == 2 && rows[0].exact == 0 && rows[0].points == 3 && rows[0].max == 9)
        #expect(rows[1].total == 1 && rows[1].exact == 1 && rows[1].points == 4 && rows[1].max == 4)
        #expect(rows[1].fraction == 1.0)
    }

    @Test func assistantSearchMatchesAccentInsensitivelyAndRespectsChapterAndLimit() {
        let qs = [
            bankQ("q1", chapter: "c7", page: 1082, stem: "Insuficiența cardiacă acută"),
            bankQ("q2", chapter: "c7", page: 1085, stem: "Fibrilația atrială", options: ["Amiodaronă", "b", "c", "d", "e"]),
            bankQ("q3", chapter: "c1", page: 40, stem: "Insuficiența respiratorie"),
        ]
        #expect(AssistantSearch.search(questions: qs, query: "insuficienta").map(\.id) == ["q1", "q3"])
        #expect(AssistantSearch.search(questions: qs, query: "insuficienta", chapterID: "c7").map(\.id) == ["q1"])
        #expect(AssistantSearch.search(questions: qs, query: "amiodarona").map(\.id) == ["q2"])
        #expect(AssistantSearch.search(questions: qs, query: "insuficienta", limit: 1).count == 1)
        #expect(AssistantSearch.search(questions: qs, query: "   ").isEmpty)
    }

    @Test func cutoffAndCompanionFiltersHandleRangesAndChapters() {
        let drills = [
            CutoffDrill(id: "d1", chapter: "c7", book: "Kumar", printedPage: 1082, category: "cutoff", heading: "IC", prompt: "FEVS?", answer: "<40%", source: "Kumar · p. 1082"),
            CutoffDrill(id: "d2", chapter: "c3", book: "Kumar", printedPage: 410, category: "score", heading: "DZ", prompt: "HbA1c?", answer: ">=6.5%", source: "Kumar · p. 410"),
        ]
        #expect(CutoffDrillFilter.filter(drills: drills, chapterID: "").count == 2)
        #expect(CutoffDrillFilter.filter(drills: drills, chapterID: "c7").map(\.id) == ["d1"])
        #expect(CutoffDrillFilter.filter(drills: drills, chapterID: "c99").isEmpty)

        let qs = [bankQ("a", chapter: "c7", page: 1080, stem: "A"), bankQ("b", chapter: "c7", page: 1085, stem: "B"),
                  bankQ("c", chapter: "c7", page: 1090, stem: "C")]
        #expect(CompanionFilter.questions(qs, from: 1085, to: 1080).map(\.id) == ["a", "b"])

        let concepts = [
            ConceptCard(id: "k1", title: "T1", printedPages: [1081, 1082], bullets: ["b"], cutoffs: nil, traps: nil),
            ConceptCard(id: "k2", title: "T2", printedPages: [1095], bullets: ["b"], cutoffs: nil, traps: nil),
        ]
        #expect(CompanionFilter.concepts(concepts, from: 1080, to: 1085).map(\.id) == ["k1"])
    }

    @Test func examCountdownAndDailyGoalCalculateCleanly() {
        let now = ISO8601DateFormatter().date(from: "2027-11-04T09:00:00Z")!
        #expect(ExamCountdown.daysLeft(examDate: "2027-11-14", now: now) == 10)
        #expect(ExamCountdown.daysLeft(examDate: "2027-11-01", now: now) == 0)

        let p1 = DailyGoal.progress(answeredToday: 25, target: 50)
        #expect(p1.fraction == 0.5 && !p1.reached)
        let p2 = DailyGoal.progress(answeredToday: 65, target: 50)
        #expect(p2.fraction == 1.0 && p2.reached)
        let p3 = DailyGoal.progress(answeredToday: -5, target: 0)
        #expect(p3.answered == 0 && p3.target == 5)
    }

    @Test func studyTipsCoverAllThreeCategoriesAndAvoidImmediateRepeat() {
        #expect(TipCategory.allCases.count == 3)
        for cat in TipCategory.allCases {
            let matching = StudyTips.all.filter { $0.category == cat }
            #expect(matching.count >= 10)
            let first = StudyTips.random(category: cat)
            let second = StudyTips.random(category: cat, excluding: first.id)
            #expect(first.category == cat && second.category == cat && second.id != first.id)
        }
    }

    @Test func candidateHomePlanTailorsAllThreeStages() {
        let p1 = CandidateHomePlan.build(profile: .init(stage: .primaTrecere, dailyGoal: 30, coveredChapters: [], completed: true))
        #expect(p1.primaryCTA.route == .setup(.pages, chapter: nil))
        #expect(p1.tiles.count == 4 && p1.tiles[0].id == "pages")

        let p2 = CandidateHomePlan.build(profile: .init(stage: .recapitulare, dailyGoal: 50, coveredChapters: ["c7"], completed: true))
        #expect(p2.primaryCTA.route == .setup(.practice, chapter: nil))
        #expect(p2.primaryCTA.label.contains("1 capitol"))

        let p3 = CandidateHomePlan.build(profile: .init(stage: .sprintFinal, dailyGoal: 100, coveredChapters: [], completed: true))
        #expect(p3.primaryCTA.route == .setup(.exam, chapter: nil))

        let p3Due = CandidateHomePlan.build(profile: .init(stage: .sprintFinal), wrongDue: 12)
        #expect(p3Due.primaryCTA.route == .setup(.wrong, chapter: nil))
    }

    @MainActor
    @Test func candidateProfileStorePersistsStageGoalAndCoveredChapters() {
        let suite = "ro.genmed.profile.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        defer { defaults.removePersistentDomain(forName: suite) }

        let store = CandidateProfileStore(defaults: defaults)
        #expect(!store.completed && store.stage == .recapitulare)

        store.save(stage: .primaTrecere, dailyGoal: 30, coveredChapters: ["c0", "c13"])
        #expect(store.completed && store.stage == .primaTrecere && store.dailyGoal == 30 && store.coveredChapters == ["c0", "c13"])

        let reloaded = CandidateProfileStore(defaults: defaults)
        #expect(reloaded.completed && reloaded.stage == .primaTrecere && reloaded.dailyGoal == 30 && reloaded.coveredChapters == ["c0", "c13"])
    }

    @Test func homeGreetingsAdaptToTimeOfDayAndGoalProgress() {
        for hr in [6, 10, 15, 20, 2] {
            let g = HomeGreetings.pick(hour: hr, name: "Rares", answeredToday: 0, dailyGoal: 50, streak: 0)
            #expect(!g.title.isEmpty && !g.subtitle.isEmpty && !g.title.contains("{n}"))
        }
        let reached = HomeGreetings.pick(hour: 19, name: "Rares", answeredToday: 50, dailyGoal: 50, streak: 4)
        #expect(reached.subtitle.contains("50"))
    }
}
