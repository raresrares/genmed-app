import Foundation
import SwiftData
import Testing
@testable import GenMed

@MainActor
struct TestRunnerModelTests {
    func makeStore() async -> ContentStore {
        let idx = """
        {"format":2,"version":"runtest","builtAt":"2026-12-24T00:00:00Z",
         "books":[{"id":"Kumar","title":"Kumar & Clark","short":"Kumar","field":"Medicină internă"}],
         "chapters":[{"id":"c7","book":"Kumar","title":"Cap. 30. Cardiologie","pageFrom":1045,"pageTo":1128,
                      "questionCount":2,"hasSummary":false,"hasAIMindmap":false,"recallCount":0,"clozeCount":0}]}
        """
        let qs = """
        [{"id":"q1","kind":"single","pattern":"recall","stem":"CS question","options":["o0","o1","o2","o3","o4"],
          "correct":["B"],"chapter":"c7","page":1082,"printedPages":[1082],"heading":"IC",
          "hint":"Gândește-te la FEVS","explanation":"Exp1","optionRationales":["r0","r1","r2","r3","r4"]},
         {"id":"q2","kind":"single","pattern":"recall","stem":"CM question","options":["m0","m1","m2","m3","m4"],
          "correct":["A","D"],"chapter":"c7","page":1083,"printedPages":[1083],"heading":"IC",
          "hint":"","explanation":"Exp2","optionRationales":["e0","e1","e2","e3","e4"]}]
        """
        let store = ContentStore(source: FixtureSource(files: ["content-index": idx, "content-questions-c7": qs]))
        await store.load()
        return store
    }

    @Test func liveModePermutesGradesLocksAndRecordsActivity() async throws {
        let content = await makeStore()
        let container = try Store.makeContainer(inMemory: true)
        let ctx = container.mainContext
        // perm [1, 2, 3, 4, 0]: screen A = original B (index 1) -> correct for q1!
        let session = TestSession(title: "Live", mode: .practice, live: true, timeLimit: 0,
                                  items: [TestItem(qid: "q1", perm: [1, 2, 3, 4, 0]),
                                          TestItem(qid: "q2", perm: [0, 1, 2, 3, 4])])
        ctx.insert(session)
        try ctx.save()

        let model = TestRunnerModel(session: session, resolver: QuestionResolver(content: content, context: ctx), context: ctx)
        #expect(model.count == 2)
        #expect(model.options(of: try #require(model.record)).first == "o1")
        #expect(model.evidence(of: try #require(model.record)).first == "r1")
        #expect(model.correctScreenLetters(of: try #require(model.record)) == ["A"])

        // Strike-through & hint work before check
        #expect(model.canShowHint && !model.isHintVisible)
        model.toggleHint()
        #expect(model.isHintVisible)
        model.toggleStrike("A")
        #expect(model.isStruck("A"))

        // Selecting struck option clears strike automatically
        model.toggle("A")
        #expect(!model.isStruck("A"))
        #expect(model.selection == ["A"])
        #expect(!model.isRevealed)

        // Check grades in original option coordinates (screen A -> original B -> exact 4/4)
        let grade = try #require(model.check())
        #expect(grade == GradeResult(exact: true, points: 4, maxPoints: 4))
        #expect(model.isRevealed)
        #expect(model.status(at: 0) == .right)
        #expect(!model.canShowHint)
        #expect(try ctx.fetchCount(FetchDescriptor<StudyEvent>()) == 1)

        // Once locked in live mode, toggling selection or strike is ignored
        model.toggle("B")
        model.toggleStrike("C")
        #expect(model.selection == ["A"] && !model.isStruck("C"))

        // Navigate to CM question (empty hint -> canShowHint == false)
        model.next()
        #expect(model.index == 1 && session.currentIndex == 1)
        #expect(!model.canShowHint)
        model.toggle("A")
        model.toggle("B")
        model.toggle("D")
        let cmGrade = try #require(model.check())
        #expect(cmGrade == GradeResult(exact: false, points: 4, maxPoints: 5))
        #expect(model.status(at: 1) == .wrong)

        // Bounds clamping
        model.next()
        #expect(model.index == 1)
        model.go(to: -5)
        #expect(model.index == 1)
        model.previous()
        #expect(model.index == 0)
        #expect(model.selection == ["A"])
    }

    @Test func examModeDraftsEditableDisablesHintsAndFinishesIdempotently() async throws {
        let content = await makeStore()
        let container = try Store.makeContainer(inMemory: true)
        let ctx = container.mainContext
        let t0 = Date(timeIntervalSince1970: 10_000)
        let session = TestSession(title: "Simulare", mode: .exam, live: false, timeLimit: 3600,
                                  items: [TestItem(qid: "q1", perm: [0, 1, 2, 3, 4]),
                                          TestItem(qid: "q2", perm: [0, 1, 2, 3, 4])], now: t0)
        ctx.insert(session)
        try ctx.save()

        let model = TestRunnerModel(session: session, resolver: QuestionResolver(content: content, context: ctx), context: ctx)
        // Hints strictly disabled in exam mode
        #expect(!model.canShowHint)
        model.toggleHint()
        #expect(!model.isHintVisible)

        // Draft answer is saved immediately, remains unrevealed and editable
        model.toggle("A")
        #expect(model.answeredCount == 1 && !model.isRevealed)
        #expect(model.status(at: 0) == .answered)
        #expect(model.check() == nil)  // check() is live-mode only

        // Unselecting removes the draft Answer
        model.toggle("A")
        #expect(model.answeredCount == 0 && model.status(at: 0) == .unanswered)

        // Flagging updates status cleanly
        model.toggleFlag()
        #expect(model.isFlagged && model.status(at: 0) == .flagged)

        // Pick correct B on q1, leave q2 unanswered, then finish
        model.toggle("B")
        #expect(model.status(at: 0) == .flagged)  // flagged takes priority while exam is active
        let end = Date(timeIntervalSince1970: 11_000)
        model.finish(now: end)
        #expect(session.isFinished)
        #expect(session.score == 4 && session.maxScore == 9 && session.exactCount == 1)
        #expect(model.status(at: 0) == .right && model.status(at: 1) == .unanswered)
        #expect(try ctx.fetchCount(FetchDescriptor<StudyEvent>()) == 1)

        // Double finish is a no-op (does not duplicate StudyEvents or overwrite finishedAt)
        model.finish(now: Date(timeIntervalSince1970: 99_999))
        #expect(session.finishedAt == end)
        #expect(try ctx.fetchCount(FetchDescriptor<StudyEvent>()) == 1)
    }
}
