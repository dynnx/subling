import AppKit

/// The Music app's library, read and played with AppleScript. Apple's catalogue isn't open to other
/// apps this way, so charts and search outside the library come from Apple's public pages and open
/// in Music.
@MainActor
final class AppleMusicProvider: MusicProvider {
    let name = "Apple Music"
    let hasRadio = false
    let canQueue = false

    private let scripts = AppleScriptRunner()
    private var all: [MusicItem]? // the library, newest last

    struct Trouble: LocalizedError {
        var errorDescription: String?
    }

    private func run(_ body: String) async throws -> String {
        let r = await scripts.result("tell application \"Music\"\nset AppleScript's text item delimiters to (ASCII character 31)\n\(body)\nend tell")
        if let e = r.error {
            throw Trouble(errorDescription: e == -1743
                ? "Allow Subling to control Music: System Settings → Privacy & Security → Automation."
                : "The Music app didn't answer that (\(e)).")
        }
        return r.text ?? ""
    }

    private static func list(_ id: String) -> String { "(first playlist whose persistent ID is \"\(id)\")" }

    /// The songs of a playlist (or of the library), read a column at a time: quick for thousands.
    private func songs(of ref: String, container: String?) async throws -> [MusicItem] {
        let t = try await run("""
        set p to \(ref)
        if (count of tracks of p) is 0 then return ""
        set rs to (ASCII character 30)
        tell p to return ((persistent ID of tracks) as text) & rs & ((name of tracks) as text) & rs & ((artist of tracks) as text) & rs & ((album of tracks) as text) & rs & ((duration of tracks) as text) & rs & ((track number of tracks) as text) & rs & ((database ID of tracks) as text) & rs & ((played count of tracks) as text) & rs & ((album artist of tracks) as text)
        """)
        return Self.read(t, container: container)
    }

    nonisolated static func read(_ t: String, container: String?) -> [MusicItem] {
        let c = t.components(separatedBy: "\u{1E}").map { $0.components(separatedBy: "\u{1F}") }
        guard c.count >= 9, c.allSatisfy({ $0.count == c[0].count }) else { return [] }
        let num = { (s: String) in Double(s.replacingOccurrences(of: ",", with: ".")) ?? 0 }
        return c[0].indices.map { i in
            var s = MusicItem(kind: .song, id: c[0][i], type: "track", title: c[1][i], subtitle: c[2][i], album: c[3][i], duration: num(c[4][i]), number: Int(num(c[5][i])))
            s.container = container
            s.order = num(c[6][i])
            s.plays = Int(num(c[7][i]))
            s.albumArtist = c[8][i].isEmpty ? c[2][i] : c[8][i]
            return s
        }
    }

    private func everything() async throws -> [MusicItem] {
        if let all { return all }
        let a = try await songs(of: "library playlist 1", container: nil).sorted { $0.order < $1.order }
        all = a
        return a
    }

    private func albums(_ songs: [MusicItem]) -> [MusicItem] {
        var seen: [String: MusicItem] = [:]
        var order: [String] = []
        for s in songs where !s.album.isEmpty {
            let k = s.album + "\u{1F}" + s.albumArtist
            if seen[k] == nil {
                var a = MusicItem(kind: .album, id: k, type: "album", title: s.album, subtitle: s.albumArtist)
                a.art = "track:" + s.id
                seen[k] = a
                order.append(k)
            }
        }
        return order.compactMap { seen[$0] }
    }

    func home() async throws -> [MusicShelf] {
        let a = try await everything()
        let top = a.filter { $0.plays > 0 }.sorted { $0.plays > $1.plays }.prefix(24)
        return [
            MusicShelf(id: "new", title: "Recently Added", items: Array(albums(a.reversed()).prefix(20))),
            MusicShelf(id: "top", title: "Most Played", items: Array(top)),
            MusicShelf(id: "lists", title: "Playlists", items: flat(try await playlists())),
        ].filter { !$0.items.isEmpty }
    }

    private func flat(_ l: [MusicItem]) -> [MusicItem] { l.flatMap { $0.kind == .folder ? flat($0.children ?? []) : [$0] } }

    private var country: String { (Locale.current.region?.identifier ?? "US").lowercased() }

