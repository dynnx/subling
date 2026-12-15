import JavaScriptCore
import XCTest

/// The native settings against the extension's own files (src/shared/settings.js), backups and word lists.
final class SettingsTests: XCTestCase {
    private func extensionValue(_ expression: String) throws -> JSONValue {
        let js = try XCTUnwrap(JSContext())
        let src = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../src/shared").standardizedFileURL
        for f in ["langs", "settings"] { js.evaluateScript(try String(contentsOf: src.appendingPathComponent("\(f).js"), encoding: .utf8)) }
        return try JSONValue.parse(Data(try XCTUnwrap(js.evaluateScript("JSON.stringify(\(expression))")?.toString()).utf8))
    }

    func testEverySettingExistsWithAValueItsControlCanShow() throws {
        let defaults = try XCTUnwrap(try extensionValue("SL.DEFAULTS").objectValue)
        let values = SettingValues(stored: [:], defaults: defaults)
        var keys = Set<String>()
        for item in SettingsPage.allCases.flatMap(\.groups).flatMap(\.items) {
            XCTAssertTrue(keys.insert(item.key).inserted, "\(item.key) is on two screens")
            // (onlyNew came to customMode later; it isn't in the defaults and reads as off.)
            if item.key == "customMode.onlyNew" { continue }
            let v = values[item.key]
            switch item.control {
            case .toggle: XCTAssertNotNil(v.boolValue, item.key)
            case .onOff(let on, let off): XCTAssertTrue([on, off].contains(v.stringValue), item.key)
            case .pick(let choices): XCTAssertTrue(choices.contains { $0.value == v }, item.key)
            case .percent(let r, _, _), .seconds(let r, _, _, _), .pixels(let r, _): XCTAssertTrue(r.contains(try XCTUnwrap(v.doubleValue, item.key)), item.key)
            case .member: XCTAssertNotNil(v.arrayValue, item.key)
            case .text, .color, .playMode: XCTAssertNotNil(v.stringValue, item.key)
            }
            for k in item.also.keys { XCTAssertNotNil(defaults[k], k) }
        }
    }

    func testStoredValuesWinOverDefaults() {
        let v = SettingValues(stored: ["a": .bool(true), "m": .object(["x": .bool(true)])], defaults: ["a": .bool(false), "m": .object(["x": .bool(false), "y": .string("z")])])
        XCTAssertTrue(v.bool("a"))
        XCTAssertTrue(v.bool("m.x"))
        XCTAssertEqual(v.string("m.y"), "z")
        XCTAssertEqual(v["nope"], .null)
    }

    func testCorrectedWords() throws {
        let v = try JSONValue.parse(Data(#"{"fr":{"twitch:mawkzy_":{"toun":"Tounsy","roquette":"Rocket"},"*":{"a":"b"}},"zh-TW":{"*":{"x":"y"}}}"#.utf8))
        let all = WordFix.all(v)
        XCTAssertEqual(all.map(\.heard), ["a", "roquette", "toun", "x"])
        XCTAssertEqual(all[2].place, "mawkzy_")
        let left = all.dropFirst(2).reduce(v) { WordFix.remove($1, from: $0) }
        XCTAssertEqual(left, try JSONValue.parse(Data(#"{"fr":{"twitch:mawkzy_":{"roquette":"Rocket"},"*":{"a":"b"}}}"#.utf8)))
        XCTAssertTrue(WordFix.all(.null).isEmpty)
    }

    func testSecretsMatchTheExtension() throws {
        for k in ["deeplKey", "libreKey", "ankiKey", "myApiKey", "syncToken", "keyPrev", "targetLang", "ankiDeck"] {
            XCTAssertEqual(JSONValue.bool(Backup.secret(k)), try extensionValue("SL.isSecretSetting('\(k)')"), k)
        }
    }

    func testRestoreKeepsWhatIsHere() throws {
        let here: [String: JSONValue] = [
            "w:es": .object(["hola": .number(2)]),
            "bookmarks": .object(["a": .object(["ts": .number(5)]), "b": .object(["ts": .number(9)])]),
        ]
        let out = Backup.merge([
            "w:es": .object(["hola": .number(1), "gato": .number(1)]),
            "bookmarks": .object(["a": .object(["ts": .number(7)]), "b": .object(["ts": .number(3)]), "c": .object([:]), "d": .null]),
            "wt:es": .object([:]), "syncConfig": .object(["token": .string("x")]), "ankiQueue": .array([]), "deck": .object([:]),
            "history": .array([]),
        ]) { here[$0] }
        XCTAssertEqual(Set(out.keys), ["w:es", "bookmarks", "history"])
        XCTAssertEqual(out["w:es"], .object(["hola": .number(2), "gato": .number(1)]))
        XCTAssertEqual(out["bookmarks"]?["a"]?["ts"], .number(7))
        XCTAssertEqual(out["bookmarks"]?["b"]?["ts"], .number(9))
        XCTAssertEqual(Set(try XCTUnwrap(out["bookmarks"]?.objectValue).keys), ["a", "b", "c"])
    }

    func testWordListReading() {
        XCTAssertEqual(WordList.parse("\u{FEFF}word,status\r\n\"uno, dos\",Known\r\ntres\tx\r\n\"say \"\"hi\"\"\",1\r\n\r\n cuatro ; y"), ["uno, dos", "tres", "say \"hi\"", "cuatro"])
    }
}
