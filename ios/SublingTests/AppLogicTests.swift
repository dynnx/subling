import XCTest

/// When the daily reminders come (ReminderSchedule, used by Reminders.swift).
final class ReminderScheduleTests: XCTestCase {
    private func calendar(_ zone: String) -> Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: zone)!
        return c
    }

    private func date(_ s: String, _ cal: Calendar) -> Date {
        let f = DateFormatter()
        f.calendar = cal
        f.timeZone = cal.timeZone
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd HH:mm"
        return f.date(from: s)!
    }

    func testAWeekAtTheChosenTime() {
        let cal = calendar("Europe/Madrid")
        let slots = ReminderSchedule.slots(minutes: 19 * 60, days: 7, now: date("2026-05-04 08:00", cal), calendar: cal)
        XCTAssertEqual(slots.map(\.index), Array(0..<7))
        XCTAssertEqual(slots.first?.date, date("2026-05-04 19:00", cal))
        XCTAssertEqual(slots.last?.date, date("2026-05-10 19:00", cal))
    }

    func testTodayIsSkippedOnceTheTimeHasPassed() {
        let cal = calendar("Europe/Madrid")
        let late = ReminderSchedule.slots(minutes: 19 * 60, days: 7, now: date("2026-05-04 21:30", cal), calendar: cal)
        XCTAssertEqual(late.map(\.index), Array(1..<7))
        // Less than a minute away counts as passed: iOS might not deliver it.
        let close = ReminderSchedule.slots(minutes: 19 * 60, days: 7, now: date("2026-05-04 19:00", cal).addingTimeInterval(-30), calendar: cal)
        XCTAssertEqual(close.first?.index, 1)
    }

    func testClocksGoingForwardOrBack() {
        // Europe/Madrid: 2026-03-29 02:00 → 03:00; 2026-10-25 03:00 → 02:00.
        let cal = calendar("Europe/Madrid")
        let spring = ReminderSchedule.slots(minutes: 2 * 60 + 30, days: 3, now: date("2026-03-28 12:00", cal), calendar: cal)
        XCTAssertEqual(spring.map(\.index), [1, 2], "the skipped hour still gets a reminder that day")
        XCTAssertTrue(cal.isDate(spring[0].date, inSameDayAs: date("2026-03-29 12:00", cal)))
        let autumn = ReminderSchedule.slots(minutes: 19 * 60, days: 3, now: date("2026-10-24 12:00", cal), calendar: cal)
        XCTAssertEqual(autumn.map { cal.component(.hour, from: $0.date) }, [19, 19, 19])
        XCTAssertEqual(autumn[1].date.timeIntervalSince(autumn[0].date), 25 * 3600)
    }

    func testTriggerFollowsTheWallClock() {
        let cal = calendar("America/New_York")
        let fire = date("2026-05-04 19:00", cal)
        let c = ReminderSchedule.components(of: fire, calendar: cal)
        XCTAssertNil(c.timeZone, "no time zone: 19:00 stays 19:00 wherever the iPhone is")
        XCTAssertEqual([c.year, c.month, c.day, c.hour, c.minute], [2026, 5, 4, 19, 0])
    }

    func testOddInput() {
        let cal = calendar("UTC")
        let now = date("2026-05-04 00:00", cal)
        XCTAssertTrue(ReminderSchedule.slots(minutes: 600, days: 0, now: now, calendar: cal).isEmpty)
        XCTAssertEqual(ReminderSchedule.slots(minutes: 99_999, days: 1, now: now, calendar: cal).first?.date, date("2026-05-04 23:59", cal))
        XCTAssertEqual(ReminderSchedule.slots(minutes: -5, days: 2, now: now, calendar: cal).map(\.index), [1])
    }
}

/// The app's storage file (StorageStore): saved, read back, and never written over when unreadable.
@MainActor
final class StorageStoreTests: XCTestCase {
    private var dir: URL!
    private var file: URL { dir.appendingPathComponent("subling-storage.json") }

