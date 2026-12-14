import AppKit

/// Something in a music library or catalogue: a song, an album, a playlist, an artist, a station.
struct MusicItem: Identifiable, Hashable {
    enum Kind: String { case song, album, playlist, folder, artist, station }

    var kind: Kind
    var id: String // Apple's number, or the Music app's persistent ID
    var type = "" // Apple's own name for the kind ("library-playlists")
    var title: String
    var subtitle = "" // the artist, or who made the playlist
    var album = ""
    var duration: Double = 0
    var number = 0 // on its album
    var explicit = false
    var playable = true
    var art: String? // an address, with {w} and {h} where Apple leaves the size open
    var about = "" // a playlist's description, an album's year and genre
    var container: String? // Music app: the playlist the song was listed in
    var link: URL? // only a page in Music (a catalogue song while the Music app plays)
    var children: [MusicItem]? // a folder's playlists
    // Music app only: the order songs were added in, how often they played, whose album it is.
    var order: Double = 0
    var plays = 0
    var albumArtist = ""

    static func == (a: MusicItem, b: MusicItem) -> Bool { a.kind == b.kind && a.id == b.id && a.container == b.container }
    func hash(into h: inout Hasher) { h.combine(kind); h.combine(id) }
}

/// A row of things under one heading, as on Apple Music's pages.
struct MusicShelf: Identifiable {
    var id: String
    var title: String
    var items: [MusicItem]
}

/// Where the browser's pages come from, and who plays. Cider gives all of Apple Music; the Music
/// app gives the library (and Apple's public search, whose songs open in Music).
@MainActor
protocol MusicProvider: AnyObject {
    var name: String { get }
    var hasRadio: Bool { get }
    var canQueue: Bool { get }
    func home() async throws -> [MusicShelf]
    func charts() async throws -> [MusicShelf]
    func radio() async throws -> [MusicShelf]
    func playlists() async throws -> [MusicItem]
    /// Long lists arrive in parts.
    func library(_ kind: MusicItem.Kind, recent: Bool, _ part: ([MusicItem]) -> Void) async throws
    func songs(in item: MusicItem, _ part: ([MusicItem]) -> Void) async throws
    func artist(_ item: MusicItem) async throws -> [MusicShelf]
    func artist(named: String) async throws -> MusicItem?
    func search(_ text: String) async throws -> [MusicShelf]
    func image(_ item: MusicItem, _ px: Int) async -> Data?

    /// Plays an album, a playlist or a station from its start (or shuffled).
    func play(_ item: MusicItem, shuffle: Bool) async throws
    /// Plays a song where it is listed: the rest of the list follows.
    func play(_ songs: [MusicItem], at: Int, in item: MusicItem?) async throws
    func queue(_ item: MusicItem, next: Bool) async throws
}

enum MusicFetch {
    static func json(_ url: URL) async throws -> [String: Any] {
        let (data, res) = try await URLSession.shared.data(for: URLRequest(url: url, timeoutInterval: 15))
        guard (res as? HTTPURLResponse)?.statusCode == 200 else { throw CiderAPI.Failure.refused((res as? HTTPURLResponse)?.statusCode ?? 0) }
        return try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? [:]
    }

    /// The address of a cover at a size.
    static func address(_ art: String, _ px: Int) -> URL? {
        URL(string: art.replacingOccurrences(of: "{w}", with: "\(px)").replacingOccurrences(of: "{h}", with: "\(px)")
            .replacingOccurrences(of: "{c}", with: "bb").replacingOccurrences(of: "{f}", with: "jpg"))
    }

    static func image(_ art: String, _ px: Int) async -> Data? {
        guard let u = address(art, px), u.scheme == "https",
              let (data, res) = try? await URLSession.shared.data(for: URLRequest(url: u, timeoutInterval: 20)),
              (res as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return data
    }
}
