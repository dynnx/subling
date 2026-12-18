import Foundation
import Security

/// Cider's access key, in the Keychain (it used to be in the settings file as plain text, under
/// "ciderToken": moved over the first time it is read, and removed from there once it is safe).
/// Read from the Keychain once, then kept in memory: Subling asks Cider what plays every few seconds.
enum CiderKey {
    static let oldKey = "ciderToken"
    private static let service = AppCopy.folder + " Cider"
    private static let account = "apptoken"
    private static let lock = NSLock()
    nonisolated(unsafe) private static var cached: String??

    static var value: String? {
        get {
            lock.lock()
            defer { lock.unlock() }
            if let c = cached { return c }
            var v = read()
            let d = UserDefaults.standard
            if let old = d.string(forKey: oldKey), !old.isEmpty {
                if v == nil, save(old) { v = old }
                // Gone from the settings file only once the Keychain holds it; else it stays there.
                if v == old { d.removeObject(forKey: oldKey) } else if v == nil { v = old }
            }
            cached = .some(v)
            return v
        }
        set {
            lock.lock()
            defer { lock.unlock() }
            let v = newValue.flatMap { $0.isEmpty ? nil : $0 }
            let d = UserDefaults.standard
            if let v {
                if save(v) { d.removeObject(forKey: oldKey) } else { d.set(v, forKey: oldKey) } // no Keychain (unsigned copy): as before
            } else {
                SecItemDelete(query() as CFDictionary)
                d.removeObject(forKey: oldKey)
            }
            cached = .some(v)
        }
    }

    private static func query() -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
    }

    private static func read() -> String? {
        var q = query()
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8).flatMap { $0.isEmpty ? nil : $0 }
    }

    private static func save(_ v: String) -> Bool {
        let data = Data(v.utf8)
        let found = SecItemUpdate(query() as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if found == errSecSuccess { return true }
        guard found == errSecItemNotFound else { return false }
        var add = query()
        add[kSecValueData as String] = data
        add[kSecAttrLabel as String] = "Subling: Cider access key"
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
    }
}
