import Foundation
import SwiftData

/// Aggregated progress for the dashboard and chapter lists. Computed from the answer history.
struct ProgressStats {
    struct ChapterProgress {
        var seen = 0
        var right = 0
        var fractionRight: Double { seen > 0 ? Double(right) / Double(seen) : 0 }
    }

    var totalAnswers = 0
    var exactAnswers = 0
    var distinctQuestions = 0
    var wrongDue = 0
    var wrongTracked = 0
    var cardsDue = 0
    var streak = 0
    var answeredToday = 0
    var perChapter: [String: ChapterProgress] = [:]

    @MainActor
    static func compute(context: ModelContext, content: ContentStore, now: Date = .now, calendar: Calendar = .current) -> ProgressStats {
        var s = ProgressStats()
        let history = context.answerHistory()
        s.totalAnswers = history.count
        s.exactAnswers = history.filter(\.exact).count
        var last: [String: Bool] = [:]
        for a in history { last[a.qid] = a.exact }
        s.distinctQuestions = last.count
        let resolver = QuestionResolver(content: content, context: context)
        let records = resolver.records(Array(last.keys))
        for (qid, ok) in last {
            guard let ch = records[qid]?.chapterID else { continue }
            s.perChapter[ch, default: ChapterProgress()].seen += 1
            if ok { s.perChapter[ch, default: ChapterProgress()].right += 1 }
        }
        let states = WrongReview.states(from: history)
        s.wrongTracked = states.values.filter { !$0.mastered }.count
        s.wrongDue = states.values.filter { $0.isDue(now: now) && records[$0.qid] != nil }.count
        let startOfToday = calendar.startOfDay(for: now)
        s.answeredToday = history.filter { $0.at >= startOfToday }.count
        let dueCards = FetchDescriptor<Card>(predicate: #Predicate { $0.due <= now })
        s.cardsDue = (try? context.fetchCount(dueCards)) ?? 0
        let events = (try? context.fetch(FetchDescriptor<StudyEvent>())) ?? []
        s.streak = Streak.current(activity: events.map(\.at), now: now, calendar: calendar)
        return s
    }
}
