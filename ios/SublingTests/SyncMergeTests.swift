import XCTest

/// The merge rules of docs/SYNC.md.
final class SyncMergeTests: XCTestCase {
    let now: Int64 = 1_765_100_000_000
    let day: Int64 = 86_400_000

    private func doc(_ words: [String: [String: (Int, Int64)]] = [:], settings: [String: JSONValue] = [:],
                     cards: [JSONValue] = [], sent: [String: Int64] = [:]) -> SyncDocument {
        var d = SyncDocument()
        for (lang, list) in words { for (w, e) in list { d.setStatus(e.0, of: w, in: lang, at: e.1) } }
        d.settings = settings
        d.cards = cards
        d.sentCards = sent
        return d
    }

    private func card(_ id: String, _ ts: Int64) -> JSONValue {
        .object(["id": .string(id), "ts": .number(Double(ts)), "from": .string("iphone"), "note": .object(["deck": .string("Subling")])])
    }

    func testNewerWordWins() {
        let local = doc(["es": ["perro": (1, now - 10)]])
        let remote = doc(["es": ["perro": (2, now - 20), "gato": (1, now - 5)]])
        let m = SyncMerge.merge(local: local, remote: remote, now: now)
        XCTAssertEqual(m.words["es"]?["perro"], WordEntry(status: 1, ts: now - 10))
        XCTAssertEqual(m.words["es"]?["gato"], WordEntry(status: 1, ts: now - 5))
    }

    func testTieGoesToHigherStatus() {
        let m = SyncMerge.merge(local: doc(["es": ["a": (1, now)]]), remote: doc(["es": ["a": (3, now)]]), now: now)
        XCTAssertEqual(m.words["es"]?["a"]?.status, 3)
        let m2 = SyncMerge.merge(local: doc(["es": ["a": (3, now)]]), remote: doc(["es": ["a": (1, now)]]), now: now)
        XCTAssertEqual(m2.words["es"]?["a"]?.status, 3)
    }

    func testTombstoneBeatsOlderStatus() {
        let local = doc(["es": ["perro": (0, now)]])
        let remote = doc(["es": ["perro": (2, now - day)]])
        let m = SyncMerge.merge(local: local, remote: remote, now: now)
        XCTAssertEqual(m.words["es"]?["perro"], WordEntry(status: 0, ts: now))
    }

    func testOlderTombstoneLoses() {
        let local = doc(["es": ["perro": (0, now - day)]])
        let remote = doc(["es": ["perro": (2, now)]])
        XCTAssertEqual(SyncMerge.merge(local: local, remote: remote, now: now).words["es"]?["perro"]?.status, 2)
    }

    func testSettingsNewerWholeObjectWins() {
        let local = doc(settings: ["_ts": .number(Double(now)), "targetLang": .string("ja")])
        let remote = doc(settings: ["_ts": .number(Double(now - 1)), "targetLang": .string("es"), "ankiDeck": .string("X")])
        let m = SyncMerge.merge(local: local, remote: remote, now: now)
        XCTAssertEqual(m.settings["targetLang"], .string("ja"))
        XCTAssertEqual(m.settings["_ts"], .number(Double(now)))
        XCTAssertEqual(m.settings["ankiDeck"], .string("X"), "keys only the older side has are kept, as in src/bg/sync.js")
        let m2 = SyncMerge.merge(local: remote, remote: local, now: now)
        XCTAssertEqual(m2.settings, local.settings, "older local settings: the remote copy is kept")
        let tie = SyncMerge.merge(local: doc(settings: ["_ts": .number(5), "a": .string("l")]), remote: doc(settings: ["_ts": .number(5), "a": .string("r")]), now: now)
        XCTAssertEqual(tie.settings["a"], .string("r"))
    }

    func testCardsUnionMinusSent() {
        let local = doc(cards: [card("a", now - 100), card("b", now - 50)])
        let remote = doc(cards: [card("b", now - 50), card("c", now - 10)], sent: ["a": now - 5])
        let m = SyncMerge.merge(local: local, remote: remote, now: now)
        XCTAssertEqual(m.cards.compactMap { $0["id"]?.stringValue }, ["b", "c"])
        XCTAssertEqual(m.sentCards["a"], now - 5)
        XCTAssertEqual(m.pendingCards, 2)
    }

    func testOldCardsAndSentEntriesDropped() {
        let noTime: JSONValue = .object(["id": .string("undated")])
        let local = doc(cards: [card("old", now - 31 * day), card("new", now - day), noTime], sent: ["x": now - 31 * day, "y": now - day])
        let m = SyncMerge.merge(local: local, remote: SyncDocument(), now: now)
        XCTAssertEqual(m.cards.compactMap { $0["id"]?.stringValue }, ["undated", "new"])
        XCTAssertEqual(Set(m.sentCards.keys), ["y"])
    }

    func testIdempotentAndCommutativeForWords() {
        let a = doc(["es": ["a": (1, 5), "b": (2, 9)], "ja": ["x": (1, 1)]], settings: ["_ts": .number(3)])
        let b = doc(["es": ["a": (2, 7), "c": (3, 2)]], settings: ["_ts": .number(4)], cards: [card("k", now)])
        let ab = SyncMerge.merge(local: a, remote: b, now: now)
        let ba = SyncMerge.merge(local: b, remote: a, now: now)
        XCTAssertEqual(ab.words, ba.words)
        XCTAssertEqual(ab.settings, ba.settings)
        XCTAssertEqual(ab.cards, ba.cards)
        let again = SyncMerge.merge(local: ab, remote: ab, now: now)
        XCTAssertTrue(again.sameContent(as: ab))
        XCTAssertTrue(SyncMerge.merge(local: ab, remote: b, now: now).sameContent(as: ab))
    }

