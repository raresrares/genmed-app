import Foundation
import Security

/// Abstract token persistence so `CommunityService` can be tested cleanly without Keychain entitlements.
protocol TokenStorage: Sendable {
    func read(_ account: String) -> String?
    @discardableResult
    func write(_ value: String, for account: String) -> Bool
    func delete(_ account: String)
}

/// Stores the community session token in the Keychain (never in UserDefaults or files).
struct KeychainStore: TokenStorage, Sendable {
    let service: String

    init(service: String = (Bundle.main.bundleIdentifier ?? "genMed") + ".community") {
        self.service = service
    }

    func read(_ account: String) -> String? {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                    kSecAttrService as String: service,
                                    kSecAttrAccount as String: account,
                                    kSecReturnData as String: true,
                                    kSecMatchLimit as String: kSecMatchLimitOne]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    @discardableResult
    func write(_ value: String, for account: String) -> Bool {
        delete(account)
        let attrs: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                    kSecAttrService as String: service,
                                    kSecAttrAccount as String: account,
                                    kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
                                    kSecValueData as String: Data(value.utf8)]
        let status = SecItemAdd(attrs as CFDictionary, nil)
        if status != errSecSuccess { AppLog.data.error("Keychain write failed: \(status)") }
        return status == errSecSuccess
    }

    func delete(_ account: String) {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                    kSecAttrService as String: service,
                                    kSecAttrAccount as String: account]
        SecItemDelete(query as CFDictionary)
    }
}
