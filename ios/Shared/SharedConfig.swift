import Foundation
import Security

/// Small settings each target keeps for itself. There is no App Group (it needs a registered
/// developer account), so the app and its optional Safari extension don't share these: the
/// extension keeps its own sync token in its own settings (docs/IOS.md).
///
/// The app itself keeps the sync token in the extension's storage (`syncConfig`, src/bg/sync.js);
/// the keychain entry below is only read once, to carry over a token from older versions.
enum SharedConfig {
    private static let service = "io.github.dynnx.subling.sync"
    private static let account = "github-token"

    static var defaults: UserDefaults { .standard }

    /// Application Support (created when missing).
    static var containerURL: URL {
        let url = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    // MARK: gist id and extension heartbeat

    static var gistId: String? {
        get { defaults.string(forKey: "gistId").flatMap { $0.isEmpty ? nil : $0 } }
        set { defaults.set(newValue, forKey: "gistId") }
    }

    /// Set by the Safari extension's native handler each time the extension asks for the sync config.
    static var extensionLastSeen: Date? {
        get { defaults.object(forKey: "extensionLastSeen") as? Date }
        set { defaults.set(newValue, forKey: "extensionLastSeen") }
    }

    /// Where the app just sent Safari: the Safari extension asks for it (`jump.take`) once the
    /// player is ready and seeks there. Good for two minutes, taken once.
    struct PendingJump: Codable, Equatable {
        var key: String
        var time: Double
        var at: Date
    }

    static var pendingJump: PendingJump? {
        get { defaults.data(forKey: "pendingJump").flatMap { try? JSONDecoder().decode(PendingJump.self, from: $0) } }
        set { defaults.set(newValue.flatMap { try? JSONEncoder().encode($0) }, forKey: "pendingJump") }
    }

    /// The pending jump for this video, if it is fresh; clears it.
    static func takeJump(forKey key: String, now: Date = Date()) -> Double? {
        guard let j = pendingJump else { return nil }
        if now.timeIntervalSince(j.at) > 120 { pendingJump = nil; return nil }
        guard j.key == key else { return nil }
        pendingJump = nil
        return j.time
    }

    // MARK: token (Keychain)

    private static var query: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
    }

    static func token() -> String? {
        var q = query
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        if SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data,
           let s = String(data: d, encoding: .utf8), !s.isEmpty {
            return s
        }
        return nil
    }

    @discardableResult
    static func setToken(_ token: String?) -> Bool {
        SecItemDelete(query as CFDictionary)
        guard let token, !token.isEmpty else { return true }
        var q = query
        q[kSecValueData as String] = Data(token.utf8)
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        return SecItemAdd(q as CFDictionary, nil) == errSecSuccess
    }
}
