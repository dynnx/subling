import Foundation

/// What a backup file holds and how one is merged with what is here: the rules of the Backup part
/// of src/options/options.js.
enum Backup {
    enum Problem: LocalizedError {
        case notABackup
        var errorDescription: String? { String(localized: "This isn’t a Subling backup.") }
    }

    /// Never in a file, never taken from one (`notBackedUp` in options.js): the sync connection,
    /// word change times, cards waiting for Anki and the update check.
    static func skipped(_ key: String) -> Bool {
        ["ankiQueue", "updateCheck"].contains(key) || key.hasPrefix("wt:") || key.hasPrefix("sync")
    }

    /// Keys and passwords of the person's own (`SL.isSecretSetting`).
    static func secret(_ key: String) -> Bool {
        ["deeplKey", "libreKey", "ankiKey"].contains(key) || key.range(of: "(apikey|token|secret|password)$", options: [.regularExpression, .caseInsensitive]) != nil
    }

    /// What goes into storage for a backup's `local`, merged with what is here: the newer of each
    /// bookmark, and only words this iPhone doesn't have. The card deck isn't in it: the engine,
    /// its only writer, merges that.
    static func merge(_ local: [String: JSONValue], with current: (String) -> JSONValue?) -> [String: JSONValue] {
        var out: [String: JSONValue] = [:]
        for (k, v) in local where !skipped(k) && k != "deck" {
            if k == "bookmarks" {
                let mine = current(k)?.objectValue ?? [:]
                out[k] = .object(mine.merging((v.objectValue ?? [:]).filter { $0.value.objectValue != nil }) { a, b in
                    (b["ts"]?.doubleValue ?? 0) > (a["ts"]?.doubleValue ?? 0) ? b : a
                })
            } else if k.hasPrefix("w:") {
                guard let words = v.objectValue else { continue }
                out[k] = .object(words.merging(current(k)?.objectValue ?? [:]) { _, mine in mine })
            } else {
                out[k] = v
            }
        }
        return out
    }
}
