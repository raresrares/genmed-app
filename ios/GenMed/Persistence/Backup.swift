import Foundation
import SwiftData

/// Export and restore of all user data as one JSON file (dates in ISO 8601, UTC).
/// The file stays on the device unless the student shares it; restoring replaces the current data.
enum Backup {
    static let format = 1

    struct File: Codable {
        var format: Int
        var app: String
        var exportedAt: Date
        var contentVersion: String?
        var tests: [TestDTO]
        var notes: [NoteDTO]
        var questions: [UserQuestionDTO]
        var decks: [DeckDTO]
        var recall: [RecallDTO]
        var cloze: [ClozeDTO]
        var events: [EventDTO]
    }

    struct TestDTO: Codable {
        var id: UUID, title: String, mode: String, createdAt: Date, finishedAt: Date?, live: Bool, timeLimit: Int
        var items: [TestItem], flagged: [String], currentIndex: Int, score: Double?, maxScore: Double?, exactCount: Int?
        var answers: [AnswerDTO]
    }

    struct AnswerDTO: Codable {
        var qid: String, selected: [String], exact: Bool, points: Double, maxPoints: Double, answeredAt: Date
    }

    struct NoteDTO: Codable {
        var id: UUID, title: String, body: String, tags: [String], chapterID: String?, pid: String?, page: Int?
        var createdAt: Date, updatedAt: Date
    }

    struct UserQuestionDTO: Codable {
        var id: UUID, stem: String, options: [String], correct: [String], explanation: String, chapterID: String?
        var visibility: String, createdAt: Date, updatedAt: Date
    }

    struct DeckDTO: Codable {
        var id: UUID, name: String, createdAt: Date, cards: [CardDTO]
    }

    struct CardDTO: Codable {
        var id: UUID, front: String, back: String, chapterID: String?, pid: String?, page: Int?
        var ease: Double, intervalDays: Double, reps: Int, lapses: Int, due: Date, createdAt: Date
    }

    struct RecallDTO: Codable {
        var id: UUID, sectionKey: String, heading: String, chapterID: String, answer: String, result: RecallResult
        var createdAt: Date
    }

    struct ClozeDTO: Codable {
        var pid: String, chapterID: String, right: Int, total: Int, createdAt: Date
    }

    struct EventDTO: Codable {
        var kind: String, at: Date
    }

    enum BackupError: LocalizedError {
        case unreadable(String)
        case unsupported(Int)
        case invalid(String)

        var errorDescription: String? {
            switch self {
            case .unreadable(let d): "Fișierul nu este o copie de siguranță genMed (\(d))."
            case .unsupported(let f): "Copia de siguranță are formatul \(f), mai nou decât această aplicație."
            case .invalid(let d): "Copia de siguranță conține date invalide: \(d)."
            }
        }
    }

    static var encoder: JSONEncoder {
        let e = JSONEncoder()
        e.dateEncodingStrategy = .iso8601
        e.outputFormatting = [.prettyPrinted, .sortedKeys]
        return e
    }

    static var decoder: JSONDecoder {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .iso8601
        return d
    }

    // MARK: Export

