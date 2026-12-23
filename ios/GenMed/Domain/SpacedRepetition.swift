import Foundation

/// Confidence rating after a flashcard is revealed.
enum ReviewGrade: Int, CaseIterable, Sendable, Identifiable {
    case again = 0, hard, good, easy
    var id: Int { rawValue }

    var label: String {
        switch self {
        case .again: "Din nou"
        case .hard: "Greu"
        case .good: "Bine"
        case .easy: "Ușor"
        }
    }
}

/// Scheduling state of one card. Dates are absolute instants (UTC); only the UI converts to local time.
struct CardSchedule: Equatable, Sendable {
    var ease: Double = 2.5
    var intervalDays: Double = 0
    var reps: Int = 0
    var lapses: Int = 0
    var due: Date = .distantPast
}

/// SM-2 variant (same rules as the web app): "again" relearns in 10 minutes and lowers the ease;
/// the first successful steps are 1/3 then 3/6 days; afterwards the interval grows by the ease factor.
enum SM2 {
    static let minimumEase = 1.3

    static func review(_ s: CardSchedule, grade: ReviewGrade, now: Date) -> CardSchedule {
        var n = s
        switch grade {
        case .again:
            n.reps = 0
            n.lapses += 1
            n.intervalDays = 0
            n.ease = max(minimumEase, s.ease - 0.2)
            n.due = now.addingTimeInterval(600)
        case .hard, .good, .easy:
            switch s.reps {
            case 0: n.intervalDays = grade == .easy ? 3 : 1
            case 1: n.intervalDays = grade == .hard ? 3 : 6
            default:
                let factor: Double = switch grade {
                case .hard: 1.2
                case .good: s.ease
                default: s.ease * 1.3
                }
                n.intervalDays = s.intervalDays * factor
            }
            let delta: Double = switch grade {
            case .hard: -0.15
            case .easy: 0.15
            default: 0
            }
            n.ease = max(minimumEase, s.ease + delta)
            n.reps += 1
            n.due = now.addingTimeInterval(n.intervalDays * 86_400)
        }
        return n
    }

    /// Human label for the interval a grade would produce ("10 min", "3 z", "2,5 luni").
    static func preview(_ s: CardSchedule, grade: ReviewGrade, now: Date) -> String {
        let next = review(s, grade: grade, now: now)
        let seconds = next.due.timeIntervalSince(now)
        if seconds < 3600 { return "\(Int((seconds / 60).rounded())) min" }
        let days = seconds / 86_400
        if days < 30 { return "\(Int(days.rounded())) z" }
        let months = days / 30
        return months.formatted(.number.precision(.fractionLength(0...1)).locale(Locale(identifier: "ro_RO"))) + " luni"
    }
}

/// "Repetă inteligent grilele greșite": a Leitner schedule derived from the answer history.
/// A question enters review when answered wrong. Each later correct answer moves it up a box
/// (review again after 1, 3, then 7 days); three correct answers in a row retire it. A wrong answer resets it.
enum WrongReview {
    static let boxIntervalsDays: [Double] = [0, 1, 3, 7]

    struct Attempt: Sendable {
        let qid: String
        let exact: Bool
        let at: Date
    }

    struct State: Equatable, Sendable {
        let qid: String
        let lastWrong: Date
        let correctStreak: Int
        let lastAnswer: Date
        let timesWrong: Int

        var mastered: Bool { correctStreak >= 3 }

        var dueDate: Date {
            lastAnswer.addingTimeInterval(boxIntervalsDays[min(correctStreak, boxIntervalsDays.count - 1)] * 86_400)
        }

        func isDue(now: Date) -> Bool { !mastered && dueDate <= now }
    }

    /// States for every question that was ever answered wrong.
    static func states(from attempts: [Attempt]) -> [String: State] {
        var out: [String: State] = [:]
        for a in attempts.sorted(by: { $0.at < $1.at }) {
            if let s = out[a.qid] {
                out[a.qid] = a.exact
                    ? State(qid: a.qid, lastWrong: s.lastWrong, correctStreak: s.correctStreak + 1, lastAnswer: a.at,
                            timesWrong: s.timesWrong)
                    : State(qid: a.qid, lastWrong: a.at, correctStreak: 0, lastAnswer: a.at, timesWrong: s.timesWrong + 1)
            } else if !a.exact {
                out[a.qid] = State(qid: a.qid, lastWrong: a.at, correctStreak: 0, lastAnswer: a.at, timesWrong: 1)
            }
        }
        return out
    }

    /// Due questions, most often missed first, then the longest-waiting.
    static func dueQueue(from attempts: [Attempt], now: Date) -> [String] {
        states(from: attempts).values
            .filter { $0.isDue(now: now) }
            .sorted { ($0.timesWrong, $1.dueDate) > ($1.timesWrong, $0.dueDate) }
            .map(\.qid)
    }
}

/// Consecutive local calendar days with any study activity, ending today (or yesterday if nothing yet today).
enum Streak {
    static func current(activity dates: [Date], now: Date, calendar: Calendar = .current) -> Int {
        let days = Set(dates.map { calendar.startOfDay(for: $0) })
        var day = calendar.startOfDay(for: now)
        if !days.contains(day) {
            guard let yesterday = calendar.date(byAdding: .day, value: -1, to: day), days.contains(yesterday) else { return 0 }
            day = yesterday
        }
        var count = 0
        while days.contains(day) {
            count += 1
            guard let prev = calendar.date(byAdding: .day, value: -1, to: day) else { break }
            day = prev
        }
        return count
    }
}
