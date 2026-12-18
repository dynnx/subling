import AppKit
import Carbon.HIToolbox
import XCTest
@testable import SublingHarbor

final class HotKeyTests: XCTestCase {
    private func key(_ chars: String, _ code: Int, _ flags: NSEvent.ModifierFlags) -> NSEvent {
        NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags, timestamp: 0, windowNumber: 0, context: nil,
                         characters: chars, charactersIgnoringModifiers: chars, isARepeat: false, keyCode: UInt16(code))!
    }

    @MainActor func testAHotKeyNeedsControlOptionOrCommand() {
        XCTAssertNil(HotKey.accept(key("s", kVK_ANSI_S, [])))
        XCTAssertNil(HotKey.accept(key("s", kVK_ANSI_S, [.shift])))
        let k = HotKey.accept(key("k", kVK_ANSI_K, [.control, .shift]))
        XCTAssertEqual(k?.label, "⌃⇧K")
        XCTAssertEqual(k?.mods, controlKey | shiftKey)
        XCTAssertEqual(k?.code, kVK_ANSI_K)
        XCTAssertEqual(HotKey.accept(key(" ", kVK_Space, [.option]))?.label, "⌥Space")
    }
}
