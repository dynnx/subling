import XCTest
@testable import SublingHarbor

final class PageWindowsTests: XCTestCase {
    func testWindowTitleIsThePagesName() {
        XCTAssertEqual(PageWindows.windowTitle("Home · Subling"), "Home")
        XCTAssertEqual(PageWindows.windowTitle("Subling settings"), "Settings")
        XCTAssertEqual(PageWindows.windowTitle(nil), "Subling")
    }

    @MainActor func testACardsClipOpensItsVideoAtThatMoment() {
        XCTAssertEqual(AppDelegate.clipURL(["videoId": "dQw4w9WgXcQ", "start": 42])?.absoluteString, "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s")
        XCTAssertNil(AppDelegate.clipURL(["videoId": "../evil?x=", "start": 1]))
    }
}
