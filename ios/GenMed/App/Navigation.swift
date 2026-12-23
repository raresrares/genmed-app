import Observation
import SwiftUI

/// Every screen reachable by navigation. Tabs share the same destinations.
enum Route: Hashable {
    case book(String)
    case chapter(String)
    case summary(String)
    case mindmap(String)
    case companion(chapter: String, from: Int, to: Int)
    case cutoffs(chapter: String?)
    case assistant(chapter: String?)
    case recall(chapter: String?)
    case cloze(chapter: String?)
    case setup(TestMode, chapter: String?)
    case test(UUID)
    case results(UUID)
    case history
    case deck(UUID)
    /// Review due cards of one deck, or of all decks when nil.
    case study(deck: UUID?)
    case notes
    case myQuestions
    case community
    case sources
}

/// Navigation path of one tab, so screens can push programmatically (e.g. a new test after setup).
@MainActor
@Observable
final class Router {
    var path: [Route] = []

    func push(_ route: Route) { path.append(route) }

    /// Replaces the top screen (test runner -> results) so Back does not return to a finished test.
    func replaceTop(with route: Route) {
        if !path.isEmpty { path.removeLast() }
        path.append(route)
    }
}

struct RouteDestination: View {
    let route: Route

    var body: some View {
        switch route {
        case .book(let id): BookChaptersView(bookID: id)
        case .chapter(let id): ChapterHubView(chapterID: id)
        case .summary(let id): ChapterSummaryView(chapterID: id)
        case .mindmap(let id): MindmapView(chapterID: id)
        case .companion(let id, let from, let to): BookCompanionView(chapterID: id, pageFrom: from, pageTo: to)
        case .cutoffs(let id): CutoffsTrainerView(initialChapter: id)
        case .assistant(let id): AssistantView(initialChapter: id)
        case .recall(let id): RecallView(initialChapter: id)
        case .cloze(let id): ClozeView(initialChapter: id)
        case .setup(let mode, let chapter): TestSetupView(mode: mode, presetChapter: chapter)
        case .test(let id): TestRunnerView(testID: id)
        case .results(let id): TestResultsView(testID: id)
        case .history: HistoryView()
        case .deck(let id): DeckDetailView(deckID: id)
        case .study(let id): CardStudyView(deckID: id)
        case .notes: NotesView()
        case .myQuestions: MyQuestionsView()
        case .community: CommunityView()
        case .sources: SourcesView()
        }
    }
}

/// A NavigationStack bound to its own router, with all destinations registered.
struct RoutedStack<Root: View>: View {
    @State private var router = Router()
    @ViewBuilder let root: () -> Root

    var body: some View {
        NavigationStack(path: $router.path) {
            root()
                .navigationDestination(for: Route.self) { RouteDestination(route: $0) }
        }
        .environment(router)
    }
}

struct MainTabView: View {
    var body: some View {
        TabView {
            RoutedStack { HomeView() }
                .tabItem { Label("Acasă", systemImage: "house") }
            RoutedStack { TestsHubView() }
                .tabItem { Label("Grile", systemImage: "checklist") }
            RoutedStack { StudyHubView() }
                .tabItem { Label("Studiu", systemImage: "book") }
            RoutedStack { DecksView() }
                .tabItem { Label("Flashcarduri", systemImage: "rectangle.on.rectangle.angled") }
            RoutedStack { SettingsView() }
                .tabItem { Label("Setări", systemImage: "gearshape") }
        }
    }
}
