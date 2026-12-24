import Foundation
import Observation
import StoreKit

enum StoreKitProductID {
    static let season = "genmed_pro_season"
    static let monthly = "genmed_pro_monthly"
    static let all = [season, monthly]
}

struct StoreProductInfo: Equatable, Identifiable, Sendable {
    let id: String
    let displayName: String
    let description: String
    let displayPrice: String
    let isSubscription: Bool
}

enum StorePurchaseOutcome: Equatable, Sendable {
    case purchased(productID: String)
    case cancelled
    case pending
    case failed(String)
}

protocol StoreKitClient: Sendable {
    func fetchProducts(ids: [String]) async throws -> [StoreProductInfo]
    func currentEntitlementIDs() async -> Set<String>
    func purchase(productID: String) async throws -> StorePurchaseOutcome
    func restorePurchases() async throws -> Set<String>
}

struct LiveStoreKitClient: StoreKitClient {
    func fetchProducts(ids: [String]) async throws -> [StoreProductInfo] {
        let products = try await Product.products(for: ids)
        let order = Dictionary(uniqueKeysWithValues: ids.enumerated().map { ($1, $0) })
        return products
            .sorted { (order[$0.id] ?? 99) < (order[$1.id] ?? 99) }
            .map {
                StoreProductInfo(
                    id: $0.id,
                    displayName: $0.displayName,
                    description: $0.description,
                    displayPrice: $0.displayPrice,
                    isSubscription: $0.type == .autoRenewable
                )
            }
    }

    func currentEntitlementIDs() async -> Set<String> {
        var active = Set<String>()
        for await result in Transaction.currentEntitlements {
            if case .verified(let tx) = result, tx.revocationDate == nil {
                active.insert(tx.productID)
            }
        }
        return active
    }

    func purchase(productID: String) async throws -> StorePurchaseOutcome {
        let products = try await Product.products(for: [productID])
        guard let product = products.first else {
            return .failed("Produsul \(productID) nu este disponibil momentan în App Store.")
        }
        let result = try await product.purchase()
        switch result {
        case .success(let verification):
            switch verification {
            case .verified(let tx):
                await tx.finish()
                return .purchased(productID: tx.productID)
            case .unverified(_, let error):
                return .failed("Tranzacția nu a putut fi verificată (\(error.localizedDescription)).")
            }
        case .userCancelled:
            return .cancelled
        case .pending:
            return .pending
        @unknown default:
            return .failed("Stare de achiziție necunoscută.")
        }
    }

    func restorePurchases() async throws -> Set<String> {
        try await AppStore.sync()
        return await currentEntitlementIDs()
    }
}

/// Manages native iOS StoreKit 2 products, purchases, restore, and Transaction.updates listener.
@MainActor
@Observable
final class StoreKitManager {
    private(set) var products: [StoreProductInfo] = []
    private(set) var purchasedProductIDs: Set<String> = []
    private(set) var isLoading = false
    private(set) var isPurchasing = false
    private(set) var statusMessage: String?
    private(set) var errorMessage: String?

    @ObservationIgnored private let client: any StoreKitClient
    @ObservationIgnored private var listenerTask: Task<Void, Never>?

    init(client: any StoreKitClient = LiveStoreKitClient()) {
        self.client = client
    }

    deinit {
        listenerTask?.cancel()
    }

    var isPro: Bool { !purchasedProductIDs.isEmpty }

    var activeTierLabel: String {
        if purchasedProductIDs.contains(StoreKitProductID.season) { return "Season Pass (App Store)" }
        if purchasedProductIDs.contains(StoreKitProductID.monthly) { return "Pro Lunar (App Store)" }
        return "Free"
    }

    func startTransactionListener() {
        guard listenerTask == nil, client is LiveStoreKitClient else { return }
        listenerTask = Task { [weak self] in
            for await result in Transaction.updates {
                if case .verified(let tx) = result {
                    await tx.finish()
                    await self?.refreshEntitlements()
                }
            }
        }
    }

    func loadProducts() async {
        guard !isLoading else { return }
        isLoading = true
        defer { isLoading = false }
        errorMessage = nil
        do {
            products = try await client.fetchProducts(ids: StoreKitProductID.all)
            purchasedProductIDs = await client.currentEntitlementIDs()
        } catch {
            errorMessage = "Nu am putut încărca produsele din App Store: \(error.localizedDescription)"
        }
    }

    func refreshEntitlements() async {
        purchasedProductIDs = await client.currentEntitlementIDs()
    }

    func purchase(productID: String) async {
        guard !isPurchasing else { return }
        isPurchasing = true
        defer { isPurchasing = false }
        errorMessage = nil
        statusMessage = nil
        do {
            switch try await client.purchase(productID: productID) {
            case .purchased(let id):
                purchasedProductIDs.insert(id)
                statusMessage = "genMed Pro a fost activat cu succes!"
            case .cancelled:
                statusMessage = "Achiziția a fost anulată."
            case .pending:
                statusMessage = "Achiziția așteaptă aprobare (Ask to Buy / procesare App Store)."
            case .failed(let msg):
                errorMessage = msg
            }
        } catch {
            errorMessage = "Achiziția a eșuat: \(error.localizedDescription)"
        }
    }

    func restorePurchases() async {
        guard !isPurchasing else { return }
        isPurchasing = true
        defer { isPurchasing = false }
        errorMessage = nil
        statusMessage = nil
        do {
            let ids = try await client.restorePurchases()
            purchasedProductIDs = ids
            statusMessage = ids.isEmpty
                ? "Nu am găsit achiziții active asociate acestui Apple ID."
                : "Achizițiile genMed Pro au fost restaurate!"
        } catch {
            errorMessage = "Restaurarea a eșuat: \(error.localizedDescription)"
        }
    }
}
