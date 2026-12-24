import SwiftUI

/// Native iOS StoreKit 2 paywall for genMed Pro (Season Pass + Monthly subscription).
struct UpgradeView: View {
    @Environment(StoreKitManager.self) private var storeKit
    @Environment(CommunityService.self) private var community
    @State private var selectedID = StoreKitProductID.season
    @State private var serverPricing: API.PricingInfo?

    private var isPro: Bool { storeKit.isPro || community.isProOnServer }
    private var daysLeft: Int { serverPricing?.days_left ?? ExamCountdown.daysLeft() }
    private var examDate: String { serverPricing?.exam_date ?? ExamCountdown.defaultExamDate }

    private let features: [(String, String, String)] = [
        ("Toate cele 39 de capitole (12.310+ grile)", "2 preview", "Toate 39"),
        ("Simulări oficiale 950p & proiecție centre", "Nelimitat", "Nelimitat"),
        ("Book-Companion pe paginile tipărite", "Preview", "Complet"),
        ("UAsk AI cu citare exactă pe pagină", "5 / zi", "80 / zi"),
        ("Cloud Sync Web ↔ iPhone / iPad", "Inclus", "Inclus"),
    ]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                heroCard
                if isPro { activeProBanner } else { planCards }
                featureList
                if !isPro { purchaseFooter }
                legalLinks
            }
            .padding(16)
            .readableColumn(ReadableWidth.reading)
        }
        .screenBackground()
        .navigationTitle("genMed Pro")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            await storeKit.loadProducts()
            serverPricing = try? await community.fetchPricing()
        }
    }

    private var heroCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Pill(text: "\(daysLeft) zile până la Rezidențiat", tint: Theme.terracotta)
                Pill(text: examDate, tint: Theme.textSecondary)
            }
            Text("Deblochează toate cele 39 de capitole și UAsk AI")
                .font(.rounded(.title3, weight: .bold))
                .foregroundStyle(Theme.textPrimary)
            Text("Pregătire completă pe bibliografia oficială (Kumar, Lawrence, Sinopsis) cu trimitere la pagina tipărită și sincronizare Web ↔ iOS.")
                .font(.subheadline)
                .foregroundStyle(Theme.textSecondary)
        }
        .surface()
    }

    private var activeProBanner: some View {
        HStack(spacing: 12) {
            Image(systemName: "checkmark.seal.fill")
                .font(.title)
                .foregroundStyle(Theme.success)
            VStack(alignment: .leading, spacing: 4) {
                Text("genMed Pro este activ")
                    .font(.rounded(.headline))
                Text(storeKit.isPro ? storeKit.activeTierLabel : "Activ prin contul genMed (\(community.entitlement?.tier ?? "Pro"))")
                    .font(.footnote)
                    .foregroundStyle(Theme.textSecondary)
            }
            Spacer()
        }
        .surface()
        .accessibilityIdentifier("upgrade.activeBanner")
    }

    private var planCards: some View {
        VStack(spacing: 10) {
            let seasonProduct = storeKit.products.first { $0.id == StoreKitProductID.season }
            let monthlyProduct = storeKit.products.first { $0.id == StoreKitProductID.monthly }

            planButton(
                id: StoreKitProductID.season,
                title: seasonProduct?.displayName ?? "Season Pass (până la examen)",
                price: seasonProduct?.displayPrice ?? "\(serverPricing?.season_ron ?? 349) RON",
                subtitle: "Plată unică · acces nelimitat până la examen, fără reînnoire automată.",
                badge: "Recomandat"
            )
            planButton(
                id: StoreKitProductID.monthly,
                title: monthlyProduct?.displayName ?? "Abonament Lunar",
                price: monthlyProduct?.displayPrice ?? "\(serverPricing?.monthly_ron ?? 59) RON / lună",
                subtitle: "Reînnoire lunară flexibilă prin Apple ID · poți anula oricând din Setări iOS.",
                badge: nil
            )
        }
    }

    private func planButton(id: String, title: String, price: String, subtitle: String, badge: String?) -> some View {
        let selected = selectedID == id
        return Button {
            selectedID = id
        } label: {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 8) {
                    Text(title).font(.rounded(.headline)).foregroundStyle(Theme.textPrimary)
                    if let badge { Pill(text: badge, tint: Theme.terracotta) }
                    Spacer()
                    Text(price).font(.rounded(.title3, weight: .bold)).foregroundStyle(Theme.accent)
                }
                Text(subtitle).font(.footnote).foregroundStyle(Theme.textSecondary)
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
        .accessibilityIdentifier("upgrade.plan.\(id)")
    }

    private var featureList: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionTitle(text: "Ce include genMed Pro")
            VStack(spacing: 0) {
                ForEach(Array(features.enumerated()), id: \.offset) { idx, item in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(item.0).font(.subheadline.weight(.medium)).foregroundStyle(Theme.textPrimary)
                            Text("Free: \(item.1)").font(.caption).foregroundStyle(Theme.textSecondary)
                        }
                        Spacer()
                        Pill(text: item.2, tint: Theme.accent)
                    }
                    .padding(.vertical, 10)
                    if idx < features.count - 1 { Divider() }
                }
            }
            .surface()
        }
    }

    private var purchaseFooter: some View {
        VStack(spacing: 10) {
            if let status = storeKit.statusMessage {
                Text(status).font(.footnote).foregroundStyle(Theme.accent).frame(maxWidth: .infinity, alignment: .leading)
            }
            if let error = storeKit.errorMessage {
                Text(error).font(.footnote).foregroundStyle(Theme.danger).frame(maxWidth: .infinity, alignment: .leading)
            }
            Button {
                Task { await storeKit.purchase(productID: selectedID) }
            } label: {
                if storeKit.isPurchasing {
                    ProgressView().tint(Theme.onAccent)
                } else {
                    Text(selectedID == StoreKitProductID.season ? "Activează Season Pass" : "Activează genMed Pro Lunar")
                }
            }
            .buttonStyle(.primary)
            .disabled(storeKit.isPurchasing)
            .accessibilityIdentifier("upgrade.purchaseButton")

            Button("Restaurează achizițiile anterioare") {
                Task { await storeKit.restorePurchases() }
            }
            .font(.footnote.weight(.medium))
            .foregroundStyle(Theme.accent)
            .disabled(storeKit.isPurchasing)
            .accessibilityIdentifier("upgrade.restoreButton")
        }
    }

    private var legalLinks: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Abonamentul lunar se reînnoiește automat prin contul tău Apple ID dacă nu este anulat cu cel puțin 24h înainte de expirarea perioadei curente. Poți gestiona sau anula abonamentul din Setări › Apple ID › Abonamente.")
                .font(.caption)
                .foregroundStyle(Theme.textSecondary)
            HStack(spacing: 16) {
                if let termsURL = URL(string: "https://genmed.ro/termeni") {
                    Link("Termeni și condiții", destination: termsURL).font(.caption)
                }
                if let privacyURL = URL(string: "https://genmed.ro/confidentialitate") {
                    Link("Confidențialitate", destination: privacyURL).font(.caption)
                }
            }
        }
        .padding(.top, 4)
    }
}
