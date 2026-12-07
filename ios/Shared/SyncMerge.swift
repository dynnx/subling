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

        // Unknown top-level keys: remote first, local fills gaps.
        out.extra = remote.extra.merging(local.extra) { r, _ in r }
        return out
    }

    static func pick(_ a: WordEntry, _ b: WordEntry) -> WordEntry {
        if a.ts != b.ts { return a.ts > b.ts ? a : b }
        return a.status >= b.status ? a : b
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
