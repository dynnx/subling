import XCTest

/// Taps the Watch browser while a page is still loading, then on the video and around it.
/// Before 2.1.2 a tap during load crashed the app (UIKit's delayed-touches recognizer threw).
final class WatchTapTests: XCTestCase {
    func testTapsWhileYouTubeLoadsDoNotCrash() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-tab", "watch", "-open", "https://m.youtube.com/watch?v=A_5xGnBny0k"]
        app.launch()
        let win = app.windows.firstMatch
        func tap(_ x: CGFloat, _ y: CGFloat) {
            win.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y)).tap()
        }
        // While the page loads: the moment that used to crash.
        for (i, y) in [0.30, 0.45, 0.60, 0.35, 0.50].enumerated() {
            Thread.sleep(forTimeInterval: i == 0 ? 1.5 : 0.6)
            tap(0.5, y)
            XCTAssertEqual(app.state, .runningForeground, "closed after tap \(i + 1) during load")
        }
        // After it loaded: the video area, the page below it, a scroll.
        Thread.sleep(forTimeInterval: 8)
        for (x, y) in [(0.5, 0.27), (0.5, 0.27), (0.3, 0.55), (0.7, 0.70), (0.5, 0.30)] {
            tap(x, y)
            Thread.sleep(forTimeInterval: 1.2)
            XCTAssertEqual(app.state, .runningForeground, "closed after a tap at \(x), \(y)")
        }
        win.swipeUp()
        Thread.sleep(forTimeInterval: 1.5)
        win.swipeDown()
        Thread.sleep(forTimeInterval: 2)
        XCTAssertEqual(app.state, .runningForeground)
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.lifetime = .keepAlways
        add(shot)
    }
}
