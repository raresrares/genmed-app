import Foundation
import SwiftData

/// Where a question comes from. Ids are prefixed so they stay unique across sources:
/// bank ids are the dataset's own (`synth-…`), own questions `u-<uuid>`, community ones `c-<server id>`.
enum QuestionSource: String, Sendable, Hashable {
    case bank, mine, community

    var label: String {
        switch self {
        case .bank: "Banca de grile"
        case .mine: "Grila mea"
        case .community: "Comunitate"
        }
    }
}

/// A question as the quiz screens need it, whatever its source.
struct QuestionRecord: Identifiable, Hashable, Sendable {
    let id: String
    let stem: String
    let options: [String]
    let correct: [String]
    let chapterID: String?
    let page: Int?
    let heading: String?
    let pid: String?
    let explanation: String
    /// Per-option rationales in original option order (legal-scrubbed; never raw textbook quotes).
    let evidence: [String]
    let source: QuestionSource
    let author: String?
    var kind: String = "single"
    var pattern: String = "recall"
    var hint: String = ""
    var conceptID: String? = nil

    var isSingleAnswer: Bool { correct.count == 1 }
    var typeLabel: String { isSingleAnswer ? "CS" : "CM" }
    var typeDescription: String { isSingleAnswer ? "Complement simplu: un singur răspuns corect" : "Complement multiplu: 2–4 răspunsuri corecte" }

    static func userID(_ uuid: UUID) -> String { "u-\(uuid.uuidString)" }
    static func communityID(_ remote: Int) -> String { "c-\(remote)" }
}

extension BankQuestion {
    var record: QuestionRecord {
        QuestionRecord(id: id, stem: stem, options: options, correct: correct, chapterID: chapter, page: page,
                       heading: heading, pid: pid, explanation: explanation, evidence: rationales, source: .bank, author: nil,
                       kind: kind ?? "single", pattern: pattern ?? "recall", hint: hint ?? "", conceptID: conceptIds?.first)
    }
}

extension UserQuestion {
    var record: QuestionRecord {
        QuestionRecord(id: QuestionRecord.userID(id), stem: stem, options: options, correct: correct.sorted(),
                       chapterID: chapterID, page: nil, heading: nil, pid: nil, explanation: explanation,
                       evidence: Array(repeating: "", count: 5), source: .mine, author: nil)
    }
}

extension CommunityQuestion {
    var record: QuestionRecord {
        QuestionRecord(id: QuestionRecord.communityID(remoteID), stem: stem, options: options, correct: correct.sorted(),
                       chapterID: chapterID, page: nil, heading: nil, pid: nil, explanation: explanation,
                       evidence: Array(repeating: "", count: 5), source: .community, author: author)
    }
}

/// Resolves question ids from any source. Created per screen with the current model context.
@MainActor
struct QuestionResolver {
    let content: ContentStore
    let context: ModelContext

    func record(_ id: String) -> QuestionRecord? {
        if id.hasPrefix("u-"), let uuid = UUID(uuidString: String(id.dropFirst(2))) {
            var d = FetchDescriptor<UserQuestion>(predicate: #Predicate { $0.id == uuid })
            d.fetchLimit = 1
            return (try? context.fetch(d))?.first.map(\.record)
        }
        if id.hasPrefix("c-"), let remote = Int(id.dropFirst(2)) {
            var d = FetchDescriptor<CommunityQuestion>(predicate: #Predicate { $0.remoteID == remote })
            d.fetchLimit = 1
            return (try? context.fetch(d))?.first.map(\.record)
        }
        return content.questions[id]?.record
    }

    /// Resolves many ids at once (one fetch per source instead of one per question).
    func records(_ ids: [String]) -> [String: QuestionRecord] {
        var out: [String: QuestionRecord] = [:]
        let wanted = Set(ids)
        for id in wanted { if let q = content.questions[id] { out[id] = q.record } }
        if wanted.contains(where: { $0.hasPrefix("u-") }) {
            for q in (try? context.fetch(FetchDescriptor<UserQuestion>())) ?? [] where wanted.contains(QuestionRecord.userID(q.id)) {
                out[QuestionRecord.userID(q.id)] = q.record
            }
        }
        if wanted.contains(where: { $0.hasPrefix("c-") }) {
            for q in (try? context.fetch(FetchDescriptor<CommunityQuestion>())) ?? []
            where wanted.contains(QuestionRecord.communityID(q.remoteID)) {
                out[QuestionRecord.communityID(q.remoteID)] = q.record
            }
        }
        return out
    }
}