    func charts() async throws -> [MusicShelf] {
        var out: [MusicShelf] = []
        for (k, t) in [("songs", "Top Songs"), ("albums", "Top Albums"), ("playlists", "Top Playlists")] {
            guard let u = URL(string: "https://rss.marketingtools.apple.com/api/v2/\(country)/music/most-played/50/\(k).json"), let d = try? await MusicFetch.json(u) else { continue }
            let i = ((d["feed"] as? [String: Any])?["results"] as? [[String: Any]] ?? []).compactMap { r -> MusicItem? in
                guard let id = r["id"] as? String, let name = r["name"] as? String else { return nil }
                var m = MusicItem(kind: k == "songs" ? .song : k == "albums" ? .album : .playlist, id: id, type: "catalog", title: name, subtitle: r["artistName"] as? String ?? "")
                m.art = (r["artworkUrl100"] as? String)?.replacingOccurrences(of: "100x100", with: "{w}x{h}")
                m.link = (r["url"] as? String).flatMap(URL.init)
                return m
            }
            if !i.isEmpty { out.append(.init(id: k, title: t, items: i)) }
        }
        if out.isEmpty { throw Trouble(errorDescription: "Apple's charts aren't answering. Try again in a moment.") }
        return out
    }

    func radio() async throws -> [MusicShelf] { [] }

    func playlists() async throws -> [MusicItem] {
        let t = try await run("""
        set o to ""
        repeat with p in playlists
            set k to class of p as text
            if k is not "library playlist" and (special kind of p as text) is not "Music" then
                set par to ""
                try
                    set par to persistent ID of parent of p
                end try
                set o to o & (persistent ID of p) & (ASCII character 31) & (name of p) & (ASCII character 31) & (special kind of p as text) & (ASCII character 31) & par & (ASCII character 30)
            end if
        end repeat
        return o
        """)
        let rows = t.components(separatedBy: "\u{1E}").map { $0.components(separatedBy: "\u{1F}") }.filter { $0.count >= 4 }
        return Self.tree(rows, under: "")
    }

    nonisolated static func tree(_ rows: [[String]], under parent: String) -> [MusicItem] {
        rows.filter { $0[3] == parent && $0[0] != parent }.map { r in
            let folder = r[2] == "folder"
            var m = MusicItem(kind: folder ? .folder : .playlist, id: r[0], type: "playlist", title: r[1])
            m.art = "playlist:" + r[0]
            if folder { m.children = tree(rows, under: r[0]) }
            return m
        }
    }

    func library(_ kind: MusicItem.Kind, recent: Bool, _ part: ([MusicItem]) -> Void) async throws {
        all = nil // songs added since
        let a = try await everything()
        let byName = { (x: MusicItem, y: MusicItem) in x.title.localizedStandardCompare(y.title) == .orderedAscending }
        if recent { return part(albums(a.reversed())) }
        switch kind {
        case .album: part(albums(a).sorted(by: byName))
        case .artist:
            var first: [String: MusicItem] = [:]
            for s in a where !s.albumArtist.isEmpty && first[s.albumArtist] == nil {
                var m = MusicItem(kind: .artist, id: s.albumArtist, type: "artist", title: s.albumArtist)
                m.art = "track:" + s.id
                first[s.albumArtist] = m
            }
            part(first.values.sorted(by: byName))
        default: part(a.sorted(by: byName))
        }
    }

    func songs(in item: MusicItem, _ part: ([MusicItem]) -> Void) async throws {
        if item.kind == .album {
            part(try await everything().filter { $0.album + "\u{1F}" + $0.albumArtist == item.id }.sorted { $0.number < $1.number })
        } else {
            part(try await songs(of: Self.list(item.id), container: item.id))
        }
    }

    func artist(_ item: MusicItem) async throws -> [MusicShelf] {
        let a = try await everything().filter { $0.albumArtist == item.title || $0.subtitle == item.title }
        return [MusicShelf(id: "songs", title: "Songs", items: a.sorted { $0.plays > $1.plays }), MusicShelf(id: "albums", title: "Albums", items: albums(a.reversed()))].filter { !$0.items.isEmpty }
    }

    func artist(named: String) async throws -> MusicItem? { MusicItem(kind: .artist, id: named, type: "artist", title: named) }

