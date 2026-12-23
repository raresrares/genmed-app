import SwiftUI

/// Medical disclaimer. At first launch it is a full screen that cannot be dismissed: the student must confirm
/// it has been read. Afterwards it stays reachable from Settings.
struct DisclaimerView: View {
    enum Mode { case onboarding, reference }

    /// Bump when the text changes materially; students then see and accept it again.
    static let version = 1
    static let acceptedKey = "disclaimer.acceptedVersion"

    let mode: Mode
    var onAccept: () -> Void = {}
    @State private var confirmed = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                if mode == .onboarding {
                    LogoMark(size: 72)
                    Text("Înainte de a începe").font(.rounded(.largeTitle, weight: .bold))
                }
                Self.paragraphs
                if mode == .onboarding {
                    Toggle(isOn: $confirmed) {
                        Text("Am citit și înțeleg că genMed este doar un instrument de învățare.")
                            .font(.callout)
                    }
                    .toggleStyle(CheckboxToggleStyle())
                    Button("Continuă") {
                        UserDefaults.standard.set(Date.now, forKey: "disclaimer.acceptedAt")
                        onAccept()
                    }
                    .buttonStyle(.primary)
                    .disabled(!confirmed)
                }
            }
            .padding(24)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
        .screenBackground()
        .navigationTitle(mode == .reference ? "Avertisment medical" : "genMed")
        .navigationBarTitleDisplayMode(.inline)
        .interactiveDismissDisabled(true)
    }

    @ViewBuilder static var paragraphs: some View {
        VStack(alignment: .leading, spacing: 14) {
            block("Scop exclusiv educațional", "cross.circle",
                  "genMed te ajută să te pregătești pentru examenul de rezidențiat. Nu oferă sfaturi medicale, diagnostic sau tratament și nu înlocuiește judecata clinică.")
            block("Nu folosi aplicația pentru decizii medicale", "exclamationmark.triangle",
                  "Pentru orice problemă de sănătate, a ta sau a unui pacient, consultă un medic calificat. În caz de urgență sună la 112.")
            block("Conținut generat automat", "sparkles",
                  "Grilele, explicațiile, rezumatele și hărțile mentale au fost scrise de modele de inteligență artificială pornind de la manualele din bibliografie și pot conține erori. Fiecare grilă indică pasajul din manual pe care se bazează: verifică întotdeauna în manual.")
            block("Datele tale rămân pe dispozitiv", "lock",
                  "Progresul, notițele și flashcardurile sunt salvate doar pe dispozitiv. Nu colectăm date de sănătate și nu folosim urmărire publicitară.")
        }
    }

    private static func block(_ title: String, _ icon: String, _ text: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: icon).foregroundStyle(Theme.terracotta).font(.title3).frame(width: 28)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.rounded(.headline)).foregroundStyle(Theme.textPrimary)
                Text(text).font(.body).foregroundStyle(Theme.textSecondary).fixedSize(horizontal: false, vertical: true)
            }
        }
        .surface()
        .accessibilityElement(children: .combine)
    }
}

struct CheckboxToggleStyle: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        Button {
            configuration.isOn.toggle()
            Haptics.selection()
        } label: {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: configuration.isOn ? "checkmark.square.fill" : "square")
                    .font(.title3)
                    .foregroundStyle(configuration.isOn ? Theme.accent : Theme.textSecondary)
                configuration.label.foregroundStyle(Theme.textPrimary).multilineTextAlignment(.leading)
            }
        }
        .buttonStyle(.plain)
        .accessibilityValue(configuration.isOn ? "bifat" : "nebifat")
        .accessibilityAddTraits(.isToggle)
    }
}
