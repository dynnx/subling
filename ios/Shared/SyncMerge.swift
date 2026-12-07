import Foundation

/// The merge rules of docs/SYNC.md, the same ones the browser extension uses.
enum SyncMerge {
    static let thirtyDays: Int64 = 30 * 24 * 60 * 60 * 1000

    static func now() -> Int64 { Int64((Date().timeIntervalSince1970 * 1000).rounded()) }

    /// Merges two documents exactly like `merge` in src/bg/sync.js. Idempotent and symmetric except
    /// for exact ties of settings `_ts`, where the remote side is kept.
    static func merge(local: SyncDocument, remote: SyncDocument, now: Int64 = now()) -> SyncDocument {
        var out = SyncDocument()
        out.sourceVersion = max(local.sourceVersion, remote.sourceVersion)
        out.updated = max(local.updated, remote.updated)

        // Words: larger ts wins; ties go to the higher status. Tombstones (status 0) take part
        // like any other entry, so "removed here" beats an older remote status.
        for lang in Set(local.words.keys).union(remote.words.keys) {
            let a = local.words[lang] ?? [:]
            let b = remote.words[lang] ?? [:]
            var list = b
            for (word, mine) in a {
                if let theirs = b[word] { list[word] = pick(mine, theirs) } else { list[word] = mine }
            }
            if !list.isEmpty { out.words[lang] = list }
        }

        // Settings: the newer object wins (keys only the older one has are kept, as the extension does);
        // equal times keep the remote copy.
        if local.settings.isEmpty || remote.settings.isEmpty {
            out.settings = local.settings.isEmpty ? remote.settings : local.settings
        } else {
            out.settings = local.settingsTs > remote.settingsTs ? remote.settings.merging(local.settings) { _, l in l } : remote.settings
        }

        // Sent cards: union (latest time per id), minus entries older than 30 days.
        let cutoff = now - thirtyDays
        var sent = remote.sentCards
        for (id, ts) in local.sentCards { sent[id] = max(ts, sent[id] ?? 0) }
        sent = sent.filter { $0.value >= cutoff }
        out.sentCards = sent

        // Cards: union by id (remote copy first), minus sent ones and ones older than 30 days
        // (a card without a time never expires).
        var seen = Set<String>()
        var cards: [JSONValue] = []
        for c in remote.cards + local.cards {
            guard let id = c["id"]?.stringValue, !id.isEmpty, !seen.contains(id), sent[id] == nil else { continue }
            let ts = c["ts"]?.int64Value ?? 0
            if ts != 0 && ts < cutoff { continue }
            seen.insert(id)
            cards.append(c)
        }
        out.cards = cards.sorted { x, y in
            let tx = x["ts"]?.int64Value ?? 0, ty = y["ts"]?.int64Value ?? 0
            return tx != ty ? tx < ty : (x["id"]?.stringValue ?? "") < (y["id"]?.stringValue ?? "")
        }

        // Bookmarks: per id the larger ts wins, a removal included; removals older than 30 days go.
        out.bookmarks = thumbBudget(mergeBookmarks(local.bookmarks, remote.bookmarks, now: now))

        // Unknown top-level keys: remote first, local fills gaps.
        out.extra = remote.extra.merging(local.extra) { r, _ in r }
        return out
    }

    static func pick(_ a: WordEntry, _ b: WordEntry) -> WordEntry {
        if a.ts != b.ts { return a.ts > b.ts ? a : b }
        return a.status >= b.status ? a : b
    }

    static func mergeBookmarks(_ a: [String: JSONValue], _ b: [String: JSONValue], now: Int64) -> [String: JSONValue] {
        let cutoff = now - thirtyDays
        var out: [String: JSONValue] = [:]
        for id in Set(a.keys).union(b.keys) {
            let e: JSONValue
            switch (a[id], b[id]) {
            case let (x?, y?): e = pickBookmark(x, y)
            case let (x?, nil): e = x
            case let (nil, y?): e = y
            default: continue
            }
            if SyncDocument.isTombstone(e) && SyncDocument.bookmarkTs(e) < cutoff { continue }
            out[id] = e
        }
        return out
    }