    func testNothingToWriteWhenRemoteAlreadyHasEverything() {
        let remote = doc(["es": ["a": (2, 10)]], settings: ["_ts": .number(5)])
        let local = doc(["es": ["a": (1, 3)]])
        let m = SyncMerge.merge(local: local, remote: remote, now: now)
        XCTAssertTrue(m.sameContent(as: remote))
    }
}

/// Reading and writing the JSON document.
final class SyncDocumentTests: XCTestCase {
    let sample = """
    {
      "format": "subling-sync",
      "version": 1,
      "updated": 1765100000000,
      "words": { "es": { "perro": [2, 1765100000000], "cocina": [1, 1765000000000], "gato": [0, 1765050000000] } },
      "settings": { "_ts": 1765100000000, "targetLang": "es", "nativeLang": "en", "subtitleScale": 1.25, "ankiDeckByLang": { "es": "Spanish" } },
      "cards": [ { "id": "k9x2", "ts": 1765100000000, "from": "iphone", "note": { "deck": "Spanish", "fields": { "Word": "perro" } } } ],
      "sentCards": { "zz": 1765100500000 },
      "future": { "kept": true }
    }
    """

    func testParse() throws {
        let d = try SyncDocument(data: Data(sample.utf8))
        XCTAssertEqual(d.updated, 1_765_100_000_000)
        XCTAssertEqual(d.words["es"]?["perro"], WordEntry(status: 2, ts: 1_765_100_000_000))
        XCTAssertEqual(d.words["es"]?["gato"]?.status, 0)
        XCTAssertEqual(d.settingsTs, 1_765_100_000_000)
        XCTAssertEqual(d.settings["subtitleScale"], .number(1.25))
        XCTAssertEqual(d.cards.count, 1)
        XCTAssertEqual(d.sentCards["zz"], 1_765_100_500_000)
        XCTAssertEqual(d.extra["future"], .object(["kept": .bool(true)]))
    }

    func testRoundTripKeepsEverything() throws {
        let d = try SyncDocument(data: Data(sample.utf8))
        let out = try d.data()
        let text = String(decoding: out, as: UTF8.self)
        XCTAssertTrue(text.contains("\"perro\":[2,1765100000000]"), text)
        XCTAssertTrue(text.contains("\"subtitleScale\":1.25"), text)
        XCTAssertTrue(text.contains("\"format\":\"subling-sync\""))
        XCTAssertFalse(text.contains("1765100000000.0"))
        XCTAssertEqual(try SyncDocument(data: out), d)
    }

    func testRejectsOtherFiles() {
        XCTAssertThrowsError(try SyncDocument(data: Data(#"{"format":"something-else"}"#.utf8)))
        XCTAssertThrowsError(try SyncDocument(data: Data("[1,2]".utf8)))
    }

    func testOddEntriesReadLikeTheExtension() throws {
        let d = try SyncDocument(data: Data(#"{"format":"subling-sync","version":1,"words":{"es":{"a":7,"b":[9,5],"c":[2,6]}},"settings":null}"#.utf8))
        XCTAssertNil(d.words["es"]?["a"], "bare numbers are dropped")
        XCTAssertEqual(d.words["es"]?["b"], WordEntry(status: 0, ts: 5))
        XCTAssertEqual(d.words["es"]?["c"], WordEntry(status: 2, ts: 6))
        XCTAssertTrue(d.settings.isEmpty)
        XCTAssertTrue(String(decoding: try SyncDocument().data(), as: UTF8.self).contains("\"settings\":null"))
    }

    func testNewerVersionIsRemembered() throws {
        let d = try SyncDocument(data: Data(#"{"format":"subling-sync","version":2,"words":{}}"#.utf8))
        XCTAssertEqual(d.sourceVersion, 2)
    }

    func testWordNormalizerMatchesExtension() {
        XCTAssertEqual(WordNormalizer.normalize("  ¡Perro! ", lang: "es"), "perro")
        XCTAssertEqual(WordNormalizer.normalize("İstanbul", lang: "tr"), "istanbul")
        XCTAssertEqual(WordNormalizer.normalize("「勉強」", lang: "ja"), "勉強")
        XCTAssertEqual(WordNormalizer.normalize("...", lang: "en"), "")
    }
}

/// The Swift merge must give exactly what the extension's merge (src/bg/sync.js) gives.
/// Fixtures come from `node ios/scripts/merge-fixtures.mjs`.
final class MergeParityTests: XCTestCase {
    func testSameResultsAsExtension() throws {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "merge-cases", withExtension: "json"))
        let cases = try XCTUnwrap(JSONValue.parse(Data(contentsOf: url)).arrayValue)
        XCTAssertGreaterThan(cases.count, 100)
        for (i, c) in cases.enumerated() {
            let local = try SyncDocument(json: XCTUnwrap(c["local"]))
            let remote = try SyncDocument(json: XCTUnwrap(c["remote"]))
            let expected = try SyncDocument(json: XCTUnwrap(c["merged"]))
            let now = try XCTUnwrap(c["now"]?.int64Value)
            let m = SyncMerge.merge(local: local, remote: remote, now: now)
            XCTAssertEqual(m.words, expected.words, "case \(i): words")
            XCTAssertEqual(m.settings, expected.settings, "case \(i): settings")
            XCTAssertEqual(m.cards, expected.cards, "case \(i): cards")
            XCTAssertEqual(m.sentCards, expected.sentCards, "case \(i): sentCards")
            XCTAssertEqual(m.updated, expected.updated, "case \(i): updated")
        }
    }
}
