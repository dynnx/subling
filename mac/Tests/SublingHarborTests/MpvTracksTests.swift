import CoreGraphics
import XCTest
@testable import SublingHarbor

final class MpvTracksTests: XCTestCase {
    func testParsesSubtitleTracksOnly() {
        let list: [[String: Any]] = [
            ["id": 1, "type": "video", "selected": true],
            ["id": 1, "type": "audio", "selected": true, "ff-index": 1],
            ["id": 3, "type": "sub", "lang": "fre", "title": "FR Full SRT", "codec": "subrip", "selected": false, "external": false],
            ["id": 4, "type": "sub", "lang": "fre", "title": "FR Full PGS", "codec": "hdmv_pgs_subtitle", "selected": false],
            ["id": 6, "type": "sub", "lang": "en", "title": "OpenSubtitles V3 #1", "codec": "subrip", "external": true,
             "external-filename": "/tmp/x.srt", "selected": true],
        ]
        let subs = MpvSubTrack.parse(list)
        XCTAssertEqual(subs.map(\.id), [3, 4, 6])
        XCTAssertTrue(subs[0].isText)
        XCTAssertFalse(subs[1].isText)
        XCTAssertEqual(subs[2].externalFilename, "/tmp/x.srt")
        XCTAssertTrue(subs[2].selected)
        XCTAssertEqual(MpvAudio.selectedStreamIndex(list), 1)
    }

    func testVideoRectLetterboxed() {
        // A 2:1 surface showing 16:9 video with bars left and right, in a window of the same size
        // (pixels at 2x).
        let osd: [String: Any] = ["w": 2000, "h": 1000, "ml": 111, "mr": 111, "mt": 0, "mb": 0]
        let r = VideoRect.inWindow(osd: osd, size: CGSize(width: 1000, height: 500))!
        XCTAssertEqual(r.minX, 55.5, accuracy: 0.01)
        XCTAssertEqual(r.width, 889, accuracy: 0.01)
        XCTAssertEqual(r.minY, 0, accuracy: 0.01)
        XCTAssertEqual(r.height, 500, accuracy: 0.01)
    }

    func testVideoRectBelowTitleBar() {
        // The surface is the window minus a 28 pt strip at the top.
        let osd: [String: Any] = ["w": 2000, "h": 944, "ml": 0, "mr": 0, "mt": 0, "mb": 0]
        let r = VideoRect.inWindow(osd: osd, size: CGSize(width: 1000, height: 500))!
        XCTAssertEqual(r.minY, 28, accuracy: 0.01)
        XCTAssertNil(VideoRect.inWindow(osd: ["w": 0, "h": 0], size: CGSize(width: 10, height: 10)))
    }

    func testSubtitleDecoding() {
        XCTAssertEqual(SubtitleText.decode(Data([0xEF, 0xBB, 0xBF]) + Data("Ça va".utf8)), "Ça va")
        XCTAssertEqual(SubtitleText.decode(Data([0x43, 0xE7, 0x61])), "Cça") // Windows-1252
    }

    @MainActor
    func testHarborOptionLine() {
        let line = HarborSetup.optionLine
        XCTAssertEqual(HarborSetup.adding(to: ""), line)
        XCTAssertEqual(HarborSetup.adding(to: "hwdec=auto\ninput-ipc-server=/tmp/old.sock\n"), "hwdec=auto\n" + line)
    }

    func testSongTitlesForTheLyricsSearch() {
        XCTAssertEqual(Lyrics.plainTitle("Alors on danse (feat. Gilbert) - Radio Edit"), "Alors on danse")
        XCTAssertEqual(Lyrics.plainTitle("Bohemian Rhapsody - Remastered 2011"), "Bohemian Rhapsody")
        XCTAssertEqual(Lyrics.plainTitle("Despacito [Remix] (Live Version)"), "Despacito [Remix]")
        XCTAssertEqual(Lyrics.plainTitle("Tú (with Kali Uchis)"), "Tú")
        XCTAssertEqual(Lyrics.plainTitle("Hasta la raíz"), "Hasta la raíz")
    }
}
