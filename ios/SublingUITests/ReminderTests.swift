import XCTest

/// Settings → Cards → Daily Reminder: turning it on asks iOS for permission once, then shows the
/// time picker and what comes next (a reminder with its card count, or none while nothing is due).
final class ReminderTests: XCTestCase {
    func testTurningTheReminderOn() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-tab", "settings"]
        app.launch()
        let toggle = app.switches["reminder.toggle"]
        for _ in 0..<4 where !toggle.isHittable { app.swipeUp() }
        XCTAssertTrue(toggle.waitForExistence(timeout: 10))
        if (toggle.value as? String) == "1" { toggle.switches.firstMatch.tap() } // off first, from an earlier run
        toggle.switches.firstMatch.tap()
        // iOS asks once; on later runs the answer is remembered.
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let allow = springboard.alerts.buttons["Allow"]
        if allow.waitForExistence(timeout: 4) { allow.tap() }
        XCTAssertTrue(app.datePickers.firstMatch.waitForExistence(timeout: 5), "the time picker shows once it is on")
        let footer = app.staticTexts["reminder.footer"]
        let ready = NSPredicate(format: "label BEGINSWITH 'Next reminder' OR label BEGINSWITH 'No cards due'")
        expectation(for: ready, evaluatedWith: footer)
        waitForExpectations(timeout: 10)
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.lifetime = .keepAlways
        add(shot)
        toggle.switches.firstMatch.tap() // leave it off
    }
}
