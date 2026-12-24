import Foundation
import SwiftData
import Testing
@testable import GenMed

@MainActor
struct ProgressAndPoolTests {
    func makeContent() async -> ContentStore {
        let idx = """
        {"format":2,"version":"pooltest","builtAt":"2026-12-24T00:00:00Z",
         "books":[{"id":"Kumar","title":"Kumar & Clark","short":"Kumar","field":"Medicină internă"}],
         "chapters":[
           {"id":"c0","book":"Kumar","title":"Cap. 1","pageFrom":1,"pageTo":20,"questionCount":2,
            "hasSummary":false,"hasAIMindmap":false,"recallCount":0,"clozeCount":0},
           {"id":"c1","book":"Kumar","title":"Cap. 2","pageFrom":21,"pageTo":40,"questionCount":1,
            "hasSummary":false,"hasAIMindmap":false,"recallCount":0,"clozeCount":0}]}
        """
        let q0 = """
        [{"id":"b1","stem":"S1","options":["a","b","c","d","e"],"correct":["A"],"chapter":"c0","page":5,"heading":"H","explanation":"E","optionRationales":["","","","",""]},
         {"id":"b2","stem":"S2","options":["a","b","c","d","e"],"correct":["A","B"],"chapter":"c0","page":15,"heading":"H","explanation":"E","optionRationales":["","","","",""]}]
        """
        let q1 = """
        [{"id":"b3","stem":"S3","options":["a","b","c","d","e"],"correct":["C"],"chapter":"c1","page":25,"heading":"H","explanation":"E","optionRationales":["","","","",""]}]
        """
        let store = ContentStore(source: FixtureSource(files: ["content-index": idx, "content-questions-c0": q0, "content-questions-c1": q1]))
        await store.load()
        return store
    }

    @Test func questionResolverResolvesBankUserAndCommunitySources() async throws {
        let content = await makeContent()
        let container = try Store.makeContainer(inMemory: true)
        let ctx = container.mainContext

        let mine = UserQuestion(stem: "Mine?", options: ["a", "b", "c", "d", "e"], correct: ["B"], explanation: "E", chapterID: "c0", visibility: .private)
        let comm = CommunityQuestion(remoteID: 77, author: "ioana", stem: "Comm?", options: ["a", "b", "c", "d", "e"], correct: ["A", "C"], explanation: "", chapterID: "c1", updatedAt: .now, fetchedAt: .now)
        ctx.insert(mine)
        ctx.insert(comm)
        try ctx.save()

        let resolver = QuestionResolver(content: content, context: ctx)
        let uID = QuestionRecord.userID(mine.id)
        let cID = QuestionRecord.communityID(77)

        #expect(resolver.record("b1")?.source == .bank)
        #expect(resolver.record(uID)?.source == .mine)
        #expect(resolver.record(cID)?.author == "ioana")
        #expect(resolver.record("does-not-exist") == nil)

        let batch = resolver.records(["b1", uID, cID, "missing"])
        #expect(Set(batch.keys) == Set(["b1", uID, cID]))
    }

