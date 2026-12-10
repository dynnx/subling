import XCTest

/// The native screens at the largest accessibility text size (sample data, `-demo`): bookmarks put
/// the frame above the line, the word filter tiles go two by two, the Watch bar keeps its buttons.
final class LargeTextTests: XCTestCase {
    private func launch(_ args: [String]) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-demo"] + args + ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        app.launch()
        return app
    }

    private func shoot(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testBookmarks() {
        let app = launch(["-tab", "bookmarks"])
        let row = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH '¿Dónde está la biblioteca?'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        XCTAssertTrue(row.label.contains("Where is the library?"), row.label)
        XCTAssertTrue(row.isHittable)
        shoot(app, "bookmarks")
    }

    func testWordFilters() {
        let app = launch(["-tab", "words", "-lang", "es"])
        for name in ["Learning", "Known", "Ignored", "New"] {
            let tile = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name + ",")).firstMatch
            XCTAssertTrue(tile.waitForExistence(timeout: 10), name)
            XCTAssertTrue(tile.isHittable, name)
        }
        shoot(app, "words")
    }

    func testSettings() {
        let app = launch(["-tab", "settings"])
        let learning = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Spanish'")).firstMatch
        XCTAssertTrue(learning.waitForExistence(timeout: 10))
        XCTAssertTrue(learning.isHittable)
        shoot(app, "settings")
    }
}
