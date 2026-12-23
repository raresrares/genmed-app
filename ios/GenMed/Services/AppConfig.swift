import Foundation

/// Build-time configuration, read from Info.plist (values come from Config/*.xcconfig per build configuration).
/// No secrets live here: the community server is reached with a per-user token kept in the Keychain.
struct AppConfig: Sendable {
    /// Default community server for this build (Debug: the local dev server; Release: set per environment).
    let defaultServerURL: URL?
    let flags: FeatureFlags

    static let current = AppConfig(info: Bundle.main.infoDictionary ?? [:])

    init(info: [String: Any]) {
        let raw = (info["AMCommunityBaseURL"] as? String)?.trimmingCharacters(in: .whitespaces) ?? ""
        defaultServerURL = raw.isEmpty ? nil : URL(string: raw)
        flags = FeatureFlags(info: info)
    }
}

/// Real feature flags (not commented-out code). Set per build in the xcconfig files.
struct FeatureFlags: Sendable {
    /// Sharing questions with other students through the community server.
    let community: Bool
    /// Active-recall grading with Apple's on-device language model (iOS 26+, when the model supports Romanian).
    let onDeviceAI: Bool

    init(info: [String: Any]) {
        community = Self.bool(info["AMFeatureCommunity"], default: true)
        onDeviceAI = Self.bool(info["AMFeatureOnDeviceAI"], default: true)
    }

    private static func bool(_ value: Any?, default fallback: Bool) -> Bool {
        switch value {
        case let b as Bool: b
        case let s as String: ["1", "yes", "true"].contains(s.lowercased())
        default: fallback
        }
    }
}

/// Validates a server address typed by the student: HTTPS anywhere, plain HTTP only for this machine or the
/// local network (development).
enum ServerAddress {
    static func validate(_ text: String) -> URL? {
        var s = text.trimmingCharacters(in: .whitespacesAndNewlines)
        while s.hasSuffix("/") { s.removeLast() }
        guard let url = URL(string: s), let scheme = url.scheme?.lowercased(), let host = url.host(), !host.isEmpty,
              url.query == nil, url.fragment == nil else { return nil }
        if scheme == "https" { return url }
        if scheme == "http", isLocal(host) { return url }
        return nil
    }

    static func isLocal(_ host: String) -> Bool {
        let h = host.lowercased()
        return h == "localhost" || h == "127.0.0.1" || h == "::1" || h.hasSuffix(".local")
    }
}
