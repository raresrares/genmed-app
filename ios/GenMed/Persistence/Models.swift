import Foundation
import SwiftData

/// User data, stored on the device with SwiftData. Learning content is read-only and lives in the bundle.
///
/// Schema changes go through `GenMedMigrationPlan`: add a `SchemaV2` enum next to this one, move the typealiases
/// below to it, and add a migration stage. Never edit a shipped schema version in place.
/// All `Date` values are absolute instants (UTC); views format them in the user's time zone.
enum SchemaV1: VersionedSchema {
    static let versionIdentifier = Schema.Version(1, 0, 0)

    static var models: [any PersistentModel.Type] {
        [TestSession.self, Answer.self, Note.self, UserQuestion.self, CommunityQuestion.self,
         Deck.self, Card.self, RecallAttempt.self, ClozeAttempt.self, StudyEvent.self]
    }

    /// A simulation, practice session, wrong-question review or page-range test.
    @Model
    final class TestSession {
        @Attribute(.unique) var id: UUID
        var title: String
        var modeRaw: String
        var createdAt: Date
        var finishedAt: Date?
        /// Immediate correction after each answer (practice) vs. at the end (exam).
        var live: Bool
        /// Seconds; 0 means untimed. The deadline is `createdAt + timeLimit`, so the clock keeps running
        /// while the app is closed, as in the real exam.
        var timeLimit: Int
        /// JSON-encoded `[TestItem]`: question ids in display order with their option permutation.
        var itemsData: Data
        var flaggedIDs: [String]
        var currentIndex: Int
        var score: Double?
        var maxScore: Double?
        var exactCount: Int?
        @Relationship(deleteRule: .cascade, inverse: \Answer.test) var answers: [Answer] = []

        init(title: String, mode: TestMode, live: Bool, timeLimit: Int, items: [TestItem], now: Date = .now) {
            self.id = UUID()
            self.title = title
            self.modeRaw = mode.rawValue
            self.createdAt = now
            self.live = live
            self.timeLimit = timeLimit
            self.itemsData = (try? JSONEncoder().encode(items)) ?? Data()
            self.flaggedIDs = []
            self.currentIndex = 0
        }
    }

    @Model
    final class Answer {
        var qid: String
        /// Letters of the ORIGINAL option order (independent of how options were shuffled on screen).
        var selected: [String]
        var exact: Bool
        var points: Double
        var maxPoints: Double
        var answeredAt: Date
        var test: TestSession?

        init(qid: String, selected: [String], grade: GradeResult, at: Date = .now) {
            self.qid = qid
            self.selected = selected
            self.exact = grade.exact
            self.points = grade.points
            self.maxPoints = grade.maxPoints
            self.answeredAt = at
        }
    }

    @Model
    final class Note {
        @Attribute(.unique) var id: UUID
        var title: String
        var body: String
        var tags: [String]
        /// Optional link to the passage the note was taken from.
        var chapterID: String?
        var pid: String?
        var page: Int?
        var createdAt: Date
        var updatedAt: Date

        init(title: String, body: String, tags: [String] = [], chapterID: String? = nil, pid: String? = nil,
             page: Int? = nil, now: Date = .now) {
            self.id = UUID()
            self.title = title
            self.body = body
            self.tags = tags
            self.chapterID = chapterID
            self.pid = pid
            self.page = page
            self.createdAt = now
            self.updatedAt = now
        }
    }

    /// A question written by the student. Private ones never leave the device.
    @Model
    final class UserQuestion {
        @Attribute(.unique) var id: UUID
        var stem: String
        var options: [String]
        var correct: [String]
        var explanation: String
        var chapterID: String?
        var visibilityRaw: String
        var createdAt: Date
        var updatedAt: Date
        /// Id on the community server once uploaded.
        var remoteID: Int?
        /// Local changes not yet reflected on the server (upload, update or removal).
        var needsSync: Bool
        /// Deleted by the student but still on the server; hidden everywhere and removed after the next sync.
        var pendingDeletion: Bool = false

        init(stem: String, options: [String], correct: [String], explanation: String, chapterID: String?,
             visibility: Visibility, now: Date = .now) {
            self.id = UUID()
            self.stem = stem
            self.options = options
            self.correct = correct
            self.explanation = explanation
            self.chapterID = chapterID
            self.visibilityRaw = visibility.rawValue
            self.createdAt = now
            self.updatedAt = now
            self.needsSync = visibility == .shared
        }
    }

    /// Local cache of questions other students shared, so community tests work offline.
    @Model
    final class CommunityQuestion {
        @Attribute(.unique) var remoteID: Int
        var author: String
        var stem: String
        var options: [String]
        var correct: [String]
        var explanation: String
        var chapterID: String?
        var updatedAt: Date
        var fetchedAt: Date

        init(remoteID: Int, author: String, stem: String, options: [String], correct: [String], explanation: String,
             chapterID: String?, updatedAt: Date, fetchedAt: Date) {
            self.remoteID = remoteID
            self.author = author
            self.stem = stem
            self.options = options
            self.correct = correct
            self.explanation = explanation
            self.chapterID = chapterID
            self.updatedAt = updatedAt
            self.fetchedAt = fetchedAt
        }
    }

    @Model
    final class Deck {
        @Attribute(.unique) var id: UUID
        var name: String
        var createdAt: Date
        @Relationship(deleteRule: .cascade, inverse: \Card.deck) var cards: [Card] = []

