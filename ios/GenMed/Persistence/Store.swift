import Foundation
import SwiftData

enum Store {
    /// The app's persistent container (versioned schema + migration plan).
    @MainActor
    static func makeContainer(inMemory: Bool = false) throws -> ModelContainer {
        let schema = Schema(versionedSchema: SchemaV1.self)
        let config = ModelConfiguration("genMed", schema: schema, isStoredInMemoryOnly: inMemory)
        return try ModelContainer(for: schema, migrationPlan: GenMedMigrationPlan.self, configurations: config)
    }
}

extension ModelContext {
    /// Records a study action for the streak. Saved together with the caller's changes.
    func recordActivity(_ kind: StudyEventKind, at date: Date = .now) {
        insert(StudyEvent(kind: kind, at: date))
    }

    /// Saves and logs instead of silently dropping errors.
    func saveOrLog(_ what: String) {
        do { try save() } catch { AppLog.data.error("Save failed (\(what)): \(error.localizedDescription)") }
    }

    /// The deck new cards go to when the student does not pick one; created on first use.
    func defaultDeck() -> Deck {
        var d = FetchDescriptor<Deck>(sortBy: [SortDescriptor(\.createdAt)])
        d.fetchLimit = 1
        if let deck = (try? fetch(d))?.first { return deck }
        let deck = Deck(name: "Flashcarduri")
        insert(deck)
        return deck
    }

    /// Every final answer, oldest first, for the wrong-question schedule and statistics.
    /// Answers of an exam still in progress are drafts (they can change until the exam ends) and are left out.
    func answerHistory() -> [WrongReview.Attempt] {
        let answers = (try? fetch(FetchDescriptor<Answer>(sortBy: [SortDescriptor(\.answeredAt)]))) ?? []
        return answers
            .filter { $0.test.map { $0.live || $0.finishedAt != nil } ?? false }
            .map { WrongReview.Attempt(qid: $0.qid, exact: $0.exact, at: $0.answeredAt) }
    }
}
