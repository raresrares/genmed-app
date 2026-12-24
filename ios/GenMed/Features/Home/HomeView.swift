import SwiftData
import SwiftUI

/// Dashboard: streak, quick resume, quick starts and the three manuals as specialties.
struct HomeView: View {
    @Environment(ContentStore.self) private var content
    @Environment(CommunityService.self) private var community
    @Environment(StoreKitManager.self) private var storeKit
    @Environment(\.modelContext) private var context
    @Query(filter: #Predicate<TestSession> { $0.finishedAt == nil }, sort: \TestSession.createdAt, order: .reverse)
    private var unfinished: [TestSession]
    @AppStorage(DailyGoal.storageKey) private var dailyGoalTarget = DailyGoal.defaultTarget
    @State private var stats = ProgressStats()
    @State private var dna = MistakeDNA.Summary(totalWrong: 0, cmOverSelect: 0, cmUnderSelect: 0, negationTraps: 0, numericTraps: 0, topWeakChapters: [])
    @Environment(\.horizontalSizeClass) private var sizeClass

    private var quickColumns: [GridItem] {
        sizeClass == .regular ? Array(repeating: GridItem(.flexible(), spacing: 10), count: 3)
                              : [GridItem(.adaptive(minimum: 160), spacing: 10)]
    }

    private var statColumns: [GridItem] {
        Array(repeating: GridItem(.flexible(), spacing: 10), count: sizeClass == .regular ? 4 : 2)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                header
                examCountdownCard
                if let test = unfinished.first { resumeCard(test) }
                quickStart
                if dna.totalWrong >= 3 { mistakeDNACard }
                specialties
                overview
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
            .readableColumn()
        }
        .screenBackground()
        .navigationTitle("genMed")
        .onAppear { refresh() }
        .refreshable { refresh() }
    }

    private func refresh() {
        stats = ProgressStats.compute(context: context, content: content)
        let allAnswers = (try? context.fetch(FetchDescriptor<Answer>())) ?? []
        let samples = allAnswers.map { MistakeDNA.AnswerSample(qid: $0.qid, selected: $0.selected, exact: $0.exact) }
        let recs = QuestionResolver(content: content, context: context).records(Array(Set(allAnswers.map(\.qid))))
        dna = MistakeDNA.analyze(answers: samples, records: recs, topLimit: 3)
    }

