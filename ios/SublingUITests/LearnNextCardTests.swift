import XCTest

/// Words → To Learn Next: swiping a word left offers Make Card; making one marks the word Learning.
/// Runs on the demo data (`-demo`), where the card itself is not saved.
final class LearnNextCardTests: XCTestCase {
    func testMakeCardMarksWordLearning() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-demo", "-tab", "words"]
        app.launch()
        let row = app.staticTexts["Pásame la cuchara, por favor."]
        for _ in 0..<4 where !row.isHittable { app.swipeUp() }
        XCTAssertTrue(row.waitForExistence(timeout: 10), "cuchara is in To Learn Next")
        XCTAssertFalse(app.staticTexts["learnNext.learning.cuchara"].exists)
        row.swipeLeft()
        let make = app.buttons["Make Card"]
        XCTAssertTrue(make.waitForExistence(timeout: 5))
        make.tap()
        XCTAssertTrue(app.staticTexts["learnNext.learning.cuchara"].waitForExistence(timeout: 5), "marked Learning")
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.lifetime = .keepAlways
        add(shot)
    }
}
