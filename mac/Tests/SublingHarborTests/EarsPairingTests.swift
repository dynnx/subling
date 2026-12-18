import XCTest
@testable import SublingHarbor

final class EarsPairingTests: XCTestCase {
    private func fresh() -> EarsPairing {
        let name = "sl-pair-test-\(UUID().uuidString)"
        let d = UserDefaults(suiteName: name)!
        addTeardownBlock { d.removePersistentDomain(forName: name) }
        return EarsPairing(defaults: d)
    }

    func testEveryExtensionWorksUntilOnePairs() {
        let p = fresh()
        XCTAssertTrue(p.allows(nil))
        XCTAssertTrue(p.allows("anything"))
        let key = p.pair()
        XCTAssertNotNil(key)
        XCTAssertTrue(p.allows(key))
        XCTAssertFalse(p.allows(nil)) // an old extension, or a program pretending
        XCTAssertFalse(p.allows("guess"))
    }

    func testASecondBrowserPairsOnlyWhenSublingSaysSo() {
        let p = fresh()
        let now = Date()
        XCTAssertNotNil(p.pair(now: now))
        XCTAssertNil(p.pair(now: now)) // closed
        p.open(now: now)
        XCTAssertNil(p.pair(now: now + EarsPairing.window + 1)) // too late
        p.open(now: now)
        let second = p.pair(now: now + 5)
        XCTAssertNotNil(second)
        XCTAssertNil(p.pair(now: now + 6)) // one browser per opening
        XCTAssertTrue(p.allows(second))
    }

    func testForgettingLetsEveryoneInAgain() {
        let p = fresh()
        _ = p.pair()
        p.forgetAll()
        XCTAssertTrue(p.allows(nil))
        XCTAssertFalse(p.anyPaired)
    }
}
