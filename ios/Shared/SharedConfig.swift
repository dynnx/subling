import Foundation
import Security

/// What the app and its Safari extension share through the App Group:
/// the GitHub token (Keychain, access group = the App Group) and the gist id (shared defaults).
enum SharedConfig {
    static let appGroup = "group.io.github.dynnx.subling"
    private static let service = "io.github.dynnx.subling.sync"
    private static let account = "github-token"

    static var defaults: UserDefaults { UserDefaults(suiteName: appGroup) ?? .standard }

    /// Folder for files both targets can read. Falls back to Application Support when the
    /// App Group isn't available (unsigned simulator builds).
    static var containerURL: URL {
        if let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup) { return url }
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

    private static func query(group: Bool) -> [String: Any] {
        var q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        if group { q[kSecAttrAccessGroup as String] = appGroup }
        return q
    }

    static func token() -> String? {
        for group in [true, false] {
            var q = query(group: group)
            q[kSecReturnData as String] = true
            q[kSecMatchLimit as String] = kSecMatchLimitOne
            var out: AnyObject?
            if SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data,
               let s = String(data: d, encoding: .utf8), !s.isEmpty {
                return s
            }
        }
        return nil
    }

    @discardableResult
    static func setToken(_ token: String?) -> Bool {
        for group in [true, false] { SecItemDelete(query(group: group) as CFDictionary) }
        guard let token, !token.isEmpty else { return true }
        for group in [true, false] {
            var q = query(group: group)
            q[kSecValueData as String] = Data(token.utf8)
            q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
            // Without the App Group entitlement (unsigned builds) the shared group is refused
            // (errSecMissingEntitlement); then keep it in the app's own keychain.
            if SecItemAdd(q as CFDictionary, nil) == errSecSuccess { return true }
        }
        return false
    }
}
