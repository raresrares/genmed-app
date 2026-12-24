import Foundation
import Observation

/// Three concise preparation stages for Romanian Rezidențiat candidates (mirrors web `CANDIDATE_STAGES`).
enum CandidateStage: String, CaseIterable, Identifiable, Sendable {
    case primaTrecere = "prima_trecere"
    case recapitulare = "recapitulare"
    case sprintFinal = "sprint_final"

    var id: String { rawValue }

    var label: String {
        switch self {
        case .primaTrecere: "Prima trecere"
        case .recapitulare: "Recapitulare"
        case .sprintFinal: "Sprint final"
        }
    }

    var shortDesc: String {
        switch self {
        case .primaTrecere: "Citesc manualele prima oară, capitol cu capitol."
        case .recapitulare: "Am parcurs o parte din materie și fac grile constant."
        case .sprintFinal: "Recapitulez intensiv și dau simulări complete de 950p."
        }
    }

    var recommendedGoal: Int {
        switch self {
        case .primaTrecere: 30
        case .recapitulare: 50
        case .sprintFinal: 100
        }
    }
}

struct CandidateProfileData: Equatable, Sendable {
    var stage: CandidateStage = .recapitulare
    var dailyGoal: Int = DailyGoal.defaultTarget
    var coveredChapters: Set<String> = []
    var completed: Bool = false
}

/// Pure, unit-tested planner tailoring Home CTA + 4 quick tiles to the student's stage without hiding any tab features.
enum CandidateHomePlan {
    struct CTA: Equatable, Sendable {
        let label: String
        let route: Route
    }

    struct Tile: Identifiable, Equatable, Sendable {
        let id: String
        let title: String
        let subtitle: String
        let icon: String
        let route: Route
        let badge: Bool
    }

    struct Plan: Equatable, Sendable {
        let stage: CandidateStage
        let primaryCTA: CTA
        let tiles: [Tile]
    }

    static func build(profile: CandidateProfileData, wrongDue: Int = 0, cardsDue: Int = 0) -> Plan {
        switch profile.stage {
        case .primaTrecere:
            let cta: CTA = wrongDue >= 5
                ? CTA(label: "Reia \(DateFormatting.count(wrongDue, "grilă greșită", "grile greșite")) azi", route: .setup(.wrong, chapter: nil))
                : CTA(label: "Test pe paginile citite azi", route: .setup(.pages, chapter: nil))
            return Plan(
                stage: .primaTrecere,
                primaryCTA: cta,
                tiles: [
                    Tile(id: "pages", title: "Cu cartea", subtitle: "Grile strict pe paginile citite azi", icon: "book.pages", route: .setup(.pages, chapter: nil), badge: false),
                    Tile(id: "practice", title: "Antrenament", subtitle: "Exersezi pe loc cu explicații", icon: "bolt", route: .setup(.practice, chapter: nil), badge: false),
                    Tile(id: "cutoffs", title: "Cifre & Tabele", subtitle: "Praguri clinice din manuale", icon: "bolt.fill", route: .cutoffs(chapter: nil), badge: false),
                    Tile(id: "ai", title: "UAsk AI", subtitle: "Întreabă sau caută în manuale", icon: "sparkles", route: .assistant(chapter: nil), badge: false),
                ]
            )

        case .sprintFinal:
            let cta: CTA = wrongDue >= 10
                ? CTA(label: "Curăță \(DateFormatting.count(wrongDue, "grilă greșită", "grile greșite")) azi", route: .setup(.wrong, chapter: nil))
                : CTA(label: "Începe o simulare 950p", route: .setup(.exam, chapter: nil))
            return Plan(
                stage: .sprintFinal,
                primaryCTA: cta,
                tiles: [
                    Tile(id: "exam", title: "Simulare 950p", subtitle: "200 grile, 4 ore, proiecție centre", icon: "timer", route: .setup(.exam, chapter: nil), badge: false),
                    Tile(id: "wrong", title: "Repetă greșelile", subtitle: wrongDue > 0 ? "\(wrongDue) de reluat azi" : "Nimic restant azi", icon: "arrow.counterclockwise", route: .setup(.wrong, chapter: nil), badge: wrongDue > 0),
                    Tile(id: "cutoffs", title: "Cifre & Tabele", subtitle: "Drill rapid de praguri și doze", icon: "bolt.fill", route: .cutoffs(chapter: nil), badge: false),
                    Tile(id: "cards", title: "Flashcarduri", subtitle: cardsDue > 0 ? DateFormatting.count(cardsDue, "card", "carduri") + " azi" : "Repetiție spațiată SM-2", icon: "rectangle.on.rectangle.angled", route: .study(deck: nil), badge: cardsDue > 0),
                ]
            )

        case .recapitulare:
            let practiceLabel = profile.coveredChapters.isEmpty
                ? "Începe un antrenament rapid"
                : "Antrenament (\(DateFormatting.count(profile.coveredChapters.count, "capitol parcurs", "capitole parcurse")))"
            let cta: CTA = wrongDue > 0
                ? CTA(label: "Reia \(DateFormatting.count(wrongDue, "grilă greșită", "grile greșite")) azi", route: .setup(.wrong, chapter: nil))
                : CTA(label: practiceLabel, route: .setup(.practice, chapter: nil))
            return Plan(
                stage: .recapitulare,
                primaryCTA: cta,
                tiles: [
                    Tile(id: "practice", title: "Antrenament", subtitle: "Pe capitolele parcurse, cu explicații", icon: "bolt", route: .setup(.practice, chapter: nil), badge: false),
                    Tile(id: "wrong", title: "Repetă greșelile", subtitle: wrongDue > 0 ? "\(wrongDue) de reluat azi" : "Revii la grilele greșite", icon: "arrow.counterclockwise", route: .setup(.wrong, chapter: nil), badge: wrongDue > 0),
                    Tile(id: "cutoffs", title: "Cifre & Tabele", subtitle: "Praguri clinice și scoruri rapide", icon: "bolt.fill", route: .cutoffs(chapter: nil), badge: false),
                    Tile(id: "recall", title: "Active recall", subtitle: "Scrii din memorie ideile cheie", icon: "brain.head.profile", route: .recall(chapter: nil), badge: false),
                ]
            )
        }
    }
}

