import SwiftData
import SwiftUI

/// Gate: the medical disclaimer must be accepted before anything else; then content loads.
struct RootView: View {
    @Environment(ContentStore.self) private var content
    @Environment(CommunityService.self) private var community
    @Environment(StoreKitManager.self) private var storeKit
    @Environment(CandidateProfileStore.self) private var profile
    @Environment(\.modelContext) private var context
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage(DisclaimerView.acceptedKey) private var acceptedVersion = 0

    private var skipDisclaimerForUITests: Bool {
        let args = ProcessInfo.processInfo.arguments
        return args.contains("-ui-testing") || args.contains("--skip-disclaimer")
    }

    var body: some View {
        Group {
            if !skipDisclaimerForUITests && acceptedVersion < DisclaimerView.version {
                NavigationStack {
                    DisclaimerView(mode: .onboarding) { acceptedVersion = DisclaimerView.version }
                }
            } else {
                switch content.state {
                case .loading:
                    LoadingTipView(message: "Se încarcă grilele și capitolele…")
                        .background(Theme.background.ignoresSafeArea())
                case .failed(let message):
                    ContentUnavailableView {
                        Label("Conținutul nu a putut fi încărcat", systemImage: "exclamationmark.triangle")
                    } description: {
                        Text(message)
                    } actions: {
                        Button("Reîncearcă") { Task { await content.load() } }
                    }
                    .screenBackground()
                case .ready:
                    if !skipDisclaimerForUITests && !profile.completed {
                        NavigationStack {
                            CandidateProfileView(onboarding: true)
                        }
                    } else {
                        MainTabView()
                    }
                }
            }
        }
        .task {
            storeKit.startTransactionListener()
            await storeKit.refreshEntitlements()
            await content.load()
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active, acceptedVersion >= DisclaimerView.version {
                Task {
                    await storeKit.refreshEntitlements()
                    if community.isSignedIn {
                        try? await community.syncCloudProgress(context: context)
                        await community.sync(context: context)
                    }
                }
            }
        }
    }
}
