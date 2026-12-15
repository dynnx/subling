import AVFoundation
import XCTest
@testable import SublingHarbor

final class EarsTests: XCTestCase {
    func testOnlyExtensionsMayConnect() {
        XCTAssertTrue(EarsServer.allowed(origin: "chrome-extension://abcdefghijklmnop"))
        XCTAssertTrue(EarsServer.allowed(origin: "moz-extension://1234"))
        for o in [nil, "", "null", "https://www.twitch.tv", "http://127.0.0.1:47821", "https://chrome-extension://x", "chrome-extension://"] {
            XCTAssertFalse(EarsServer.allowed(origin: o), o ?? "nil")
        }
    }

    func testLanguages() {
        XCTAssertEqual(EarsLang.locale("es"), "es-ES")
        XCTAssertEqual(EarsLang.locale("zh-TW"), "zh-TW")
        XCTAssertEqual(EarsLang.locale("es-MX"), "es-MX")
        XCTAssertTrue(EarsLang.same(Locale(identifier: "es-MX"), "es"))
        XCTAssertFalse(EarsLang.same(Locale(identifier: "en-US"), "eo"))
    }

    func testSoundConversion() {
        let pcm = Data(count: 3200)
        let same = EarsSound(to: AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true)!)
        XCTAssertEqual(same.buffer(pcm)?.frameLength, 1600)
        let up = EarsSound(to: AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 48000, channels: 1, interleaved: false)!)
        XCTAssertGreaterThan(up.buffer(pcm)?.frameLength ?? 0, 4000)
        XCTAssertNil(same.buffer(Data()))
    }
}
