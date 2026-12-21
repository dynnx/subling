import XCTest

/// Words → Heard Often: swiping a word left offers Make Card; making one marks the word Learning.
/// Runs on the demo data (`-demo`), where the card itself is not saved.
final class LearnNextCardTests: XCTestCase {
    func testMakeCardMarksWordLearning() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-demo", "-tab", "words"]
        app.launch()
        let link = app.buttons["library.learnNext"]
        XCTAssertTrue(link.waitForExistence(timeout: 10))
        for _ in 0..<3 where !link.isHittable { app.swipeUp() }
        link.tap()
        // The row is one element for VoiceOver: the word, its line, its badge and its count.
        let row = app.descendants(matching: .any)["learnNext.cuchara"]
        for _ in 0..<4 where !row.isHittable { app.swipeUp() }
        XCTAssertTrue(row.waitForExistence(timeout: 10), "cuchara is in Heard Often")
        XCTAssertTrue(row.label.contains("Pásame la cuchara, por favor."), row.label)
        XCTAssertFalse(row.label.contains("Learning"), row.label)
        row.swipeLeft()
        let make = app.buttons["Make Card"]
        XCTAssertTrue(make.waitForExistence(timeout: 5))
        make.tap()
        expectation(for: NSPredicate(format: "label CONTAINS 'Learning'"), evaluatedWith: row)
        waitForExpectations(timeout: 5) // marked Learning
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.lifetime = .keepAlways
        add(shot)
    }
}
