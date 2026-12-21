import Foundation
import Network
import os

/// Whether the iPhone can reach the internet right now, as the system sees it.
final class Connectivity: Sendable {
    static let shared = Connectivity()

    private let monitor = NWPathMonitor()
    private let state = OSAllocatedUnfairLock(initialState: false)

    private init() {
        monitor.pathUpdateHandler = { [state] path in state.withLock { $0 = path.status != .satisfied } }
        monitor.start(queue: DispatchQueue(label: "subling.connectivity", qos: .utility))
    }

    /// No way to the internet at all (Wi-Fi and mobile data off or out of reach).
    var offline: Bool { state.withLock { $0 } }
}

/// Words for when something didn't work: a plain sentence instead of the system's text.
enum Friendly {
    static var offline: String { String(localized: "You’re offline. Connect to the internet and try again.") }
    static var generic: String { String(localized: "Something went wrong. Try again in a moment.") }

    static func message(_ error: Error) -> String {
        if Connectivity.shared.offline { return offline }
        if let u = error as? URLError {
            switch u.code {
            case .notConnectedToInternet, .networkConnectionLost, .dataNotAllowed, .internationalRoamingOff: return offline
            case .timedOut, .cannotFindHost, .cannotConnectToHost, .dnsLookupFailed:
                return String(localized: "The connection is slow or not working. Try again in a moment.")
            default: return generic
            }
        }
        let text = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
        return message(text)
    }

    /// The engine's own messages are written for people ("There is no word list for…"); the browser's
    /// and the system's ("TypeError: Load failed") are not.
    static func message(_ text: String) -> String {
        if Connectivity.shared.offline { return offline }
        let t = text.lowercased()
        let network = ["load failed", "failed to fetch", "network", "offline", "timed out", "internet connection"]
        if network.contains(where: t.contains) { return String(localized: "Couldn’t reach the internet. Check the connection and try again.") }
        let technical = ["error:", "error domain", "nsurl", "undefined", "null", "json", "exception", "code="]
        if text.isEmpty || technical.contains(where: t.contains) { return generic }
        return text
    }
}

/// A localized line with `^[1 minute](inflect: true)` in it, made to agree with its number.
func inflected(_ value: String.LocalizationValue) -> String {
    String(AttributedString(localized: value).characters)
}