    @MainActor
    static func export(context: ModelContext, contentVersion: String?, now: Date = .now) throws -> Data {
        let tests = try context.fetch(FetchDescriptor<TestSession>(sortBy: [SortDescriptor(\.createdAt)])).map { t in
            TestDTO(id: t.id, title: t.title, mode: t.modeRaw, createdAt: t.createdAt, finishedAt: t.finishedAt,
                    live: t.live, timeLimit: t.timeLimit, items: t.items, flagged: t.flaggedIDs, currentIndex: t.currentIndex,
                    score: t.score, maxScore: t.maxScore, exactCount: t.exactCount,
                    answers: t.answers.sorted { $0.answeredAt < $1.answeredAt }.map {
                        AnswerDTO(qid: $0.qid, selected: $0.selected, exact: $0.exact, points: $0.points,
                                  maxPoints: $0.maxPoints, answeredAt: $0.answeredAt)
                    })
        }
        let notes = try context.fetch(FetchDescriptor<Note>()).map {
            NoteDTO(id: $0.id, title: $0.title, body: $0.body, tags: $0.tags, chapterID: $0.chapterID, pid: $0.pid,
                    page: $0.page, createdAt: $0.createdAt, updatedAt: $0.updatedAt)
        }
        let questions = try context.fetch(FetchDescriptor<UserQuestion>(predicate: #Predicate { !$0.pendingDeletion })).map {
            UserQuestionDTO(id: $0.id, stem: $0.stem, options: $0.options, correct: $0.correct, explanation: $0.explanation,
                            chapterID: $0.chapterID, visibility: $0.visibilityRaw, createdAt: $0.createdAt, updatedAt: $0.updatedAt)
        }
        let decks = try context.fetch(FetchDescriptor<Deck>()).map { d in
            DeckDTO(id: d.id, name: d.name, createdAt: d.createdAt, cards: d.cards.map {
                CardDTO(id: $0.id, front: $0.front, back: $0.back, chapterID: $0.chapterID, pid: $0.pid, page: $0.page,
                        ease: $0.ease, intervalDays: $0.intervalDays, reps: $0.reps, lapses: $0.lapses, due: $0.due,
                        createdAt: $0.createdAt)
            })
        }
        let recall = try context.fetch(FetchDescriptor<RecallAttempt>()).compactMap { a -> RecallDTO? in
            guard let r = a.result else { return nil }
            return RecallDTO(id: a.id, sectionKey: a.sectionKey, heading: a.heading, chapterID: a.chapterID, answer: a.answer,
                             result: r, createdAt: a.createdAt)
        }
        let cloze = try context.fetch(FetchDescriptor<ClozeAttempt>()).map {
            ClozeDTO(pid: $0.pid, chapterID: $0.chapterID, right: $0.right, total: $0.total, createdAt: $0.createdAt)
        }
        let events = try context.fetch(FetchDescriptor<StudyEvent>()).map { EventDTO(kind: $0.kindRaw, at: $0.at) }
        let file = File(format: format, app: "genMed", exportedAt: now, contentVersion: contentVersion, tests: tests,
                        notes: notes, questions: questions, decks: decks, recall: recall, cloze: cloze, events: events)
        return try encoder.encode(file)
    }

    // MARK: Restore

    static func parse(_ data: Data) throws -> File {
        let file: File
        do { file = try decoder.decode(File.self, from: data) } catch {
            throw BackupError.unreadable((error as? DecodingError).map { "\($0)".prefix(120).description } ?? "JSON invalid")
        }
        guard file.app == "genMed" else { throw BackupError.unreadable("alt format") }
        guard file.format <= format else { throw BackupError.unsupported(file.format) }
        for q in file.questions where q.options.count != 5 || !(1...4).contains(q.correct.count) {
            throw BackupError.invalid("grila „\(q.stem.prefix(40))”")
        }
        for t in file.tests where t.items.contains(where: { $0.perm.sorted() != Array(0..<5) }) {
            throw BackupError.invalid("testul „\(t.title)”")
        }
        return file
    }

    /// Replaces all user data with the backup. Nothing is changed if the file is invalid or the save fails.
    /// Shared questions come back as private: they must be shared again to reappear in the community.
    @MainActor
    static func restore(_ file: File, into context: ModelContext) throws {
        // Bulk deletes only reach saved rows: drop unsaved changes first so nothing survives the replacement.
        context.rollback()
        do {
            try context.delete(model: TestSession.self)
            try context.delete(model: Answer.self)
            try context.delete(model: Note.self)
            try context.delete(model: UserQuestion.self)
            try context.delete(model: Card.self)
            try context.delete(model: Deck.self)
            try context.delete(model: RecallAttempt.self)
            try context.delete(model: ClozeAttempt.self)
            try context.delete(model: StudyEvent.self)

            for t in file.tests {
                let s = TestSession(title: t.title, mode: TestMode(rawValue: t.mode) ?? .practice, live: t.live,
                                    timeLimit: t.timeLimit, items: t.items, now: t.createdAt)
                s.id = t.id
                s.finishedAt = t.finishedAt
                s.flaggedIDs = t.flagged
                s.currentIndex = t.currentIndex
                s.score = t.score
                s.maxScore = t.maxScore
                s.exactCount = t.exactCount
                context.insert(s)
                for a in t.answers {
                    let ans = Answer(qid: a.qid, selected: a.selected,
                                     grade: GradeResult(exact: a.exact, points: a.points, maxPoints: a.maxPoints), at: a.answeredAt)
                    ans.test = s
                    context.insert(ans)
                }
            }
            for n in file.notes {
                let note = Note(title: n.title, body: n.body, tags: n.tags, chapterID: n.chapterID, pid: n.pid, page: n.page,
                                now: n.createdAt)
                note.id = n.id
                note.updatedAt = n.updatedAt
                context.insert(note)
            }
            for q in file.questions {
                let uq = UserQuestion(stem: q.stem, options: q.options, correct: q.correct, explanation: q.explanation,
                                      chapterID: q.chapterID, visibility: .private, now: q.createdAt)
                uq.id = q.id
                uq.updatedAt = q.updatedAt
                context.insert(uq)
            }
            for d in file.decks {
                let deck = Deck(name: d.name, now: d.createdAt)
                deck.id = d.id
                context.insert(deck)
                for c in d.cards {
                    let card = Card(front: c.front, back: c.back, chapterID: c.chapterID, pid: c.pid, page: c.page, now: c.createdAt)
                    card.id = c.id
                    card.schedule = CardSchedule(ease: c.ease, intervalDays: c.intervalDays, reps: c.reps, lapses: c.lapses, due: c.due)
                    card.deck = deck
                    context.insert(card)
                }
            }
            for r in file.recall {
                let a = RecallAttempt(sectionKey: r.sectionKey, heading: r.heading, chapterID: r.chapterID, answer: r.answer,
                                      result: r.result, now: r.createdAt)
                a.id = r.id
                context.insert(a)
            }
            for c in file.cloze {
                context.insert(ClozeAttempt(pid: c.pid, chapterID: c.chapterID, right: c.right, total: c.total, now: c.createdAt))
            }
            for e in file.events {
                context.insert(StudyEvent(kind: StudyEventKind(rawValue: e.kind) ?? .answer, at: e.at))
            }
            try context.save()
            AppLog.data.info("Restored backup from \(file.exportedAt): \(file.tests.count) tests, \(file.notes.count) notes")
        } catch {
            context.rollback()
            AppLog.data.error("Restore failed: \(error.localizedDescription)")
            throw error
        }
    }
}
