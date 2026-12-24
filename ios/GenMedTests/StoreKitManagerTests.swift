import Foundation
import Testing
@testable import GenMed

private final class MockStoreKitClient: StoreKitClient, @unchecked Sendable {
    var products: [StoreProductInfo] = [
        StoreProductInfo(id: StoreKitProductID.season, displayName: "Season Pass", description: "Până la examen", displayPrice: "349 RON", isSubscription: false),
        StoreProductInfo(id: StoreKitProductID.monthly, displayName: "Pro Lunar", description: "Lunar", displayPrice: "59 RON", isSubscription: true),
    ]
    var entitlements: Set<String> = []
    var nextOutcome: StorePurchaseOutcome = .purchased(productID: StoreKitProductID.season)
    var restoreIDs: Set<String> = [StoreKitProductID.monthly]

    func fetchProducts(ids: [String]) async throws -> [StoreProductInfo] { products }
    func currentEntitlementIDs() async -> Set<String> { entitlements }
    func purchase(productID: String) async throws -> StorePurchaseOutcome { nextOutcome }
    func restorePurchases() async throws -> Set<String> { restoreIDs }
}

@MainActor
struct StoreKitManagerTests {
    @Test func loadsProductsAndHandlesPurchaseOutcomesAndRestore() async {
        let mock = MockStoreKitClient()
        let mgr = StoreKitManager(client: mock)

        await mgr.loadProducts()
        #expect(mgr.products.count == 2)
        #expect(!mgr.isPro && mgr.activeTierLabel == "Free")

        // Cancelled purchase keeps Free
        mock.nextOutcome = .cancelled
        await mgr.purchase(productID: StoreKitProductID.season)
        #expect(!mgr.isPro && mgr.statusMessage?.contains("anulată") == true)

        // Failed purchase records error
        mock.nextOutcome = .failed("Card respins")
        await mgr.purchase(productID: StoreKitProductID.season)
        #expect(!mgr.isPro && mgr.errorMessage == "Card respins")

        // Successful Season Pass purchase activates Pro
        mock.nextOutcome = .purchased(productID: StoreKitProductID.season)
        await mgr.purchase(productID: StoreKitProductID.season)
        #expect(mgr.isPro && mgr.activeTierLabel == "Season Pass (App Store)")

        // Restore updates active entitlement set
        mock.restoreIDs = [StoreKitProductID.monthly]
        await mgr.restorePurchases()
        #expect(mgr.isPro && mgr.activeTierLabel == "Pro Lunar (App Store)")
    }
}