        init(name: String, now: Date = .now) {
            self.id = UUID()
            self.name = name
            self.createdAt = now
        }
    }

    @Model
    final class Card {
        @Attribute(.unique) var id: UUID
        var front: String
        var back: String
        /// Source passage, when the card was made from the manual or a question.
        var chapterID: String?
        var pid: String?
        var page: Int?
        var ease: Double
        var intervalDays: Double
        var reps: Int
        var lapses: Int
        var due: Date
        var createdAt: Date
        var deck: Deck?

        init(front: String, back: String, chapterID: String? = nil, pid: String? = nil, page: Int? = nil, now: Date = .now) {
            self.id = UUID()
            self.front = front
            self.back = back
            self.chapterID = chapterID
            self.pid = pid
            self.page = page
            let s = CardSchedule()
            self.ease = s.ease
            self.intervalDays = s.intervalDays
            self.reps = s.reps
            self.lapses = s.lapses
            self.due = now
            self.createdAt = now
        }

        var schedule: CardSchedule {
            get { CardSchedule(ease: ease, intervalDays: intervalDays, reps: reps, lapses: lapses, due: due) }
            set {
                ease = newValue.ease
                intervalDays = newValue.intervalDays
                reps = newValue.reps
                lapses = newValue.lapses
                due = newValue.due
            }
        }
    }

    @Model
    final class RecallAttempt {
        @Attribute(.unique) var id: UUID
        var sectionKey: String
        var heading: String
        var chapterID: String
        var answer: String
        var score: Int
        /// JSON-encoded `RecallResult`.
        var resultData: Data
        var grader: String
        var createdAt: Date

        init(sectionKey: String, heading: String, chapterID: String, answer: String, result: RecallResult, now: Date = .now) {
            self.id = UUID()
            self.sectionKey = sectionKey
            self.heading = heading
            self.chapterID = chapterID
            self.answer = answer
            self.score = result.score
            self.resultData = (try? JSONEncoder().encode(result)) ?? Data()
            self.grader = result.grader
            self.createdAt = now
        }

        var result: RecallResult? { try? JSONDecoder().decode(RecallResult.self, from: resultData) }
    }

    @Model
    final class ClozeAttempt {
        var pid: String
        var chapterID: String
        var right: Int
        var total: Int
        var createdAt: Date

        init(pid: String, chapterID: String, right: Int, total: Int, now: Date = .now) {
            self.pid = pid
            self.chapterID = chapterID
            self.right = right
            self.total = total
            self.createdAt = now
        }
    }

    /// One row per study action; the dashboard streak is computed from these.
    @Model
    final class StudyEvent {
        var kindRaw: String
        var at: Date

        init(kind: StudyEventKind, at: Date = .now) {
            self.kindRaw = kind.rawValue
            self.at = at
        }
    }
}

typealias TestSession = SchemaV1.TestSession
typealias Answer = SchemaV1.Answer
typealias Note = SchemaV1.Note
typealias UserQuestion = SchemaV1.UserQuestion
typealias CommunityQuestion = SchemaV1.CommunityQuestion
typealias Deck = SchemaV1.Deck
typealias Card = SchemaV1.Card
typealias RecallAttempt = SchemaV1.RecallAttempt
typealias ClozeAttempt = SchemaV1.ClozeAttempt
typealias StudyEvent = SchemaV1.StudyEvent

enum GenMedMigrationPlan: SchemaMigrationPlan {
    static var schemas: [any VersionedSchema.Type] { [SchemaV1.self] }
    static var stages: [MigrationStage] { [] }
}

// MARK: - Value types stored inside models

enum TestMode: String, Codable, CaseIterable, Sendable {
    case exam, practice, wrong, pages, community

    var defaultTitle: String {
        switch self {
        case .exam: "Simulare de examen"
        case .practice: "Antrenament"
        case .wrong: "Grile de reluat"
        case .pages: "Interval de pagini"
        case .community: "Grile din comunitate"
        }
    }

    var systemImage: String {
        switch self {
        case .exam: "timer"
        case .practice: "bolt"
        case .wrong: "arrow.counterclockwise"
        case .pages: "book.pages"
        case .community: "person.2"
        }
    }
}

/// One question in a test: `perm[i]` is the original option shown at screen position i.
struct TestItem: Codable, Hashable, Sendable {
    let qid: String
    let perm: [Int]
}

enum Visibility: String, Codable, CaseIterable, Sendable {
    case `private`, shared

    var label: String { self == .private ? "Privată" : "Partajată cu comunitatea" }
}

enum StudyEventKind: String, Codable, Sendable {
    case answer, card, recall, cloze, reading
}

extension TestSession {
    var mode: TestMode { TestMode(rawValue: modeRaw) ?? .practice }

    var items: [TestItem] { (try? JSONDecoder().decode([TestItem].self, from: itemsData)) ?? [] }

    var isFinished: Bool { finishedAt != nil }

    var deadline: Date? { timeLimit > 0 ? createdAt.addingTimeInterval(TimeInterval(timeLimit)) : nil }

    func answer(for qid: String) -> Answer? { answers.first { $0.qid == qid } }
}

extension UserQuestion {
    var visibility: Visibility {
        get { Visibility(rawValue: visibilityRaw) ?? .private }
        set { visibilityRaw = newValue.rawValue }
    }
}
