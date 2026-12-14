import Foundation
import JavaScriptCore

/// What the app's own screens need to know from the bundled web code: the settings' defaults, the
/// play modes and the release notes. Read from the same files the engine runs (src/shared), so
/// nothing is written down twice. The files only define things when they load; no page is needed.
@MainActor
enum ExtensionCode {
    struct PlayMode: Identifiable, Hashable { let id, name, text: String }
    struct Release: Identifiable, Hashable {
        let version: String
        let date: Date?
        let items: [String]
        var id: String { version }
    }

    /// Every setting's default (DEFAULTS in src/shared/settings.js). Only other values are stored.
    static let defaults: [String: JSONValue] = read("SL.DEFAULTS", from: ["langs", "settings"])?.objectValue ?? [:]

    static let playModes: [PlayMode] = (read("SL.PLAY_MODES", from: ["langs", "settings"])?.arrayValue ?? []).compactMap {
        guard let a = $0.arrayValue?.compactMap(\.stringValue), a.count == 3 else { return nil }
        return PlayMode(id: a[0], name: a[1], text: a[2])
    }

    /// The release notes, newest first (src/shared/changelog.js).
    static func releases() -> [Release] {
        let day = Date.ISO8601FormatStyle(timeZone: .current).year().month().day()
        return (read("SL.CHANGELOG", from: ["changelog"])?.arrayValue ?? []).compactMap { v in
            guard let version = v["version"]?.stringValue else { return nil }
            return Release(version: version, date: (v["date"]?.stringValue).flatMap { try? Date($0, strategy: day) },
                           items: (v["items"]?.arrayValue ?? []).compactMap(\.stringValue))
        }
    }

    private static func read(_ expression: String, from files: [String]) -> JSONValue? {
        guard let js = JSContext() else { return nil }
        for f in files {
            guard let code = try? String(contentsOf: WebScheme.root.appendingPathComponent("shared/\(f).js"), encoding: .utf8) else { return nil }
            js.evaluateScript(code)
        }
        guard let text = js.evaluateScript("JSON.stringify(\(expression))")?.toString() else { return nil }
        return try? JSONValue.parse(Data(text.utf8))
    }
}