/// Observable UserDefaults-backed candidate profile shared across RootView, HomeView, TestSetupView, and SettingsView.
@MainActor
@Observable
final class CandidateProfileStore {
    private(set) var stage: CandidateStage
    private(set) var dailyGoal: Int
    private(set) var coveredChapters: Set<String>
    private(set) var completed: Bool

    @ObservationIgnored private let defaults: UserDefaults

    private static let stageKey = "profile.stage"
    private static let coveredKey = "profile.coveredChapters"
    private static let completedKey = "profile.completed"

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        let rawStage = defaults.string(forKey: Self.stageKey) ?? CandidateStage.recapitulare.rawValue
        self.stage = CandidateStage(rawValue: rawStage) ?? .recapitulare
        let storedGoal = defaults.integer(forKey: DailyGoal.storageKey)
        self.dailyGoal = storedGoal > 0 ? max(10, min(300, storedGoal)) : DailyGoal.defaultTarget
        self.coveredChapters = Set(defaults.stringArray(forKey: Self.coveredKey) ?? [])
        self.completed = defaults.bool(forKey: Self.completedKey)
    }

    var data: CandidateProfileData {
        CandidateProfileData(stage: stage, dailyGoal: dailyGoal, coveredChapters: coveredChapters, completed: completed)
    }

    func save(stage: CandidateStage, dailyGoal: Int, coveredChapters: Set<String>) {
        let clamped = max(10, min(300, dailyGoal))
        self.stage = stage
        self.dailyGoal = clamped
        self.coveredChapters = coveredChapters
        self.completed = true
        defaults.set(stage.rawValue, forKey: Self.stageKey)
        defaults.set(clamped, forKey: DailyGoal.storageKey)
        defaults.set(Array(coveredChapters).sorted(), forKey: Self.coveredKey)
        defaults.set(true, forKey: Self.completedKey)
    }

    func setDailyGoal(_ value: Int) {
        let clamped = max(10, min(300, value))
        self.dailyGoal = clamped
        defaults.set(clamped, forKey: DailyGoal.storageKey)
    }

    func skipOnboarding() {
        save(stage: .recapitulare, dailyGoal: DailyGoal.defaultTarget, coveredChapters: [])
    }
}