    private var examCountdownCard: some View {
        let days = ExamCountdown.daysLeft()
        let goal = DailyGoal.progress(answeredToday: stats.answeredToday, target: dailyGoalTarget)
        let isPro = storeKit.isPro || community.isProOnServer
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                Pill(text: "\(days) zile până la Rezidențiat", tint: Theme.terracotta)
                Spacer()
                if isPro {
                    Pill(text: "genMed Pro ✓", tint: Theme.success)
                } else {
                    NavigationLink { UpgradeView() } label: {
                        Pill(text: "genMed Pro →", tint: Theme.accent)
                    }
                    .buttonStyle(.plain)
                }
            }
            Text(goal.reached
                 ? "Obiectiv zilnic atins (\(goal.answered)/\(goal.target) grile) ✓"
                 : "Obiectiv azi: \(goal.answered) / \(goal.target) grile")
                .font(.footnote)
                .foregroundStyle(Theme.textSecondary)
            MeterBar(fraction: goal.fraction)
        }
        .surface()
        .accessibilityIdentifier("home.countdownCard")
    }

    private var mistakeDNACard: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("ADN-ul greșelilor tale").font(.rounded(.headline))
            FlowLayout(spacing: 6, lineSpacing: 6) {
                if dna.cmOverSelect > 0 { Pill(text: "Over-selection CM: \(dna.cmOverSelect)", tint: Theme.terracotta) }
                if dna.cmUnderSelect > 0 { Pill(text: "Under-selection CM: \(dna.cmUnderSelect)", tint: Theme.terracotta) }
                if dna.negationTraps > 0 { Pill(text: "Capcane negație: \(dna.negationTraps)", tint: Theme.danger) }
                if dna.numericTraps > 0 { Pill(text: "Praguri/cifre: \(dna.numericTraps)", tint: Theme.accent) }
            }
            if !dna.topWeakChapters.isEmpty {
                let topText = dna.topWeakChapters
                    .map { "\(content.chapterInfo($0.chapterID)?.title ?? $0.chapterID) (\($0.misses) greșite)" }
                    .joined(separator: " · ")
                Text("Top ROI de recapitulat: \(topText)")
                    .font(.footnote)
                    .foregroundStyle(Theme.textSecondary)
            }
        }
        .surface()
        .accessibilityIdentifier("home.mistakeDNA")
    }

    private var header: some View {
        HStack(alignment: .center, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text(greeting).font(.rounded(.title2, weight: .bold)).foregroundStyle(Theme.textPrimary)
                Text(stats.answeredToday > 0 ? "Azi: " + DateFormatting.count(stats.answeredToday, "grilă rezolvată", "grile rezolvate") : "Nicio grilă rezolvată azi încă")
                    .font(.subheadline).foregroundStyle(Theme.textSecondary)
            }
            Spacer()
            VStack(spacing: 2) {
                Image(systemName: "flame.fill").font(.title2).foregroundStyle(Theme.terracotta)
                Text("\(stats.streak)").font(.rounded(.title3, weight: .bold)).foregroundStyle(Theme.textPrimary)
                Text(stats.streak == 1 ? "zi" : "zile").font(.caption2).foregroundStyle(Theme.textSecondary)
            }
            .padding(10)
            .background(Theme.terracotta.opacity(0.1), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Serie de studiu: \(stats.streak) zile consecutive")
        }
        .padding(.top, 4)
    }

    private var greeting: String {
        switch Calendar.current.component(.hour, from: .now) {
        case 5..<12: "Bună dimineața"
        case 12..<18: "Bună ziua"
        default: "Bună seara"
        }
    }

    private func resumeCard(_ test: TestSession) -> some View {
        NavigationLink(value: Route.test(test.id)) {
            HStack(spacing: 12) {
                Image(systemName: "play.circle.fill").font(.largeTitle).foregroundStyle(Theme.accent)
                VStack(alignment: .leading, spacing: 3) {
                    Text("Continuă: \(test.title)").font(.rounded(.headline)).foregroundStyle(Theme.textPrimary)
                    Text("\(test.answers.count) din \(test.items.count) răspunsuri · \(DateFormatting.relative(test.createdAt))")
                        .font(.subheadline).foregroundStyle(Theme.textSecondary)
                    MeterBar(fraction: Double(test.answers.count) / Double(max(test.items.count, 1)))
                        .padding(.top, 4)
                }
            }
            .surface()
        }
        .buttonStyle(.plain)
    }

    private var quickStart: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionTitle(text: "Începe")
            LazyVGrid(columns: quickColumns, spacing: 10) {
                quick("Simulare 950p", "50 CS + 150 CM, 4 ore", "timer", .setup(.exam, chapter: nil))
                quick("Grile de reluat", stats.wrongDue > 0 ? "\(stats.wrongDue) de reluat azi" : "Nimic de reluat azi",
                      "arrow.counterclockwise", .setup(.wrong, chapter: nil), badge: stats.wrongDue > 0)
                quick("Antrenament", "Corectură + UAsk AI", "bolt", .setup(.practice, chapter: nil))
                quick("Cu cartea", "Grile strict pe pagini reale", "book.pages", .setup(.pages, chapter: nil))
                quick("Cifre & Tabele", "Praguri, doze și scoruri", "bolt.fill", .cutoffs(chapter: nil))
                quick("UAsk AI", "Citări pe pagină din manuale", "sparkles", .assistant(chapter: nil))
                quick("Active recall", "Scrie din memorie", "brain.head.profile", .recall(chapter: nil))
                quick("Flashcarduri", stats.cardsDue > 0 ? DateFormatting.count(stats.cardsDue, "card", "carduri") + " de repetat" : "Niciun card scadent",
                      "rectangle.on.rectangle.angled", .study(deck: nil), badge: stats.cardsDue > 0)
            }
        }
    }

    private func quick(_ title: String, _ subtitle: String, _ icon: String, _ route: Route, badge: Bool = false) -> some View {
        NavigationLink(value: route) {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Image(systemName: icon).font(.title3).foregroundStyle(Theme.accent)
                    Spacer()
                    if badge { Circle().fill(Theme.terracotta).frame(width: 8, height: 8).accessibilityHidden(true) }
                }
                Text(title).font(.rounded(.headline)).foregroundStyle(Theme.textPrimary)
                Text(subtitle).font(.footnote).foregroundStyle(Theme.textSecondary).lineLimit(2, reservesSpace: true)
            }
            .frame(maxHeight: .infinity, alignment: .topLeading)
            .surface(padding: 12)
            .accessibilityElement(children: .combine)
        }
        .buttonStyle(.plain)
    }

    private var specialties: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionTitle(text: "Specialități")
            ForEach(content.books) { book in
                let chapters = content.chapters(inBook: book.id)
                let total = chapters.reduce(0) { $0 + $1.questionCount }
                let seen = chapters.reduce(0) { $0 + (stats.perChapter[$1.id]?.seen ?? 0) }
                NavigationLink(value: Route.book(book.id)) {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(book.field).font(.rounded(.headline)).foregroundStyle(Theme.textPrimary)
                                Text("\(book.short) · \(chapters.count) capitole · \(total) grile")
                                    .font(.footnote).foregroundStyle(Theme.textSecondary)
                            }
                            Spacer()
                            Text(percent(seen, total)).font(.rounded(.subheadline)).foregroundStyle(Theme.accent)
                        }
                        MeterBar(fraction: Double(seen) / Double(max(total, 1)))
                    }
                    .surface()
                }
                .buttonStyle(.plain)
                .accessibilityHint("\(seen) din \(total) grile rezolvate")
            }
        }
    }

    private var overview: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionTitle(text: "Progres")
            LazyVGrid(columns: statColumns, spacing: 10) {
                StatTile(value: "\(stats.distinctQuestions)", label: "grile rezolvate din \(content.questions.count.formatted(.number.locale(DateFormatting.locale))) (\(percent(stats.distinctQuestions, content.questions.count)))",
                         systemImage: "checkmark.circle")
                StatTile(value: percent(stats.exactAnswers, stats.totalAnswers), label: "răspunsuri complet corecte",
                         systemImage: "target")
                StatTile(value: "\(stats.wrongTracked)", label: "grile greșite în repetare", systemImage: "arrow.counterclockwise",
                         tint: Theme.terracotta)
                StatTile(value: "\(stats.cardsDue)", label: "flashcarduri de repetat azi", systemImage: "rectangle.on.rectangle")
            }
        }
    }

    private func percent(_ a: Int, _ b: Int) -> String { DateFormatting.percent(a, of: b) }
}

