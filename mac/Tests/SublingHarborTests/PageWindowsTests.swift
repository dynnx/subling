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

    @MainActor func testTheLastPageIsRememberedButNotSyncOrTheGuide() {
        let u = { (p: String) in URL(string: "subling://app/" + p) }
        XCTAssertEqual(PageWindows.page(at: u("cards/cards.html")), .cards)
        XCTAssertEqual(PageWindows.page(at: u("library/library.html#history")), .history)
        XCTAssertEqual(PageWindows.page(at: u("options/options.html#appearance")), .settings)
        XCTAssertEqual(PageWindows.page(at: u("reader/reader.html?id=3")), .reader)
        XCTAssertNil(PageWindows.page(at: u("options/options.html#sync")))
        XCTAssertNil(PageWindows.page(at: u("popup/popup.html")))
        XCTAssertNil(PageWindows.page(at: URL(string: "https://example.com/home/home.html")))
    }
}
