import XCTest
@testable import SublingHarbor

final class LyricsTests: XCTestCase {
    private func song(_ t: String, _ a: String, _ d: Double) -> Song {
        Song(key: "k", title: t, artist: a, album: "", duration: d, position: 0, playing: true, artwork: nil, source: .music)
    }

    func testTTMLBecomesLRC() {
        let x = """
        <tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" itunes:timing="Line"><body><div>\
        <p begin="14.985" end="16.421">one &amp; two</p><p begin="16.5" end="18">three <span ttm:role="x-bg">(ooh)</span></p><p begin="1:02.5" end="1:04">four</p></div></body></tt>
        """
        let r = AppleLyrics.parse(x)
        XCTAssertEqual(r?.synced, "[00:14.99]one & two\n[00:16.50]three\n[00:18.00]\n[01:02.50]four\n[01:04.00]")
        XCTAssertEqual(r?.plain, "one & two\nthree\nfour")
    }

    func testDuetLinesSayWhoSings() {
        let x = """
        <tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="i" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" itunes:timing="Line"><head><metadata>\
        <ttm:agent type="person" xml:id="v1"/><ttm:agent type="other" xml:id="v9"/><ttm:agent type="person" xml:id="v2"/><ttm:agent type="group" xml:id="v1000"/></metadata></head><body><div>\
        <p begin="1" end="2" ttm:agent="v1">a</p><p begin="2" end="3" ttm:agent="v2">b</p><p begin="3" end="4" ttm:agent="v1000">c</p></div></body></tt>
        """
        XCTAssertEqual(AppleLyrics.parse(x)?.synced, "[00:01.00]a\n[00:02.00]v2: b\n[00:03.00]c\n[00:04.00]")
        XCTAssertEqual(AppleLyrics.parse(x)?.plain, "a\nb\nc")
    }

    func testTTMLWithoutTimesIsPlain() {
        let r = AppleLyrics.parse(#"<tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="i" itunes:timing="None"><body><div><p>a</p><p>b</p></div></body></tt>"#)
        XCTAssertNil(r?.synced ?? nil)
        XCTAssertEqual(r?.plain, "a\nb")
    }

    func testSameRecording() {
        let s = song("Papaoutai (feat. X)", "Stromae & Y", 232)
        XCTAssertTrue(Lyrics.same(title: "papaoutai", artist: "Stromae", length: 233, as: s, within: 3))
        XCTAssertFalse(Lyrics.same(title: "papaoutai", artist: "Stromae", length: 250, as: s, within: 3))
        XCTAssertFalse(Lyrics.same(title: "Papaoutai", artist: "Someone Else", length: 232, as: s, within: 3))
        XCTAssertFalse(Lyrics.same(title: "Formidable", artist: "Stromae", length: 232, as: s, within: 3))
        XCTAssertTrue(Lyrics.same(title: "Château", artist: "Bastiaan", length: 0, as: song("Chateau", "Bastiaan", 180), within: 3))
    }
}

final class MiniLyricsTests: XCTestCase {
    func testTheLineBeingSungOrTheLastOne() {
        let lines: [MiniLyrics.Line] = [(5, 8, "one", "un"), (9, 12, "", ""), (12, 15, "two", "deux")]
        XCTAssertNil(MiniLyrics.index(at: 2, in: lines))
        XCTAssertEqual(MiniLyrics.index(at: 6, in: lines), 0)
        XCTAssertEqual(MiniLyrics.index(at: 10, in: lines), 0) // an empty line keeps the last one
        XCTAssertEqual(MiniLyrics.index(at: 30, in: lines), 2)
    }
}
