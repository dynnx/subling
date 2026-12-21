import Foundation
import Security

/// Today on Home, as the Home Screen and Lock Screen widgets draw it: the house's windows, the streak
/// for its little extras, and a word of the day. The app writes it; the widgets only read it.
struct HouseSnapshot: Codable, Equatable, Sendable {
    /// The day it is for, "2026-12-17" (the local calendar day, like the engine's).
    var day: String
    /// A window per step of the day, lit when the step is done.
    var lights: [Bool]
    var streak: Int
    /// The garden, the cat and the lamp (Settings → Cozy House).
    var extras: Bool
    var lang: String
    var word: String
    var meaning: String

    var stepsLeft: Int { lights.filter { !$0 }.count }

    /// "2026-12-17" for a date: Gregorian and local, like `Day.key` in the app and the engine's days.
    static func dayKey(_ date: Date) -> String {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = .current
        let c = cal.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    /// How it looks once a new day starts and nothing is done yet.
    func freshDay(_ day: String) -> HouseSnapshot {
        var s = self
        s.day = day
        s.lights = lights.map { _ in false }
        return s
    }
}

/// The snapshot, in the keychain group the app and its widgets share (no App Group: that needs a
/// capability on the developer account). Builds signed without the group (a free Apple ID,
/// AltStore) fall back to the app's own keychain, where the widget can't read it and asks to open Subling.
enum HouseVault {
    private static let service = "io.github.dynnx.subling.house"
    private static let account = "today"
    private static let sharedGroup = Bundle.main.object(forInfoDictionaryKey: "SublingSharedKeychainGroup") as? String

    private static let group: String? = {
        guard let sharedGroup, !sharedGroup.isEmpty, !sharedGroup.hasPrefix("$(") else { return nil }
        let probe: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                                    kSecAttrAccount as String: account, kSecAttrAccessGroup as String: sharedGroup]
        return SecItemCopyMatching(probe as CFDictionary, nil) == errSecMissingEntitlement ? nil : sharedGroup
    }()

    private static var base: [String: Any] {
        var q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
        if let group { q[kSecAttrAccessGroup as String] = group }
        return q
    }

    static func load() -> HouseSnapshot? {
        var q = base
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return try? JSONDecoder().decode(HouseSnapshot.self, from: data)
    }

    /// False when nothing changed.
    @discardableResult
    static func save(_ s: HouseSnapshot) -> Bool {
        guard load() != s, let data = try? JSONEncoder().encode(s) else { return false }
        SecItemDelete(base as CFDictionary)
        var add = base
        add[kSecValueData as String] = data
        // Widgets refresh while the phone is locked.
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
    }
}
