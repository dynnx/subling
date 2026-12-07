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
    /// Top-level keys this version does not know; kept as they are.
    var extra: [String: JSONValue] = [:]
    /// The version the document was written with (a newer one means: don't overwrite).
    var sourceVersion: Int = SyncDocument.version

    var settingsTs: Int64 { settings["_ts"]?.int64Value ?? 0 }

    static let knownKeys: Set<String> = ["format", "version", "updated", "words", "settings", "cards", "sentCards"]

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
        return .object(root)
    }

    func data(pretty: Bool = false) throws -> Data { try json.data(pretty: pretty) }

    /// Same content, ignoring `updated` (docs/SYNC.md: write only when the merge changed something).
    func sameContent(as other: SyncDocument) -> Bool {
        words == other.words && settings == other.settings && cards == other.cards
            && sentCards == other.sentCards && extra == other.extra
    }

    // MARK: words

    func status(of word: String, in lang: String) -> Int { words[lang]?[word]?.status ?? 0 }

    mutating func setStatus(_ status: Int, of word: String, in lang: String, at ts: Int64) {
        var list = words[lang] ?? [:]
        list[word] = WordEntry(status: status, ts: ts)
        words[lang] = list
    }

    /// Cards still waiting for a desktop browser to add them to Anki.
    var pendingCards: Int {
        cards.filter { c in c["id"]?.stringValue.map { sentCards[$0] == nil } ?? false }.count
    }
}
