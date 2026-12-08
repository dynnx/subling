import XCTest

/// Words → Check Your Level: 48 words to tick, then the estimate and an Undo that puts the
/// marked words back. Needs the network (the language's frequency list and one translation).
final class LevelCheckTests: XCTestCase {
    func testCheckingTheLevel() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-tab", "words", "-level"]
        app.launch()
        let chips = app.buttons.matching(identifier: "level.word")
        XCTAssertTrue(chips.firstMatch.waitForExistence(timeout: 60), "the words to tick show")
        XCTAssertGreaterThanOrEqual(chips.count, 40)
        // untick any pre-ticked word, then tick the first ten
        for i in 0..<chips.count where chips.element(boundBy: i).isSelected { chips.element(boundBy: i).tap() }
        for i in 0..<10 {
            let c = chips.element(boundBy: i)
            if !c.isHittable { app.swipeUp() }
            c.tap()
        }
        XCTAssertTrue(app.staticTexts["level.count"].label.hasPrefix("10 of"), app.staticTexts["level.count"].label)
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.lifetime = .keepAlways
        add(shot)
        app.buttons["level.done"].tap()
        let estimate = app.staticTexts["level.estimate"]
        XCTAssertTrue(estimate.waitForExistence(timeout: 20))
        XCTAssertTrue(estimate.label.hasPrefix("About "), estimate.label)
        let shot2 = XCTAttachment(screenshot: app.screenshot())
        shot2.lifetime = .keepAlways
        add(shot2)
        // ten ticked words were marked known: Undo makes them new again and closes the sheet
        let undo = app.buttons["level.undo"]
        XCTAssertTrue(undo.exists)
        undo.tap()
        XCTAssertTrue(estimate.waitForNonExistence(timeout: 5))
    }
}
