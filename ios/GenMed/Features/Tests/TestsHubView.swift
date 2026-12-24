import SwiftData
import SwiftUI

struct TestsHubView: View {
    enum Tab: String, CaseIterable, Identifiable {
        case nou = "Test nou"
        case istoric = "Istoric"
        case proprii = "Proprii"
        var id: String { rawValue }
    }

    @Environment(ContentStore.self) private var content
    @Environment(\.modelContext) private var context
    @Environment(CommunityService.self) private var community
    @Query(sort: \TestSession.createdAt, order: .reverse) private var tests: [TestSession]
    @State private var selectedTab: Tab = .nou
    @State private var wrongDue = 0

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Picker("Secțiuni Grile", selection: $selectedTab) {
                    ForEach(Tab.allCases) { Text($0.rawValue).tag($0) }
                }
                .pickerStyle(.segmented)

                switch selectedTab {
                case .nou:
                    link(.setup(.practice, chapter: nil), "Antrenament",
                         "Vezi răspunsul și explicația după fiecare grilă.", "bolt")
                    link(.setup(.exam, chapter: nil), "Simulare examen",
                         "200 grile, 4 ore, punctaj ca la Rezidențiat.", "timer")
                    link(.setup(.wrong, chapter: nil), "Repetă greșelile",
                         "Reiei grilele greșite la 1, 3 și 7 zile.",
                         "arrow.counterclockwise", badge: wrongDue > 0 ? "\(wrongDue) azi" : nil)
                    link(.setup(.pages, chapter: nil), "Test pe pagini",
                         "Grile strict din paginile citite azi.", "book.pages")

                case .istoric:
                    if tests.isEmpty {
                        ContentUnavailableView("Niciun test încă", systemImage: "list.bullet.clipboard",
                                               description: Text("Începe un antrenament sau o simulare din „Test nou”."))
                            .padding(.top, 24)
                    } else {
                        ForEach(tests.prefix(8)) { TestHistoryRow(test: $0) }
                        if tests.count > 8 {
                            NavigationLink(value: Route.history) {
                                Text("Vezi toate cele \(tests.count) teste").font(.rounded(.subheadline)).frame(maxWidth: .infinity)
                            }
                            .buttonStyle(.secondary)
                        }
                    }

                case .proprii:
                    link(.myQuestions, "Grile create de mine", "Scrie propriile tale grile CS/CM pentru recapitulare.", "square.and.pencil")
                    if community.enabled {
                        link(.community, "Grile din comunitate", "Grile partajate de colegi.", "person.2")
                    }
                }
            }
            .padding(16)
            .readableColumn()
        }
        .screenBackground()
        .navigationTitle("Grile")
        .onAppear {
            wrongDue = WrongReview.dueQueue(from: context.answerHistory(), now: .now)
                .filter { QuestionResolver(content: content, context: context).record($0) != nil }.count
        }
    }

    private func link(_ route: Route, _ title: String, _ subtitle: String, _ icon: String, badge: String? = nil) -> some View {
        NavigationLink(value: route) { FeatureTile(title: title, subtitle: subtitle, systemImage: icon, badge: badge) }
            .buttonStyle(.plain)
    }
}

struct TestHistoryRow: View {
    let test: TestSession

    var body: some View {
        NavigationLink(value: test.isFinished ? Route.results(test.id) : Route.test(test.id)) {
            HStack(spacing: 12) {
                Image(systemName: test.mode.systemImage).foregroundStyle(Theme.accent).frame(width: 24)
                VStack(alignment: .leading, spacing: 3) {
                    Text(test.title).font(.rounded(.headline)).foregroundStyle(Theme.textPrimary)
                    Text("\(test.items.count) grile · \(DateFormatting.short(test.createdAt))")
                        .font(.footnote).foregroundStyle(Theme.textSecondary)
                }
                Spacer()
                if let score = test.score, let max = test.maxScore, max > 0 {
                    Text("\(Int((100 * score / max).rounded()))%").font(.rounded(.headline)).foregroundStyle(Theme.textPrimary)
                } else {
                    Pill(text: "În curs", tint: Theme.terracotta)
                }
            }
            .surface(padding: 12)
        }
        .buttonStyle(.plain)
    }
}

struct HistoryView: View {
    @Environment(\.modelContext) private var context
    @Query(sort: \TestSession.createdAt, order: .reverse) private var tests: [TestSession]

    var body: some View {
        List {
            ForEach(tests) { test in
                TestHistoryRow(test: test)
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
                    .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 4, trailing: 16))
            }
            .onDelete { offsets in
                for i in offsets { context.delete(tests[i]) }
                context.saveOrLog("delete tests")
            }
        }
        .listStyle(.plain)
        .overlay {
            if tests.isEmpty {
                ContentUnavailableView("Niciun test încă", systemImage: "list.bullet.clipboard",
                                       description: Text("Începe o simulare sau un antrenament din tabul Grile."))
            }
        }
        .readableColumn()
        .screenBackground()
        .navigationTitle("Istoric teste")
        .toolbar { if !tests.isEmpty { EditButton() } }
    }
}
