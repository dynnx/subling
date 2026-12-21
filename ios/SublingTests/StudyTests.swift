import XCTest

/// The order cards come up in (StudyQueue), the day's steps (DayPlan) and which words are offered as new.
final class StudyQueueTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    private func drain(_ q: inout StudyQueue) -> [String] {
        var out: [String] = []
        while let i = q.next(now: now) { out.append(i.id) }
        return out
    }

    func testNewCardsAreSpreadBetweenReviews() {
        XCTAssertEqual(StudyQueue.mix(["a", "b", "c", "d"], ["n", "m"]).map(\.id), ["a", "b", "n", "c", "d", "m"])
        XCTAssertEqual(StudyQueue.mix(["a"], ["n", "m"]).map(\.id), ["a", "n", "m"])
        XCTAssertEqual(StudyQueue.mix(["a", "b"], []).map(\.id), ["a", "b"])
        XCTAssertEqual(StudyQueue.mix([], ["n"]).map(\.id), ["n"])
    }

    func testLearningCardsComeWhenDue() {
        var q = StudyQueue(review: ["a"], fresh: [], learning: [
            .init(id: "soon", kind: .learning, due: now.addingTimeInterval(600)),
            .init(id: "now", kind: .learning, due: now.addingTimeInterval(-5)),
            .init(id: "later", kind: .learning, due: now.addingTimeInterval(3600)),
        ])
        XCTAssertEqual(q.count, 4)
        // Due first, then the reviews, then what is due within 20 minutes; not what is due in an hour.
        XCTAssertEqual(drain(&q), ["now", "a", "soon"])
        XCTAssertEqual(q.nextDue, now.addingTimeInterval(3600))
    }

    func testUndoBringsTheCardBackAndKeepsTheOneOnScreen() {
        var q = StudyQueue(review: ["a", "b", "c"], fresh: [], learning: [])
        let a = q.next(now: now)!
        q.learn("a", due: now.addingTimeInterval(60))
        let b = q.next(now: now)!
        XCTAssertEqual(b.id, "b")
        q.undo(a, onScreen: b)
        XCTAssertEqual(drain(&q), ["a", "b", "c"], "once each: the learning copy is gone")
    }
}

final class DayPlanTests: XCTestCase {
    func testTheFirstDayHasNoReview() {
        let p = DayPlan(newWords: 0, cardsDue: 0, cardsTotal: 0, watched: 0, goalMinutes: 15)
        XCTAssertEqual(p.entries.map(\.step), [.newWords, .watch])
        XCTAssertEqual(p.next, .newWords)
    }

    func testStepsFinishInOrderOrNot() {
        XCTAssertEqual(DayPlan(newWords: 5, cardsDue: 3, cardsTotal: 9, watched: 900, goalMinutes: 15).next, .review)
        XCTAssertEqual(DayPlan(newWords: 5, cardsDue: 3, cardsTotal: 9, watched: 900, goalMinutes: 15).lights, [true, false, true])
        XCTAssertNil(DayPlan(newWords: 6, cardsDue: 0, cardsTotal: 9, watched: 901, goalMinutes: 15).next)
    }

    func testNoGoalNoWatchStep() {
        XCTAssertEqual(DayPlan(newWords: 0, cardsDue: 1, cardsTotal: 1, watched: 0, goalMinutes: 0).entries.map(\.step), [.newWords, .review])
    }
}

final class NewWordPickerTests: XCTestCase {
    func testVideosFirstThenCommonWordsPastTheLevel() {
        let words = NewWordPicker.pick(met: ["gato", "de"], common: ["de", "la", "casa", "x", "2024", "perro", "gato", "mesa"], levelWords: 2, hasStatus: { $0 == "casa" }, limit: 3)
        // "de" is inside the level, "casa" has a status, "x" and "2024" are no words, "gato" comes once.
        XCTAssertEqual(words, ["gato", "perro", "mesa"])
    }

    func testWhatCountsAsAWord() {
        for w in ["hola", "d'ailleurs", "sin embargo", "人", "食べる", "नमस्ते", "สวัสดี"] { XCTAssertTrue(NewWordPicker.isWord(w), w) }
        for w in ["a", "", "12", "c3po", "…"] { XCTAssertFalse(NewWordPicker.isWord(w), w) }
    }
}

/// What the widget draws (Shared/HouseSnapshot.swift).
final class HouseSnapshotTests: XCTestCase {
    func testANewDayHasItsWindowsDark() {
        let s = HouseSnapshot(day: "2026-12-16", lights: [true, true, false], streak: 5, extras: true, lang: "es", word: "gato", meaning: "cat")
        XCTAssertEqual(s.stepsLeft, 1)
        let fresh = s.freshDay("2026-12-17")
        XCTAssertEqual(fresh.lights, [false, false, false])
        XCTAssertEqual(fresh.stepsLeft, 3)
        XCTAssertEqual(fresh.word, "gato")
        XCTAssertEqual(fresh.streak, 5)
    }

    func testDayKeyIsGregorianAndLocal() {
        var c = DateComponents()
        c.year = 2026; c.month = 3; c.day = 7; c.hour = 23; c.minute = 30
        let date = Calendar(identifier: .gregorian).date(from: c)!
        XCTAssertEqual(HouseSnapshot.dayKey(date), "2026-03-07")
    }

    func testRoundTrip() throws {
        let s = HouseSnapshot(day: "2026-12-17", lights: [true], streak: 0, extras: false, lang: "ja", word: "猫", meaning: "cat")
        XCTAssertEqual(try JSONDecoder().decode(HouseSnapshot.self, from: JSONEncoder().encode(s)), s)
    }
}
