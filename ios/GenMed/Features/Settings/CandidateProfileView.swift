import SwiftUI

/// Lightweight 3-step Candidate Profile wizard (Stage · Daily Goal · Covered Chapters).
/// Used once after onboarding disclaimer (skippable) and anytime from Setări › Profil de candidat.
struct CandidateProfileView: View {
    var onboarding: Bool = false
    var onComplete: (() -> Void)? = nil

    @Environment(ContentStore.self) private var content
    @Environment(CandidateProfileStore.self) private var profile
    @Environment(\.dismiss) private var dismiss

    @State private var step = 1
    @State private var stage: CandidateStage = .recapitulare
    @State private var dailyGoal: Int = DailyGoal.defaultTarget
    @State private var goalTouched = false
    @State private var covered: Set<String> = []
    @State private var search = ""

    private let goalPresets = [20, 30, 50, 75, 100, 150]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                headerBar
                switch step {
                case 1: stageStep
                case 2: goalStep
                default: chaptersStep
                }
            }
            .padding(16)
            .readableColumn(ReadableWidth.reading)
        }
        .screenBackground()
        .navigationTitle(onboarding ? "" : "Profil de candidat")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            stage = profile.stage
            dailyGoal = profile.dailyGoal
            covered = profile.coveredChapters
            goalTouched = !onboarding
        }
    }

    @ViewBuilder
    private var headerBar: some View {
        if onboarding {
            HStack(spacing: 12) {
                LogoMark(size: 40)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Pasul \(step) din 3 · Profil candidat").font(.caption).foregroundStyle(Theme.textSecondary)
                    Text(step == 1 ? "Unde ești cu pregătirea?" : step == 2 ? "Câte grile vrei pe zi?" : "Ce capitole ai parcurs deja?")
                        .font(.rounded(.headline))
                }
                Spacer()
                Button("Sari peste") {
                    profile.skipOnboarding()
                    onComplete?()
                }
                .font(.footnote.weight(.medium))
                .foregroundStyle(Theme.accent)
            }
        } else {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    stepChip(1, "1. \(stage.label)")
                    stepChip(2, "2. \(dailyGoal) grile/zi")
                    stepChip(3, "3. \(covered.isEmpty ? "Toate capitolele" : "\(covered.count) capitole")")
                }
            }
        }
    }

    private func stepChip(_ n: Int, _ label: String) -> some View {
        let active = step == n
        return Button(label) { step = n }
            .font(.caption.weight(active ? .semibold : .regular))
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background(active ? Theme.accent.opacity(0.14) : Theme.surface, in: Capsule())
            .overlay(Capsule().stroke(active ? Theme.accent : Theme.border, lineWidth: 1))
            .foregroundStyle(active ? Theme.accent : Theme.textSecondary)
            .buttonStyle(.plain)
    }

    private var stageStep: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Personalizăm ecranul Acasă pentru etapa ta — toate celelalte funcții rămân accesibile din tab-uri.")
                .font(.footnote).foregroundStyle(Theme.textSecondary)
            ForEach(CandidateStage.allCases) { st in
                let selected = stage == st
                Button {
                    Haptics.selection()
                    stage = st
                    if !goalTouched { dailyGoal = st.recommendedGoal }
                } label: {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(st.label).font(.rounded(.headline)).foregroundStyle(Theme.textPrimary)
                            Spacer()
                            Pill(text: "\(st.recommendedGoal) grile/zi", tint: selected ? Theme.accent : Theme.textSecondary)
                        }
                        Text(st.shortDesc).font(.footnote).foregroundStyle(Theme.textSecondary)
                    }
                    .padding(14)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(
                        selected ? Theme.accent.opacity(0.08) : Theme.surface,
                        in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous)
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous)
                            .stroke(selected ? Theme.accent : Theme.border, lineWidth: selected ? 2 : 1)
                    )
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("profile.stage.\(st.rawValue)")
            }
            Button("Continuă") { step = 2 }
                .buttonStyle(.primary)
                .padding(.top, 4)
        }
    }

    private var goalStep: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Pentru „\(stage.label)” recomandăm \(stage.recommendedGoal) grile/zi, dar poți alege orice ritm sustenabil.")
                .font(.footnote).foregroundStyle(Theme.textSecondary)
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Text("Obiectiv zilnic").font(.rounded(.headline))
                    Spacer()
                    TextField("Grile", value: Binding(
                        get: { dailyGoal },
                        set: { goalTouched = true; dailyGoal = max(10, min(300, $0)) }
                    ), format: .number)
                    .keyboardType(.numberPad)
                    .multilineTextAlignment(.trailing)
                    .frame(width: 60)
                    .font(.rounded(.headline))
                    Stepper("", value: Binding(
                        get: { dailyGoal },
                        set: { goalTouched = true; dailyGoal = $0 }
                    ), in: 10...300, step: 10).labelsHidden()
                }
                FlowLayout(spacing: 8, lineSpacing: 8) {
                    ForEach(goalPresets, id: \.self) { n in
                        Button("\(n) grile") {
                            goalTouched = true
                            dailyGoal = n
                            Haptics.selection()
                        }
                        .font(.caption.weight(dailyGoal == n ? .bold : .medium))
                        .padding(.horizontal, 12)
                        .padding(.vertical, 7)
                        .background(dailyGoal == n ? Theme.accent.opacity(0.15) : Theme.surfaceMuted, in: Capsule())
                        .foregroundStyle(dailyGoal == n ? Theme.accent : Theme.textSecondary)
                        .buttonStyle(.plain)
                    }
                }
            }
            .surface()

            HStack(spacing: 10) {
                Button("Înapoi") { step = 1 }.buttonStyle(.secondary)
                Button("Continuă") { step = 3 }.buttonStyle(.primary)
            }
        }
    }

    private var chaptersStep: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(covered.isEmpty
                 ? "Opțional: bifează capitolele pe care le-ai citit deja. Dacă nu bifezi nimic, intră toate cele \(content.chapters.count) de capitole."
                 : "\(DateFormatting.count(covered.count, "capitol bifat", "capitole bifate")) — testele noi vor porni pre-filtrate pe ele.")
                .font(.footnote).foregroundStyle(Theme.textSecondary)

            TextField("Filtrează capitolele…", text: $search)
                .textFieldStyle(.roundedBorder)

            HStack(spacing: 10) {
                Button("Înapoi") { step = 2 }.buttonStyle(.secondary)
                Button(onboarding ? "Salvează și intră" : "Salvează profilul") { saveAndFinish() }
                    .buttonStyle(.primary)
            }

            ForEach(content.books) { book in
                let chs = content.chapters(inBook: book.id).filter {
                    search.trimmingCharacters(in: .whitespaces).isEmpty || TextTools.matches($0.title, query: search)
                }
                if !chs.isEmpty {
                    let allSelected = chs.allSatisfy { covered.contains($0.id) }
                    HStack {
                        Text(book.title).font(.rounded(.subheadline)).foregroundStyle(Theme.textSecondary)
                        Spacer()
                        Button(allSelected ? "Niciunul" : "Toate") {
                            if allSelected { chs.forEach { covered.remove($0.id) } }
                            else { chs.forEach { covered.insert($0.id) } }
                        }
                        .font(.caption.weight(.semibold))
                    }
                    .padding(.top, 4)

                    VStack(spacing: 0) {
                        ForEach(chs) { ch in
                            Button {
                                Haptics.selection()
                                if covered.contains(ch.id) { covered.remove(ch.id) } else { covered.insert(ch.id) }
                            } label: {
                                HStack {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(ch.title).font(.subheadline).foregroundStyle(Theme.textPrimary).multilineTextAlignment(.leading)
                                        Text("p. \(ch.pageFrom)–\(ch.pageTo) · \(ch.questionCount) grile").font(.caption).foregroundStyle(Theme.textSecondary)
                                    }
                                    Spacer()
                                    if covered.contains(ch.id) {
                                        Image(systemName: "checkmark.circle.fill").foregroundStyle(Theme.accent)
                                    } else {
                                        Image(systemName: "circle").foregroundStyle(Theme.border)
                                    }
                                }
                                .padding(.vertical, 9)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            if ch.id != chs.last?.id { Divider() }
                        }
                    }
                    .surface(padding: 12)
                }
            }
        }
    }

    private func saveAndFinish() {
        profile.save(stage: stage, dailyGoal: dailyGoal, coveredChapters: covered)
        if let onComplete {
            onComplete()
        } else {
            dismiss()
        }
    }
}
