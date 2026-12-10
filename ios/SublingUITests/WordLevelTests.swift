import XCTest

/// Words → Your Level: the language's 10,000 most common words in five levels on a graph, with
/// how many of each are marked known or learning. Picking a level counts its words as known;
/// words the old level check marked can be unmarked. The first two run on the sample data
/// (`-demo`), offline; the last asks the engine and needs the network for the word list.
final class WordLevelTests: XCTestCase {
    private func shoot(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testPickingALevel() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-demo", "-tab", "words"]
        app.launch()
        let entry = app.buttons["level.open"]
        XCTAssertTrue(entry.waitForExistence(timeout: 10))
        XCTAssertTrue(entry.label.contains("Your Level"), entry.label)
        XCTAssertTrue(entry.label.contains("Off"), entry.label)
        entry.tap()

        let bands = (1...5).map { app.buttons["level.band.\($0)"] }
        XCTAssertTrue(bands[0].waitForExistence(timeout: 10), "the graph shows")
        for b in bands { XCTAssertTrue(b.exists) }
        XCTAssertTrue((bands[0].value as? String ?? "").contains("You marked 212 of these 250 known, 14 learning."), bands[0].value as? String ?? "")
        XCTAssertFalse(bands.contains { $0.isSelected })

        bands[2].tap()
        expectation(for: NSPredicate(format: "isSelected == true"), evaluatedWith: bands[2])
        waitForExpectations(timeout: 5)
        XCTAssertFalse(bands[1].isSelected)
        XCTAssertTrue((bands[1].value as? String ?? "").contains("Counted as known by your level."), bands[1].value as? String ?? "")
        XCTAssertFalse((bands[3].value as? String ?? "").contains("Counted as known"))
        let summary = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'The 2,500 most common'")).firstMatch
        XCTAssertTrue(summary.waitForExistence(timeout: 5), "the summary names the words the level counts")
        shoot(app, "level 3")

        // The old level check's marks, unmarked in one tap.
        let undo = app.buttons["level.undo"]
        for _ in 0..<3 where !undo.isHittable { app.swipeUp() }
        XCTAssertTrue(undo.label.contains("120"), undo.label)
        undo.tap()
        XCTAssertTrue(app.staticTexts["120 words are new again."].waitForExistence(timeout: 5))
        XCTAssertFalse(undo.exists)

        app.buttons["level.close"].tap()
        expectation(for: NSPredicate(format: "label CONTAINS 'Level 3'"), evaluatedWith: entry)
        waitForExpectations(timeout: 5)
    }

    func testLargeText() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-demo", "-tab", "words", "-level", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        app.launch()
        // The explanation fills the first screen; the graph's rows come below it.
        XCTAssertTrue(app.staticTexts["level.summary"].waitForExistence(timeout: 10))
        shoot(app, "large text")
        let first = app.buttons["level.band.1"]
        for _ in 0..<6 where !(first.exists && first.isHittable) { app.swipeUp() }
        XCTAssertTrue(first.isHittable)
        let last = app.buttons["level.band.5"]
        for _ in 0..<6 where !last.isHittable { app.swipeUp() }
        XCTAssertTrue(last.isHittable)
        last.tap()
        expectation(for: NSPredicate(format: "isSelected == true"), evaluatedWith: last)
        waitForExpectations(timeout: 5)
        shoot(app, "large text, level 5")
    }

    /// The real thing: the engine's `words.levelBands` and the `knownLevel` setting.
    func testWordLevelFromTheEngine() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-tab", "words", "-level"]
        app.launch()
        let first = app.buttons["level.band.1"]
        let none = app.staticTexts["No Word Level"]
        // The first time, the engine downloads the language's frequency list.
        let deadline = Date().addingTimeInterval(60)
        while !first.exists && !none.exists && Date() < deadline { _ = first.waitForExistence(timeout: 1) }
        if !first.exists {
            throw XCTSkip("The word frequency list could not be downloaded (offline?).")
        }
        for l in 2...5 { XCTAssertTrue(app.buttons["level.band.\(l)"].exists, "level \(l)") }
        let value = first.value as? String ?? ""
        XCTAssertTrue(value.hasPrefix("The 250 most common words."), value)

        first.tap()
        expectation(for: NSPredicate(format: "isSelected == true"), evaluatedWith: first)
        waitForExpectations(timeout: 5)
        shoot(app, "level 1")

        // Off again, from the segmented control.
        app.segmentedControls.buttons["Off"].tap()
        expectation(for: NSPredicate(format: "isSelected == false"), evaluatedWith: first)
        waitForExpectations(timeout: 5)
        app.buttons["level.close"].tap()
        let entry = app.buttons["level.open"]
        XCTAssertTrue(entry.waitForExistence(timeout: 5))
    }
}