    /// `thumbBudget` in src/bg/sync.js: once `total` characters of thumbnails are used, older live
    /// bookmarks are written without theirs (newest first; equal times by id).
    static func thumbBudget(_ map: [String: JSONValue], total: Int = SyncDocument.thumbsTotal) -> [String: JSONValue] {
        var out = map
        var left = total
        let live = map.values.filter { !SyncDocument.isTombstone($0) && $0["thumb"]?.stringValue != nil }
            .sorted { a, b in
                let ta = SyncDocument.bookmarkTs(a), tb = SyncDocument.bookmarkTs(b)
                if ta != tb { return ta > tb }
                return Array((a["id"]?.stringValue ?? "").utf16).lexicographicallyPrecedes(Array((b["id"]?.stringValue ?? "").utf16))
            }
        for b in live {
            guard let n = b["thumb"]?.stringValue?.utf16.count, let id = b["id"]?.stringValue else { continue }
            if n <= left { left -= n; continue }
            var o = b.objectValue ?? [:]
            o["thumb"] = nil
            out[id] = .object(o)
        }
        return out
    }

    /// Larger ts; on a tie the removal, then the larger stable JSON (as `pickBookmark` in src/bg/sync.js).
    static func pickBookmark(_ a: JSONValue, _ b: JSONValue) -> JSONValue {
        let ta = SyncDocument.bookmarkTs(a), tb = SyncDocument.bookmarkTs(b)
        if ta != tb { return ta > tb ? a : b }
        let da = SyncDocument.isTombstone(a), db = SyncDocument.isTombstone(b)
        if da != db { return da ? a : b }
        return Array(StableJSON.string(a).utf16).lexicographicallyPrecedes(Array(StableJSON.string(b).utf16)) ? b : a
    }

    /// How many word entries of `after` differ from `before` (for "pulled"/"pushed" counts).
    static func changedWords(from before: SyncDocument, to after: SyncDocument) -> Int {
        var n = 0
        for (lang, list) in after.words {
            let old = before.words[lang] ?? [:]
            for (word, e) in list where old[word] != e { n += 1 }
        }
        return n
    }
}

/// JavaScript's `stable()` from src/bg/sync.js: JSON with sorted keys, numbers and strings written the
/// way JSON.stringify writes them. Only used to break exact ties the same way the extension does.
enum StableJSON {
    static func string(_ v: JSONValue) -> String {
        switch v {
        case .null: return "null"
        case .bool(let b): return b ? "true" : "false"
        case .number(let n): return number(n)
        case .string(let s): return quote(s)
        case .array(let a): return "[" + a.map(string).joined(separator: ",") + "]"
        case .object(let o):
            // JS sorts keys by UTF-16 code units.
            let keys = o.keys.sorted { Array($0.utf16).lexicographicallyPrecedes(Array($1.utf16)) }
            return "{" + keys.map { quote($0) + ":" + string(o[$0]!) }.joined(separator: ",") + "}"
        }
    }

    static func number(_ n: Double) -> String {
        guard n.isFinite else { return "null" }
        if n == n.rounded(), abs(n) < 9_007_199_254_740_992 { return String(Int64(n)) }
        return "\(n)"
    }

    static func quote(_ s: String) -> String {
        var out = "\""
        for u in s.unicodeScalars {
            switch u {
            case "\"": out += "\\\""
            case "\\": out += "\\\\"
            case "\n": out += "\\n"
            case "\r": out += "\\r"
            case "\t": out += "\\t"
            case "\u{08}": out += "\\b"
            case "\u{0C}": out += "\\f"
            default:
                if u.value < 0x20 { out += String(format: "\\u%04x", u.value) } else { out.unicodeScalars.append(u) }
            }
        }
        return out + "\""
    }
}
