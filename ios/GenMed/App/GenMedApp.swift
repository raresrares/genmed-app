import SwiftData
import SwiftUI

@main
struct GenMedApp: App {
    @State private var content = ContentStore()
    @State private var community = CommunityService()
    @State private var storeKit = StoreKitManager()
    @State private var profile = CandidateProfileStore()
    private let container: Result<ModelContainer, Error>

    init() {
        Diagnostics.shared.start()
        do {
            container = .success(try Store.makeContainer())
        } catch {
            AppLog.data.fault("Could not open the data store: \(error.localizedDescription)")
            container = .failure(error)
        }
    }

    var body: some Scene {
        WindowGroup {
            switch container {
            case .success(let container):
                RootView()
                    .environment(content)
                    .environment(community)
                    .environment(storeKit)
                    .environment(profile)
                    .modelContainer(container)
                    .tint(Theme.accent)
            case .failure(let error):
                StoreFailureView(message: error.localizedDescription)
            }
        }
    }
}

/// Shown only if the on-device database cannot be opened, instead of crashing.
struct StoreFailureView: View {
    let message: String

    var body: some View {
        ContentUnavailableView {
            Label("Datele nu pot fi deschise", systemImage: "externaldrive.badge.exclamationmark")
        } description: {
            Text("Progresul tău nu a fost modificat. Repornește aplicația; dacă problema persistă, trimite raportul din jurnal.\n\n\(message)")
        }
        .screenBackground()
    }
}