/// Chapters of one manual with per-chapter progress.
struct BookChaptersView: View {
    let bookID: String
    @Environment(ContentStore.self) private var content
    @Environment(\.modelContext) private var context
    @State private var stats = ProgressStats()

    var body: some View {
        List {
            ForEach(content.chapters(inBook: bookID)) { ch in
                NavigationLink(value: Route.chapter(ch.id)) {
                    ChapterRow(chapter: ch, progress: stats.perChapter[ch.id])
                }
            }
        }
        .readableColumn()
        .screenBackground()
        .navigationTitle(content.book(bookID)?.field ?? "")
        .onAppear { stats = ProgressStats.compute(context: context, content: content) }
    }
}

struct ChapterRow: View {
    let chapter: ChapterInfo
    var progress: ProgressStats.ChapterProgress?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(chapter.title).font(.rounded(.body, weight: .medium)).foregroundStyle(Theme.textPrimary)
            HStack(spacing: 8) {
                Text("\(chapter.questionCount) grile").font(.footnote).foregroundStyle(Theme.textSecondary)
                if let progress, progress.seen > 0 {
                    Text("· \(progress.seen) rezolvate, \(Int((progress.fractionRight * 100).rounded()))% corecte")
                        .font(.footnote).foregroundStyle(Theme.textSecondary)
                }
                if chapter.hasSummary { Image(systemName: "sparkles").font(.caption).foregroundStyle(Theme.textSecondary)
                    .accessibilityLabel("are rezumat") }
            }
            if let progress, progress.seen > 0 {
                MeterBar(fraction: Double(progress.seen) / Double(max(chapter.questionCount, 1)))
            }
        }
        .padding(.vertical, 2)
    }
}