    override func setUp() async throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("storage-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }

    override func tearDown() async throws {
        try? FileManager.default.setAttributes([.posixPermissions: 0o644], ofItemAtPath: file.path)
        try? FileManager.default.removeItem(at: dir)
    }

    func testSavesAndReadsBack() {
        let a = StorageStore(fileURL: file)
        XCTAssertNotNil(a.set("local", items: ["w:es": #"{"hola":2}"#]))
        XCTAssertNotNil(a.set("session", items: ["tmp": "1"]))
        a.save()
        let b = StorageStore(fileURL: file)
        XCTAssertEqual(b.text("local", "w:es"), #"{"hola":2}"#)
        XCTAssertNil(b.text("session", "tmp"), "session storage isn't saved")
    }

    func testChangePayloads() {
        let s = StorageStore(fileURL: file)
        XCTAssertEqual(s.set("local", items: ["k": "1"]), #"{"k":{"newValue":1}}"#)
        XCTAssertNil(s.set("local", items: ["k": "1"]), "nothing changed")
        XCTAssertEqual(s.set("local", items: ["k": "2"]), #"{"k":{"oldValue":1,"newValue":2}}"#)
        XCTAssertEqual(s.remove("local", keys: ["k", "missing"]), #"{"k":{"oldValue":2}}"#)
        XCTAssertNil(s.set("nope", items: ["k": "1"]))
        XCTAssertEqual(s.getJSON("local", keys: nil), "{}")
    }

    func testUndecodableFileIsKeptAside() throws {
        try Data("{not json".utf8).write(to: file)
        let s = StorageStore(fileURL: file)
        XCTAssertNil(s.text("local", "w:es"))
        _ = s.set("local", items: ["w:es": "{}"])
        s.save()
        let names = try FileManager.default.contentsOfDirectory(atPath: dir.path)
        let aside = names.filter { $0.hasPrefix("subling-storage.unreadable-") }
        XCTAssertEqual(aside.count, 1)
        XCTAssertEqual(try String(contentsOf: dir.appendingPathComponent(aside[0]), encoding: .utf8), "{not json")
        XCTAssertEqual(StorageStore(fileURL: file).text("local", "w:es"), "{}")
    }

    func testFileThatCantBeOpenedIsNotWrittenOver() throws {
        let first = StorageStore(fileURL: file)
        _ = first.set("local", items: ["w:es": #"{"hola":2}"#, "bookmarks": #"{"a":1}"#, "old": "1"])
        first.save()
        // Like a protected file before the first unlock.
        try FileManager.default.setAttributes([.posixPermissions: 0], ofItemAtPath: file.path)
        let s = StorageStore(fileURL: file)
        XCTAssertTrue(s.loadPending)
        var told: [String: Set<String>] = [:]
        s.observers.append { area, keys in told[area, default: []].formUnion(keys) }
        _ = s.set("local", items: ["w:fr": #"{"oui":1}"#])
        _ = s.set("local", items: ["old": "2"])
        _ = s.remove("local", keys: ["old"])
        s.save() // still can't be read: nothing written
        try FileManager.default.setAttributes([.posixPermissions: 0o644], ofItemAtPath: file.path)
        XCTAssertEqual(StorageStore(fileURL: file).text("local", "w:es"), #"{"hola":2}"#)
        told = [:]
        s.save() // readable now: the file, with this session's changes on top
        XCTAssertFalse(s.loadPending)
        XCTAssertEqual(s.text("local", "w:es"), #"{"hola":2}"#)
        XCTAssertEqual(s.text("local", "w:fr"), #"{"oui":1}"#)
        XCTAssertNil(s.text("local", "old"), "removed in this session")
        XCTAssertEqual(told["local"], ["w:es", "bookmarks"], "the screens hear about what came from the file")
        let back = StorageStore(fileURL: file)
        XCTAssertEqual(back.text("local", "w:es"), #"{"hola":2}"#)
        XCTAssertEqual(back.text("local", "bookmarks"), #"{"a":1}"#)
        XCTAssertEqual(back.text("local", "w:fr"), #"{"oui":1}"#)
        XCTAssertNil(back.text("local", "old"))
    }

    func testQuoteMatchesJSON() throws {
        let s = "a\"b\\c\nd\u{1}e\u{2028}é"
        let q = StorageStore.quote(s)
        XCTAssertEqual(try JSONSerialization.jsonObject(with: Data(q.utf8), options: .fragmentsAllowed) as? String, s)
    }
}

final class BookmarkTimeTests: XCTestCase {
    func testHugeOrOddTimesDontCrash() {
        XCTAssertEqual(Bookmark.clock(83), "1:23")
        XCTAssertEqual(Bookmark.clock(3723), "1:02:03")
        XCTAssertEqual(Bookmark.clock(-4), "0:00")
        XCTAssertEqual(Bookmark.clock(.nan), "0:00")
        XCTAssertEqual(Bookmark.clock(.infinity), "0:00")
        XCTAssertEqual(Bookmark.clock(1e300), "8784:00:00")
        let url = URL(string: "https://www.youtube.com/watch?v=abcdefghijk")!
        XCTAssertEqual(VideoKey.url(url, at: 1e300).absoluteString, "https://www.youtube.com/watch?v=abcdefghijk&t=31622400s")
        let json = JSONValue.object(["id": .string("b1"), "url": .string(url.absoluteString), "time": .number(1e300)])
        XCTAssertEqual(Bookmark(json: json).map { Bookmark.clock($0.time) }, "8784:00:00")
    }
}