    @Test func testPoolFiltersByModePagesUnseenWrongAndSources() async throws {
        let content = await makeContent()
        let container = try Store.makeContainer(inMemory: true)
        let ctx = container.mainContext
        let t0 = Date(timeIntervalSince1970: 1_800_000_000)

        let visibleMine = UserQuestion(stem: "M1", options: ["a", "b", "c", "d", "e"], correct: ["A"], explanation: "", chapterID: "c0", visibility: .private)
        let deletedMine = UserQuestion(stem: "M2", options: ["a", "b", "c", "d", "e"], correct: ["A"], explanation: "", chapterID: "c0", visibility: .shared)
        deletedMine.pendingDeletion = true
        let comm = CommunityQuestion(remoteID: 9, author: "ion", stem: "C1", options: ["a", "b", "c", "d", "e"], correct: ["A"], explanation: "", chapterID: "c1", updatedAt: t0, fetchedAt: t0)
        ctx.insert(visibleMine)
        ctx.insert(deletedMine)
        ctx.insert(comm)

        // Live session with b1 wrong (due immediately) and b2 right
        let s = TestSession(title: "P", mode: .practice, live: true, timeLimit: 0,
                            items: [TestItem(qid: "b1", perm: [0, 1, 2, 3, 4]), TestItem(qid: "b2", perm: [0, 1, 2, 3, 4])], now: t0)
        ctx.insert(s)
        let a1 = Answer(qid: "b1", selected: ["B"], grade: GradeResult(exact: false, points: 0, maxPoints: 4), at: t0)
        a1.test = s
        let a2 = Answer(qid: "b2", selected: ["A", "B"], grade: GradeResult(exact: true, points: 5, maxPoints: 5), at: t0)
        a2.test = s
        ctx.insert(a1)
        ctx.insert(a2)
        try ctx.save()

        let pool = TestPool(content: content, context: ctx)

        // Pages mode
        var pagesCfg = TestConfig(mode: .pages, chapterIDs: ["c0"])
        pagesCfg.pageFrom = 1; pagesCfg.pageTo = 10
        #expect(pool.ids(for: pagesCfg) == ["b1"])

        // Wrong mode
        #expect(pool.ids(for: TestConfig(mode: .wrong), now: t0) == ["b1"])
        #expect(pool.ids(for: TestConfig(mode: .wrong, chapterIDs: ["c1"]), now: t0).isEmpty)

        // Community mode
        #expect(pool.ids(for: TestConfig(mode: .community)) == [QuestionRecord.communityID(9)])

        // Practice with all sources + unseenOnly (excludes b1 & b2, excludes pendingDeletion user question)
        var mixCfg = TestConfig(mode: .practice, includeBank: true, includeMine: true, includeCommunity: true, unseenOnly: true)
        mixCfg.count = 10
        let mixIDs = Set(pool.ids(for: mixCfg))
        #expect(mixIDs == Set(["b3", QuestionRecord.userID(visibleMine.id), QuestionRecord.communityID(9)]))

        // Creating a test persists a TestSession; empty pool throws
        let createdID = try pool.create(config: pagesCfg, title: "Pagini 1-10")
        let fetched = try ctx.fetch(FetchDescriptor<TestSession>(predicate: #Predicate { $0.id == createdID }))
        #expect(fetched.first?.items.map(\.qid) == ["b1"])

        #expect(throws: TestBuildError.emptyPool) {
            try pool.create(config: TestConfig(mode: .wrong, chapterIDs: ["c1"]))
        }
    }

    @Test func progressStatsComputesAccuracyChaptersWrongDueCardsAndStreak() async throws {
        let content = await makeContent()
        let container = try Store.makeContainer(inMemory: true)
        let ctx = container.mainContext
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "Europe/Bucharest")!
        let day1 = cal.date(from: DateComponents(year: 2026, month: 12, day: 20, hour: 10))!
        let day2 = cal.date(from: DateComponents(year: 2026, month: 12, day: 21, hour: 10))!
        let now = cal.date(from: DateComponents(year: 2026, month: 12, day: 21, hour: 15))!

        // Finished live test on day 1 (b1 wrong, b2 right), plus draft exam (must be excluded from answerHistory!)
        let liveTest = TestSession(title: "L", mode: .practice, live: true, timeLimit: 0,
                                   items: [TestItem(qid: "b1", perm: [0, 1, 2, 3, 4]), TestItem(qid: "b2", perm: [0, 1, 2, 3, 4])], now: day1)
        let draftExam = TestSession(title: "D", mode: .exam, live: false, timeLimit: 3600,
                                    items: [TestItem(qid: "b3", perm: [0, 1, 2, 3, 4])], now: day2)
        ctx.insert(liveTest)
        ctx.insert(draftExam)

        let a1 = Answer(qid: "b1", selected: ["E"], grade: GradeResult(exact: false, points: 0, maxPoints: 4), at: day1)
        a1.test = liveTest
        let a2 = Answer(qid: "b2", selected: ["A", "B"], grade: GradeResult(exact: true, points: 5, maxPoints: 5), at: day2)
        a2.test = liveTest
        let draftAns = Answer(qid: "b3", selected: ["C"], grade: GradeResult(exact: true, points: 4, maxPoints: 4), at: day2)
        draftAns.test = draftExam
        ctx.insert(a1); ctx.insert(a2); ctx.insert(draftAns)

        // One due card, one future card
        let cDue = Card(front: "F1", back: "B1", now: day1)
        let cLater = Card(front: "F2", back: "B2", now: now.addingTimeInterval(86_400))
        ctx.insert(cDue); ctx.insert(cLater)

        // Two consecutive days of study events
        ctx.insert(StudyEvent(kind: .answer, at: day1))
        ctx.insert(StudyEvent(kind: .answer, at: day2))
        try ctx.save()

        let stats = ProgressStats.compute(context: ctx, content: content, now: now, calendar: cal)
        #expect(stats.totalAnswers == 2)  // draft exam answer excluded!
        #expect(stats.exactAnswers == 1)
        #expect(stats.distinctQuestions == 2)
        #expect(stats.perChapter["c0"]?.seen == 2 && stats.perChapter["c0"]?.right == 1)
        #expect(stats.perChapter["c0"]?.fractionRight == 0.5)
        #expect(stats.wrongTracked == 1 && stats.wrongDue == 1)
        #expect(stats.answeredToday == 1)
        #expect(stats.cardsDue == 1)
        #expect(stats.streak == 2)
    }
}
