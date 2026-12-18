import CryptoKit
import Foundation

/// A small pairing key for the speech server (Ears.swift). Only extensions may connect, but any
/// program on this Mac can claim to be one. A browser that pairs gets a key of its own; once one
/// has, the others must pair too before Subling listens for them.
///
/// Backward compatible: until a browser pairs, every extension works as before (old ones never ask).
///   → {"type":"hello","pair":true}     ← hello with "paired":true,"token":"…" (keep it), or "paired":false,"pairing":"closed"
///   → {"type":"hello","token":"…"}     ← hello with "paired":true or false
///   → {"type":"start",…,"token":"…"}   (the key may come here instead)
///   ← {"type":"error","code":"pair",…}  for "start" without a good key, once a browser has paired.
/// A browser pairs by itself when none has yet; after that only for two minutes after
/// "Pair a Browser…" in Subling's menu.
final class EarsPairing: @unchecked Sendable {
    static let shared = EarsPairing(defaults: .standard)
    static let key = "earsPaired"
    static let window: TimeInterval = 120

    private let lock = NSLock()
    private let defaults: UserDefaults
    private var openUntil = Date.distantPast

    init(defaults: UserDefaults) { self.defaults = defaults }

    /// The keys' fingerprints (SHA-256): the keys themselves are kept only by the browsers.
    private var paired: [String] {
        get { defaults.stringArray(forKey: Self.key) ?? [] }
        set { defaults.set(newValue, forKey: Self.key) }
    }

    var anyPaired: Bool { lock.withLock { !paired.isEmpty } }

    /// Whether a connection may have subtitles made, with the key it gave (or none).
    func allows(_ token: String?) -> Bool {
        lock.withLock { paired.isEmpty || token.map { paired.contains(Self.print($0)) } == true }
    }

    func knows(_ token: String?) -> Bool {
        lock.withLock { token.map { paired.contains(Self.print($0)) } == true }
    }

    /// A new key for a browser that asks, when pairing is open; nil when it isn't.
    func pair(now: Date = Date()) -> String? {
        lock.withLock {
            guard paired.isEmpty || now < openUntil else { return nil }
            var bytes = [UInt8](repeating: 0, count: 32)
            guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { return nil }
            let token = Data(bytes).base64EncodedString().replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "+", with: "-")
            paired = Array((paired + [Self.print(token)]).suffix(8))
            openUntil = .distantPast // one browser per opening
            return token
        }
    }

    /// "Pair a Browser…": the next browser that asks in the next two minutes gets a key.
    func open(now: Date = Date()) { lock.withLock { openUntil = now + Self.window } }

    /// Forget every browser: all may connect again until one pairs.
    func forgetAll() {
        lock.withLock {
            paired = []
            openUntil = .distantPast
        }
    }

    private static func print(_ token: String) -> String {
        SHA256.hash(data: Data(token.utf8)).map { String(format: "%02x", $0) }.joined()
    }
}
