import XCTest
@testable import SublingHarbor

final class MusicBrowserTests: XCTestCase {
    func testAppleAnswers() {
        let song = CiderProvider.item(["id": "1", "type": "library-songs", "attributes": [
            "name": "Papaoutai", "artistName": "Stromae", "albumName": "Racine carrée", "durationInMillis": 232000, "trackNumber": 2,
            "contentRating": "explicit", "playParams": ["id": "1"], "artwork": ["url": "https://x/{w}x{h}bb.jpg"]] as [String: Any]])
        XCTAssertEqual(song?.kind, .song)
        XCTAssertEqual(song?.duration, 232)
        XCTAssertEqual(song?.number, 2)
        XCTAssertEqual(song?.explicit, true)
        XCTAssertEqual(song?.playable, true)
        XCTAssertEqual(CiderProvider.item(["id": "2", "type": "songs", "attributes": ["name": "Gone"]])?.playable, false)
        XCTAssertEqual(CiderProvider.item(["id": "p", "type": "library-playlists", "attributes": ["name": "Core", "description": ["standard": "C&#x27;est <b>immobile</b>"]] as [String: Any]])?.about, "C'est immobile")
        XCTAssertNil(CiderProvider.item(["id": "3", "type": "activities", "attributes": ["name": "x"]]))
        XCTAssertNil(CiderProvider.item(["id": "4", "type": "songs"]))
    }

    func testCoverAddress() {
        XCTAssertEqual(MusicFetch.address("https://x/{w}x{h}{c}.{f}", 80)?.absoluteString, "https://x/80x80bb.jpg")
    }

    private func columns(_ c: [[String]]) -> String { c.map { $0.joined(separator: "\u{1F}") }.joined(separator: "\u{1E}") }

    func testMusicAppColumns() {
        let t = columns([["A1", "B2"], ["One, two", "Three"], ["x", "y"], ["", "al"], ["61,5", "200.25"], ["0", "3"], ["10", "9"], ["4", "0"], ["", "various"]])
        let s = AppleMusicProvider.read(t, container: "P")
        XCTAssertEqual(s.map(\.title), ["One, two", "Three"])
        XCTAssertEqual(s[0].duration, 61.5) // a Mac set to decimal commas
        XCTAssertEqual(s[0].albumArtist, "x")
        XCTAssertEqual(s[1].albumArtist, "various")
        XCTAssertEqual(s[1].container, "P")
        XCTAssertTrue(AppleMusicProvider.read("", container: nil).isEmpty)
        XCTAssertTrue(AppleMusicProvider.read(columns([["A", "B"], ["one"]]), container: nil).isEmpty)
    }

    func testPlaylistFolders() {
        let rows = [["F", "+", "folder", ""], ["a", "In it", "none", "F"], ["b", "Outside", "none", ""], ["G", "Deeper", "folder", "F"], ["c", "Deep", "none", "G"]]
        let t = AppleMusicProvider.tree(rows, under: "")
        XCTAssertEqual(t.map(\.title), ["+", "Outside"])
        XCTAssertEqual(t[0].children?.map(\.title), ["In it", "Deeper"])
        XCTAssertEqual(t[0].children?[1].children?.map(\.title), ["Deep"])
        XCTAssertNil(t[1].children)
    }
}
