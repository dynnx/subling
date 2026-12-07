import Foundation

/// One word's state in the sync document: `[status, ts]` (docs/SYNC.md).
struct WordEntry: Hashable, Sendable {
    var status: Int   // 0 new/removed (tombstone), 1 learning, 2 known, 3 ignored
    var ts: Int64     // ms since 1970 of the last change
}

enum WordStatus: Int, CaseIterable, Identifiable, Sendable {
    case new = 0, learning = 1, known = 2, ignored = 3
    var id: Int { rawValue }
}

/// The `subling-sync.json` document, version 1. See docs/SYNC.md.
struct SyncDocument: Equatable, Sendable {
    static let format = "subling-sync"
    static let version = 1
    static let fileName = "subling-sync.json"

    var updated: Int64 = 0
    /// words[lang][word] — lang is a normalised code, word a normalised word.
    var words: [String: [String: WordEntry]] = [:]
    /// Portable settings, kept whole. `_ts` says when they last changed.
    var settings: [String: JSONValue] = [:]
    /// Anki cards made where Anki can't be reached (`{ id, ts, from, note }`).
    var cards: [JSONValue] = []
    /// Card id → when a desktop browser added it to Anki.
    var sentCards: [String: Int64] = [:]
    /// Saved subtitle lines by id, kept as raw JSON (tombstones `{ id, ts, deleted: true }` included).
    var bookmarks: [String: JSONValue] = [:]
    /// Top-level keys this version does not know; kept as they are.
    var extra: [String: JSONValue] = [:]
    /// The version the document was written with (a newer one means: don't overwrite).
    var sourceVersion: Int = SyncDocument.version

    var settingsTs: Int64 { settings["_ts"]?.int64Value ?? 0 }

    static let knownKeys: Set<String> = ["format", "version", "updated", "words", "settings", "cards", "sentCards", "bookmarks"]

    enum ParseError: LocalizedError {
        case notSublingDocument
        var errorDescription: String? { "The sync file is not a Subling sync document." }
    }

    init() {}

    init(json: JSONValue) throws {
        guard let root = json.objectValue else { throw ParseError.notSublingDocument }
        if let f = root["format"]?.stringValue, f != SyncDocument.format { throw ParseError.notSublingDocument }
        sourceVersion = Int(root["version"]?.int64Value ?? 1)
        updated = root["updated"]?.int64Value ?? 0
        for (lang, value) in root["words"]?.objectValue ?? [:] {
            var list: [String: WordEntry] = [:]
            for (word, pair) in value.objectValue ?? [:] {
                // [status, ts]. Like the extension: anything else is dropped, unknown statuses read as 0.
                guard !word.isEmpty, let arr = pair.arrayValue else { continue }
                let s = Int(arr.first?.int64Value ?? 0)
                list[word] = WordEntry(status: (0...3).contains(s) ? s : 0, ts: arr.count > 1 ? (arr[1].int64Value ?? 0) : 0)
            }
            if !list.isEmpty { words[lang] = list }
        }
        settings = root["settings"]?.objectValue ?? [:]
        cards = (root["cards"]?.arrayValue ?? []).filter { $0["id"]?.stringValue != nil }
        for (id, ts) in root["sentCards"]?.objectValue ?? [:] {
            if let t = ts.int64Value { sentCards[id] = t }
        }
        for (id, b) in root["bookmarks"]?.objectValue ?? [:] {
            // Like the extension: read into the stored shape; an entry must be readable and its id its key.
            guard let c = SyncDocument.cleanBookmark(b), c["id"]?.stringValue == id else { continue }
            bookmarks[id] = c
        }
        for (k, v) in root where !SyncDocument.knownKeys.contains(k) { extra[k] = v }
    }

    init(data: Data) throws {
        try self.init(json: JSONValue.parse(data))
    }

    var json: JSONValue {
        var root = extra
        root["format"] = .string(SyncDocument.format)
        root["version"] = .number(Double(max(sourceVersion, SyncDocument.version)))
        root["updated"] = .number(Double(updated))
        var w: [String: JSONValue] = [:]
        for (lang, list) in words where !list.isEmpty {
            var o: [String: JSONValue] = [:]
            for (word, e) in list { o[word] = .array([.number(Double(e.status)), .number(Double(e.ts))]) }
            w[lang] = .object(o)
        }
        root["words"] = .object(w)
        root["settings"] = settings.isEmpty ? .null : .object(settings)
        root["cards"] = .array(cards)
        root["sentCards"] = .object(sentCards.mapValues { .number(Double($0)) })
        root["bookmarks"] = .object(bookmarks)
        return .object(root)
    }

    func data(pretty: Bool = false) throws -> Data { try json.data(pretty: pretty) }