    func search(_ text: String) async throws -> [MusicShelf] {
        let a = try await everything()
        let has = { (s: String) in s.localizedStandardContains(text) }
        var out = [
            MusicShelf(id: "songs", title: "Songs in Your Library", items: Array(a.filter { has($0.title) || has($0.subtitle) }.prefix(50))),
            MusicShelf(id: "albums", title: "Albums in Your Library", items: Array(albums(a).filter { has($0.title) || has($0.subtitle) }.prefix(20))),
            MusicShelf(id: "lists", title: "Your Playlists", items: flat(try await playlists()).filter { has($0.title) }),
        ]
        for (entity, kind, title) in [("song", MusicItem.Kind.song, "Songs on Apple Music"), ("album", .album, "Albums on Apple Music")] {
            var c = URLComponents(string: "https://itunes.apple.com/search")
            c?.queryItems = [.init(name: "term", value: text), .init(name: "media", value: "music"), .init(name: "entity", value: entity), .init(name: "limit", value: "25"), .init(name: "country", value: country)]
            guard let u = c?.url, let d = try? await MusicFetch.json(u) else { continue }
            let i = (d["results"] as? [[String: Any]] ?? []).compactMap { r -> MusicItem? in
                guard let id = (r[kind == .song ? "trackId" : "collectionId"] as? NSNumber)?.stringValue,
                      let name = r[kind == .song ? "trackName" : "collectionName"] as? String else { return nil }
                var m = MusicItem(kind: kind, id: id, type: "catalog", title: name, subtitle: r["artistName"] as? String ?? "", album: r["collectionName"] as? String ?? "")
                m.duration = ((r["trackTimeMillis"] as? NSNumber)?.doubleValue ?? 0) / 1000
                m.art = (r["artworkUrl100"] as? String)?.replacingOccurrences(of: "100x100", with: "{w}x{h}")
                m.link = (r[kind == .song ? "trackViewUrl" : "collectionViewUrl"] as? String).flatMap(URL.init)
                return m
            }
            out.append(.init(id: "catalog-" + entity, title: title, items: i))
        }
        return out.filter { !$0.items.isEmpty }
    }

    func image(_ item: MusicItem, _ px: Int) async -> Data? {
        if let a = item.art, a.hasPrefix("https") { return await MusicFetch.image(a, px) }
        let song = item.kind == .song ? item.id : item.art.flatMap { $0.hasPrefix("track:") ? String($0.dropFirst(6)) : nil }
        let from = item.container.map(Self.list) ?? "library playlist 1"
        let ref = song.map { "artwork 1 of (first track of \(from) whose persistent ID is \"\($0)\")" }
        if let ref { return await scripts.data("tell application \"Music\" to get raw data of \(ref)") }
        guard item.kind == .playlist else { return nil }
        // A playlist's own picture, else its first song's.
        let l = Self.list(item.id)
        if let d = await scripts.data("tell application \"Music\" to get raw data of artwork 1 of \(l)"), d.count > 100 { return d }
        return await scripts.data("tell application \"Music\" to get raw data of artwork 1 of track 1 of \(l)")
    }

    // MARK: playing

    private func quietCider() async {
        if MusicSource.running(MusicSource.ciderBundle) { _ = try? await CiderAPI.call("/api/v1/playback/pause", [:], timeout: 2) }
    }

    /// A page in the catalogue: the Music app shows it, and plays it from there.
    private func open(_ item: MusicItem) -> Bool {
        guard let l = item.link, var c = URLComponents(url: l, resolvingAgainstBaseURL: false), c.host == "music.apple.com" else { return false }
        c.scheme = "music"
        if let u = c.url { NSWorkspace.shared.open(u) }
        return true
    }

    func play(_ item: MusicItem, shuffle: Bool) async throws {
        if open(item) { return }
        await quietCider()
        if item.kind == .playlist {
            _ = try await run("set shuffle enabled to \(shuffle)\nplay \(Self.list(item.id))")
        } else {
            var s: [MusicItem] = []
            try await songs(in: item) { s = $0 }
            guard !s.isEmpty else { return }
            _ = try await run("set shuffle enabled to \(shuffle)")
            try await play(s, at: shuffle ? Int.random(in: s.indices) : 0, in: item)
        }
    }

    func play(_ songs: [MusicItem], at i: Int, in item: MusicItem?) async throws {
        guard songs.indices.contains(i) else { return }
        let s = songs[i]
        if open(s) { return }
        await quietCider()
        _ = try await run("play (first track of \(s.container.map(Self.list) ?? "library playlist 1") whose persistent ID is \"\(s.id)\")")
    }

    func queue(_ item: MusicItem, next: Bool) async throws {}
}
