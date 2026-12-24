import Foundation
import Observation
import SwiftData

/// State and rules of a test in progress. The view only renders it and forwards taps.
@MainActor
@Observable
final class TestRunnerModel {
    let session: TestSession
    let items: [TestItem]
    private(set) var records: [String: QuestionRecord]
    var index: Int {
        didSet { session.currentIndex = index }
    }
    /// Screen letters selected for the current question (drafts until checked in live mode).
    private(set) var selection: Set<String> = []
    /// Screen letters visually struck out per question id (AMBOSS/UWorld elimination tool).
    private(set) var struckByQid: [String: Set<String>] = [:]
    /// Question ids for which the student opened the AMBOSS clinical hint.
    private(set) var hintShown: Set<String> = []

    @ObservationIgnored private let context: ModelContext

    init(session: TestSession, resolver: QuestionResolver, context: ModelContext) {
        self.session = session
        self.items = session.items
        self.context = context
        self.records = resolver.records(session.items.map(\.qid))
        self.index = min(max(session.currentIndex, 0), max(session.items.count - 1, 0))
        loadSelection()
    }

    var count: Int { items.count }
    var item: TestItem? { items.indices.contains(index) ? items[index] : nil }
    var record: QuestionRecord? { item.flatMap { records[$0.qid] } }
    var permutation: OptionPermutation { OptionPermutation(perm: item?.perm ?? Array(0..<5)) }
    var answer: Answer? { item.flatMap { session.answer(for: $0.qid) } }
    var isFlagged: Bool { item.map { session.flaggedIDs.contains($0.qid) } ?? false }
    var answeredCount: Int { session.answers.count }

    /// In live mode a question is locked once checked; in exam mode answers stay editable until the end.
    var isRevealed: Bool { session.isFinished || (session.live && answer != nil) }

    func options(of record: QuestionRecord) -> [String] {
        (0..<5).map { record.options[permutation.original(atScreen: $0)] }
    }

    func evidence(of record: QuestionRecord) -> [String] {
        (0..<5).map { record.evidence[permutation.original(atScreen: $0)] }
    }

    func correctScreenLetters(of record: QuestionRecord) -> Set<String> { Set(permutation.toScreen(record.correct)) }

    // MARK: Actions

    var canShowHint: Bool {
        guard !isRevealed, session.mode != .exam, let record else { return false }
        return !record.hint.isEmpty
    }

    var isHintVisible: Bool {
        guard let record else { return false }
        return hintShown.contains(record.id)
    }

    func toggleHint() {
        guard canShowHint, let record else { return }
        if hintShown.contains(record.id) { hintShown.remove(record.id) } else { hintShown.insert(record.id) }
    }

    func isStruck(_ letter: String) -> Bool {
        guard let record else { return false }
        return struckByQid[record.id]?.contains(letter) ?? false
    }

    func toggleStrike(_ letter: String) {
        guard !isRevealed, let record else { return }
        var set = struckByQid[record.id] ?? []
        if set.contains(letter) { set.remove(letter) } else { set.insert(letter) }
        struckByQid[record.id] = set
        Haptics.tap()
    }

    func toggle(_ letter: String) {
        guard !isRevealed, let record else { return }
        struckByQid[record.id]?.remove(letter)
        if record.isSingleAnswer {
            selection = selection == [letter] ? [] : [letter]
        } else if selection.contains(letter) {
            selection.remove(letter)
        } else {
            selection.insert(letter)
        }
        Haptics.selection()
        if !session.live { saveExamAnswer() }
    }

    /// Live mode: grade the current selection and lock the question.
    @discardableResult
    func check() -> GradeResult? {
        guard session.live, !isRevealed, let item, let record, !selection.isEmpty else { return nil }
        let original = permutation.toOriginal(Array(selection))
        let grade = Scoring.grade(correct: record.correct, selected: original)
        let a = Answer(qid: item.qid, selected: original, grade: grade)
        a.test = session
        context.insert(a)
        context.recordActivity(.answer)
        context.saveOrLog("live answer")
        Haptics.answer(correct: grade.exact)
        return grade
    }

    private func saveExamAnswer() {
        guard let item, let record else { return }
        if let existing = session.answer(for: item.qid) { context.delete(existing) }
        if !selection.isEmpty {
            let original = permutation.toOriginal(Array(selection))
            let a = Answer(qid: item.qid, selected: original, grade: Scoring.grade(correct: record.correct, selected: original))
            a.test = session
            context.insert(a)
        }
        context.saveOrLog("exam answer")
    }

    func go(to i: Int) {
        guard items.indices.contains(i) else { return }
        index = i
        loadSelection()
        context.saveOrLog("position")
    }

    func next() { go(to: index + 1) }
    func previous() { go(to: index - 1) }

    func toggleFlag() {
        guard let item else { return }
        if let i = session.flaggedIDs.firstIndex(of: item.qid) { session.flaggedIDs.remove(at: i) } else { session.flaggedIDs.append(item.qid) }
        Haptics.tap()
        context.saveOrLog("flag")
    }

    private func loadSelection() {
        guard let item else { selection = []; return }
        selection = Set(session.answer(for: item.qid).map { permutation.toScreen($0.selected) } ?? [])
    }

    func status(at i: Int) -> QuestionStatus {
        let qid = items[i].qid
        guard let a = session.answer(for: qid) else { return session.flaggedIDs.contains(qid) ? .flagged : .unanswered }
        if session.isFinished || session.live { return a.exact ? .right : .wrong }
        return session.flaggedIDs.contains(qid) ? .flagged : .answered
    }

    enum QuestionStatus { case unanswered, answered, flagged, right, wrong }

    // MARK: Finishing

    var remaining: TimeInterval? { session.deadline.map { $0.timeIntervalSinceNow } }

    func finish(now: Date = .now) {
        guard !session.isFinished else { return }
        var score = 0.0, max = 0.0, exact = 0
        for item in items {
            max += Scoring.maxPoints(correctCount: records[item.qid]?.correct.count ?? 2)
            if let a = session.answer(for: item.qid) {
                score += a.points
                if a.exact { exact += 1 }
            }
        }
        session.score = score
        session.maxScore = max
        session.exactCount = exact
        session.finishedAt = now
        if !session.live {
            for a in session.answers {
                a.answeredAt = now
                context.recordActivity(.answer, at: now)
            }
        }
        context.saveOrLog("finish test")
        AppLog.data.info("Finished test: \(score)/\(max) points, \(exact) exact")
    }
}