    /// Same content, ignoring `updated` (docs/SYNC.md: write only when the merge changed something).
    func sameContent(as other: SyncDocument) -> Bool {
        words == other.words && settings == other.settings && cards == other.cards
            && sentCards == other.sentCards && bookmarks == other.bookmarks && extra == other.extra
    }

    // MARK: words

    func status(of word: String, in lang: String) -> Int { words[lang]?[word]?.status ?? 0 }

    mutating func setStatus(_ status: Int, of word: String, in lang: String, at ts: Int64) {
        var list = words[lang] ?? [:]
        list[word] = WordEntry(status: status, ts: ts)
        words[lang] = list
    }

    // MARK: bookmarks

    /// Largest thumbnail data URL that travels in the gist (characters); bigger ones stay on their device.
    static let thumbMax = 16_384
    /// All thumbnails in the gist together (characters): the newest bookmarks keep theirs.
    static let thumbsTotal = 3_000_000

    /// `cleanBookmark` in src/bg/sync.js: a bookmark in its stored and synced shape (known fields only,
    /// strings cut to their limits, times rounded to ms), a removal as `{ id, ts, deleted: true }`,
    /// or nil when it can't be read (no id, id over 64 characters, no http(s) address).
    static func cleanBookmark(_ b: JSONValue, thumbMax: Int = thumbMax) -> JSONValue? {
        guard let o = b.objectValue, case .string(let id)? = o["id"], !id.isEmpty, id.utf16.count <= 64 else { return nil }
        let ts = JS.num(o["ts"])
        if JS.truthy(o["deleted"]) { return .object(["id": .string(id), "ts": .number(ts), "deleted": .bool(true)]) }
        let url = JS.str(o["url"], 2048)
        guard url.range(of: "^https?://", options: [.regularExpression, .caseInsensitive]) != nil else { return nil }
        let time = max(0, JS.num(o["time"]))
        let key = JS.str(o["key"], 2048)
        var out: [String: JSONValue] = [
            "id": .string(id),
            "ts": .number(ts),
            "key": .string(key.isEmpty ? VideoKey.of(url) : key),
            "url": .string(url),
            "title": .string(JS.str(o["title"], 300)),
            "site": .string(JS.str(o["site"], 40)),
            "time": .number(JS.round3(time)),
            "end": .number(JS.round3(max(time, JS.num(o["end"])))),
            "text": .string(JS.str(o["text"], 1000)),
            "translation": .string(JS.str(o["translation"], 1000)),
            "lang": .string(JS.str(o["lang"], 16)),
        ]
        if case .string(let thumb)? = o["thumb"], thumb.utf16.count <= thumbMax,
           thumb.range(of: "^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$", options: .regularExpression) != nil {
            out["thumb"] = .string(thumb)
        }
        return .object(out)
    }

    static func bookmarkTs(_ b: JSONValue) -> Int64 { b["ts"]?.int64Value ?? 0 }
    static func isTombstone(_ b: JSONValue) -> Bool { b["deleted"]?.boolValue == true }

    /// Live bookmarks (tombstones and unreadable entries left out).
    var liveBookmarks: [Bookmark] { bookmarks.values.compactMap(Bookmark.init(json:)) }

    mutating func removeBookmark(_ id: String, at ts: Int64) {
        guard bookmarks[id] != nil else { return }
        bookmarks[id] = Bookmark.tombstone(id: id, ts: max(ts, SyncDocument.bookmarkTs(bookmarks[id]!) + 1))
    }

    /// Cards still waiting for a desktop browser to add them to Anki.
    var pendingCards: Int {
        cards.filter { c in c["id"]?.stringValue.map { sentCards[$0] == nil } ?? false }.count
    }
}

/// JavaScript's coercions as src/bg/sync.js uses them, so both sides read odd input the same way.
enum JS {
    /// `num(v)`: a finite number, else 0.
    static func num(_ v: JSONValue?) -> Double {
        if case .number(let n)? = v, n.isFinite { return n }
        return 0
    }

    /// `str(v, max)`: a string cut to `max` UTF-16 code units, else "".
    static func str(_ v: JSONValue?, _ max: Int) -> String {
        guard case .string(let s)? = v else { return "" }
        return s.utf16.count <= max ? s : String(decoding: Array(s.utf16.prefix(max)), as: UTF16.self)
    }

    /// `!!v`.
    static func truthy(_ v: JSONValue?) -> Bool {
        switch v {
        case .none, .some(.null): return false
        case .some(.bool(let b)): return b
        case .some(.number(let n)): return n != 0 && !n.isNaN
        case .some(.string(let s)): return !s.isEmpty
        default: return true
        }
    }

    /// `Math.round(x * 1000) / 1000` for x ≥ 0.
    static func round3(_ x: Double) -> Double { (x * 1000).rounded(.toNearestOrAwayFromZero) / 1000 }
}
