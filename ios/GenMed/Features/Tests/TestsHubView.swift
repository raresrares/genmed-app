import SwiftData
import SwiftUI

struct TestsHubView: View {
    @Environment(ContentStore.self) private var content
    @Environment(\.modelContext) private var context
    @Environment(CommunityService.self) private var community
    @Query(sort: \TestSession.createdAt, order: .reverse) private var tests: [TestSession]
    @State private var wrongDue = 0

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                SectionTitle(text: "Teste noi")
                link(.setup(.exam, chapter: nil), "Simulare de examen",
                     "200 de grile din capitolele parcurse, cronometru de 4 ore, punctaj ca la examen.", "timer")
                link(.setup(.practice, chapter: nil), "Antrenament cu corectură imediată",
                     "Vezi răspunsul corect, explicația și citatul din manual după fiecare grilă.", "bolt")
                link(.setup(.wrong, chapter: nil), "Repetă grilele greșite",
                     "Grilele greșite revin după 1, 3 și 7 zile, până le răspunzi corect de 3 ori la rând.",
                     "arrow.counterclockwise", badge: wrongDue > 0 ? "\(wrongDue) azi" : nil)
                link(.setup(.pages, chapter: nil), "Test pe interval de pagini",
                     "Grile strict din paginile citite.", "book.pages")

                SectionTitle(text: "Grilele tale").padding(.top, 10)
                link(.myQuestions, "Grilele mele", "Scrie grile proprii, private sau partajate cu comunitatea.", "square.and.pencil")
                if community.enabled {
                    link(.community, "Comunitate", "Grilele partajate de alți studenți.", "person.2")
                }

                SectionTitle(text: "Istoric", trailing: tests.isEmpty ? nil : tests.count == 1 ? "1 test" : "\(tests.count) teste").padding(.top, 10)
                if tests.isEmpty {
                    Text("Testele pe care le începi apar aici.").font(.subheadline).foregroundStyle(Theme.textSecondary)
                } else {
                    ForEach(tests.prefix(3)) { TestHistoryRow(test: $0) }
                    NavigationLink(value: Route.history) {
                        Text("Tot istoricul").font(.rounded(.subheadline)).frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.secondary)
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
