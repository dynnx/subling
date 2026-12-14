import AppKit

/// All of Apple Music through Cider: the person's home page, charts, radio, library, playlists and
/// search, played by Cider.
@MainActor
final class CiderProvider: MusicProvider {
    let name = "Cider"
    let hasRadio = true
    let canQueue = true

    private typealias Obj = [String: Any]

    // MARK: reading Apple's answers

    nonisolated static func item(_ r: [String: Any]) -> MusicItem? {
        guard let id = r["id"] as? String, let type = r["type"] as? String else { return nil }
        let a = r["attributes"] as? [String: Any] ?? [:]
        let kind: MusicItem.Kind
        switch type {
        case "songs", "library-songs", "music-videos", "library-music-videos": kind = .song
        case "albums", "library-albums": kind = .album
        case "playlists", "library-playlists": kind = .playlist
        case "library-playlist-folders": kind = .folder
        case "artists", "library-artists": kind = .artist
        case "stations": kind = .station
        default: return nil
        }
        guard let title = a["name"] as? String, !title.isEmpty else { return nil }
        var it = MusicItem(kind: kind, id: id, type: type, title: title)
        it.subtitle = (a["artistName"] as? String) ?? (a["curatorName"] as? String) ?? ""
        it.album = a["albumName"] as? String ?? ""
        it.duration = ((a["durationInMillis"] as? NSNumber)?.doubleValue ?? 0) / 1000
        it.number = (a["trackNumber"] as? NSNumber)?.intValue ?? 0
        it.explicit = a["contentRating"] as? String == "explicit"
        it.art = (a["artwork"] as? [String: Any])?["url"] as? String
        if it.art == nil { // an artist in the library: the picture is the catalogue's
            let c = ((r["relationships"] as? [String: Any])?["catalog"] as? [String: Any])?["data"] as? [[String: Any]]
            it.art = ((c?.first?["attributes"] as? [String: Any])?["artwork"] as? [String: Any])?["url"] as? String
        }
        if kind == .song { it.playable = a["playParams"] != nil }
        if kind == .album {
            it.about = [(a["genreNames"] as? [String])?.first { $0 != "Music" }, (a["releaseDate"] as? String).map { String($0.prefix(4)) }]
                .compactMap { $0 }.joined(separator: " · ")
        } else if let d = a["description"] as? [String: Any] {
            it.about = plain((d["standard"] as? String) ?? (d["short"] as? String) ?? "")
        } else if let d = a["editorialNotes"] as? [String: Any] {
            it.about = plain((d["short"] as? String) ?? "")
        }
        return it
    }

    /// Apple's notes have a few tags in them.
    nonisolated private static func plain(_ s: String) -> String {
        var t = s.replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
        for (a, b) in [("&#x27;", "'"), ("&#39;", "'"), ("&quot;", "\""), ("&lt;", "<"), ("&gt;", ">"), ("&nbsp;", " "), ("&amp;", "&")] { t = t.replacingOccurrences(of: a, with: b) }
        return t
    }

    private func items(_ d: Any?) -> [MusicItem] { (d as? [Obj] ?? []).compactMap(Self.item) }

    /// All the pages of a list.
    private func pages(_ path: String, limit: Int = 100, query: [String: String] = [:], max: Int = 20000, _ part: ([MusicItem]) -> Void) async throws {
        var offset = 0
        while offset < max {
            var q = query
            q["limit"] = "\(limit)"
            q["offset"] = "\(offset)"
            let d: Obj
            do { d = try await CiderAPI.appleMusic(path, q) } catch CiderAPI.Failure.refused(404) {
                if offset == 0 { part([]) } // Apple's answer for an empty list
                return
            }
            try Task.checkCancellation()
            let raw = d["data"] as? [Obj] ?? []
            part(items(raw))
            guard d["next"] != nil, !raw.isEmpty else { return }
            offset += raw.count
        }
    }

    // MARK: pages

    func home() async throws -> [MusicShelf] {
        var out: [MusicShelf] = []
        if let d = try? await CiderAPI.appleMusic("/v1/me/recent/played", ["limit": "10"]) {
            let i = items(d["data"])
            if !i.isEmpty { out.append(.init(id: "recent", title: "Recently Played", items: i)) }
        }
        let d = try await CiderAPI.appleMusic("/v1/me/recommendations", ["limit": "20"])
        for r in d["data"] as? [Obj] ?? [] {
            let a = r["attributes"] as? Obj ?? [:]
            let title = ((a["title"] as? Obj)?["stringForDisplay"] as? String) ?? ""
            let rel = (r["relationships"] as? Obj)?["contents"] as? Obj
            let i = items(rel?["data"]).filter { $0.kind != .folder }
            if !i.isEmpty, title != "Recently Played" { out.append(.init(id: r["id"] as? String ?? title, title: title.isEmpty ? "For You" : title, items: i)) }
        }
        return out
    }

    func charts() async throws -> [MusicShelf] {
        let sf = try await CiderAPI.storefront()
        let d = try await CiderAPI.appleMusic("/v1/catalog/\(sf)/charts", ["types": "songs,albums,playlists", "limit": "30", "with": "cityCharts,dailyGlobalTopCharts"])
        let r = d["results"] as? Obj ?? [:]
        var out: [MusicShelf] = []
        for k in ["songs", "playlists", "albums", "dailyGlobalTopCharts", "cityCharts"] {
            for (n, c) in (r[k] as? [Obj] ?? []).enumerated() {
                let i = items(c["data"])
                if !i.isEmpty { out.append(.init(id: "\(k)\(n)", title: c["name"] as? String ?? k.capitalized, items: i)) }
            }
        }
        return out
    }

    func radio() async throws -> [MusicShelf] {
        let sf = try await CiderAPI.storefront()
        var out: [MusicShelf] = []
        let live = try await CiderAPI.appleMusic("/v1/catalog/\(sf)/stations", ["filter[featured]": "apple-music-live-radio"])
        out.append(.init(id: "live", title: "Live Radio", items: items(live["data"])))
        if let own = try? await CiderAPI.appleMusic("/v1/catalog/\(sf)/stations", ["filter[identity]": "personal"]) {
            out.append(.init(id: "own", title: "Your Station", items: items(own["data"])))
        }
        if let r = try? await CiderAPI.appleMusic("/v1/me/recent/radio-stations", ["limit": "10"]) {
            out.append(.init(id: "recent", title: "Recently Played", items: items(r["data"])))
        }
        return out.filter { !$0.items.isEmpty }
    }

    func playlists() async throws -> [MusicItem] { try await children("p.playlistsroot", depth: 0) }

    private func children(_ folder: String, depth: Int) async throws -> [MusicItem] {
        var all: [MusicItem] = []
        try await pages("/v1/me/library/playlist-folders/\(folder)/children") { all += $0 }
        for (n, i) in all.enumerated() where i.kind == .folder && depth < 5 {
            all[n].children = (try? await children(i.id, depth: depth + 1)) ?? []
        }
        return all
    }

    func library(_ kind: MusicItem.Kind, recent: Bool, _ part: ([MusicItem]) -> Void) async throws {
        if recent { return try await pages("/v1/me/library/recently-added", limit: 25, max: 200, part) }
        switch kind {
        case .album: try await pages("/v1/me/library/albums", query: ["sort": "name"], part)
        case .artist: try await pages("/v1/me/library/artists", query: ["include": "catalog"], part)
        default: try await pages("/v1/me/library/songs", query: ["sort": "name"], part)
        }
    }

    func songs(in item: MusicItem, _ part: ([MusicItem]) -> Void) async throws {
        switch item.type {
        case "library-albums", "library-playlists": try await pages("/v1/me/library/\(item.type.dropFirst(8))/\(item.id)/tracks", part)
        default: try await pages("/v1/catalog/\(try await CiderAPI.storefront())/\(item.type)/\(item.id)/tracks", part)
        }
    }

    func artist(_ item: MusicItem) async throws -> [MusicShelf] {
        var who = item
        if item.type == "library-artists" {
            guard let c = try await artist(named: item.title) else {
                var albums: [MusicItem] = []
                try await pages("/v1/me/library/artists/\(item.id)/albums") { albums += $0 }
                return [.init(id: "albums", title: "Albums", items: albums)]
            }
            who = c
        }
        let sf = try await CiderAPI.storefront()
        let d = try await CiderAPI.appleMusic("/v1/catalog/\(sf)/artists/\(who.id)",
                                              ["views": "top-songs,latest-release,full-albums,singles,featured-playlists,appears-on-albums,similar-artists"])
        let views = (d["data"] as? [Obj])?.first?["views"] as? Obj ?? [:]
        return ["top-songs", "latest-release", "full-albums", "singles", "featured-playlists", "appears-on-albums", "similar-artists"].compactMap { k in
            guard let v = views[k] as? Obj else { return nil }
            let i = items(v["data"])
            let title = (v["attributes"] as? Obj)?["title"] as? String
            return i.isEmpty ? nil : .init(id: k, title: title ?? k.replacingOccurrences(of: "-", with: " ").capitalized, items: i)
        }
    }

    func artist(named: String) async throws -> MusicItem? {
        let sf = try await CiderAPI.storefront()
        let d = try await CiderAPI.appleMusic("/v1/catalog/\(sf)/search", ["term": named, "types": "artists", "limit": "5"])
        let all = items(((d["results"] as? Obj)?["artists"] as? Obj)?["data"])
        return all.first { $0.title.compare(named, options: [.caseInsensitive, .diacriticInsensitive]) == .orderedSame } ?? all.first
    }

    func search(_ text: String) async throws -> [MusicShelf] {
        let sf = try await CiderAPI.storefront()
        async let mine = try? CiderAPI.appleMusic("/v1/me/library/search", ["term": text, "types": "library-songs,library-albums,library-playlists", "limit": "10"])
        let d = try await CiderAPI.appleMusic("/v1/catalog/\(sf)/search", ["term": text, "types": "songs,albums,artists,playlists,stations", "limit": "25"])
        let r = d["results"] as? Obj ?? [:]
        var out: [MusicShelf] = []
        for (k, t) in [("artists", "Artists"), ("songs", "Songs"), ("albums", "Albums"), ("playlists", "Playlists"), ("stations", "Stations")] {
            let i = items((r[k] as? Obj)?["data"])
            if !i.isEmpty { out.append(.init(id: k, title: t, items: i)) }
        }
        let l = await mine?["results"] as? Obj ?? [:]
        for (k, t) in [("library-songs", "Songs in Your Library"), ("library-albums", "Albums in Your Library"), ("library-playlists", "Your Playlists")] {
            let i = items((l[k] as? Obj)?["data"])
            if !i.isEmpty { out.append(.init(id: k, title: t, items: i)) }
        }
        return out
    }

    func image(_ item: MusicItem, _ px: Int) async -> Data? {
        guard let a = item.art else { return nil }
        return await MusicFetch.image(a, px)
    }

    // MARK: playing

    private func quietMusicApp() {
        if MusicSource.running(MusicSource.musicBundle) {
            AppleScriptRunner().run("tell application \"Music\" to if player state is playing then pause")
        }
    }

    /// Cider takes at most this many songs of an album or playlist at once; `feed` brings the rest.
    private static let most = 100
    private var feeder: Task<Void, Never>?

    /// Starts something in Cider (with its shuffle off: that is how Cider starts a new list).
    private func start(_ item: MusicItem) async throws {
        feeder?.cancel()
        feeder = nil
        quietMusicApp()
        try await CiderAPI.post("/api/v1/playback/play-item", ["type": item.type, "id": item.id])
    }

    func play(_ item: MusicItem, shuffle: Bool) async throws {
        if shuffle, item.kind != .station {
            // The whole list mixed, however long (Cider would mix its first songs only).
            var all: [MusicItem] = []
            try await songs(in: item) { all += $0 }
            all = all.filter(\.playable).shuffled()
            guard let first = all.first else { return }
            try await start(first)
            feed(Array(all.dropFirst()))
            return
        }
        try await start(item)
        guard item.kind == .playlist else { return }
        feeder = Task {
            var all: [MusicItem] = []
            try? await songs(in: item) { all += $0 }
            if all.count > Self.most, !Task.isCancelled { feed(Array(all.dropFirst(Self.most))) }
        }
    }

    func play(_ songs: [MusicItem], at i: Int, in item: MusicItem?) async throws {
        guard songs.indices.contains(i) else { return }
        if let item, item.kind == .album || item.kind == .playlist, i < Self.most {
            try await start(item)
            var there = i == 0
            if !there { there = try await jump(to: songs[i], at: i) }
            if there {
                if songs.count > Self.most { feed(Array(songs.dropFirst(Self.most))) }
                return
            }
        }
        // Far down a long list, or a list that is no album or playlist (search, charts, all songs):
        // the song, then what is below it.
        try await start(songs[i])
        feed(Array(songs[(i + 1)...]))
    }

    /// Waits for Cider to have the new list, then goes to the song in it.
    private func jump(to song: MusicItem, at i: Int) async throws -> Bool {
        for _ in 0..<24 {
            try await Task.sleep(for: .milliseconds(250))
            guard let q = try await upNext(), q.count > i / 2 else { continue }
            // Songs that can't play are left out of Cider's queue: look where it should be, then anywhere.
            guard let n = q.indices.contains(i) && Self.same(q[i], song) ? i : q.firstIndex(where: { Self.same($0, song) }) else { continue }
            try await CiderAPI.post("/api/v1/playback/queue/change-to-index", ["index": n])
            return true
        }
        return false
    }

    private func upNext() async throws -> [MusicItem]? {
        (try await CiderAPI.call("/api/v1/playback/queue") as? [Obj])?.map { Self.item($0) ?? MusicItem(kind: .song, id: "", title: "") }
    }

    private static func same(_ a: MusicItem, _ b: MusicItem) -> Bool { a.id == b.id || (a.title == b.title && a.subtitle == b.subtitle) }

    /// Keeps Cider's queue topped up with the songs that follow, some at a time, until they are all
    /// in or something else was started.
    private func feed(_ rest: [MusicItem]) {
        feeder?.cancel()
        var left = rest.filter(\.playable)[...]
        feeder = Task {
            try? await Task.sleep(for: .seconds(1.5)) // Cider is still starting
            var last: MusicItem?
            while !left.isEmpty, !Task.isCancelled {
                if let q = try? await upNext() {
                    if let last, !q.contains(where: { Self.same($0, last) }) { return } // another list now
                    let now = (try? await CiderAPI.call("/api/v1/playback/now-playing") as? Obj)?["info"] as? Obj
                    let at = q.firstIndex { $0.title == now?["name"] as? String && $0.subtitle == now?["artistName"] as? String } ?? 0
                    if q.count - at < 15 {
                        for s in left.prefix(20) {
                            if Task.isCancelled { return }
                            try? await queue(s, next: false)
                            last = s
                            try? await Task.sleep(for: .milliseconds(120))
                        }
                        left = left.dropFirst(20)
                    }
                }
                try? await Task.sleep(for: .seconds(12))
            }
        }
    }

    func queue(_ item: MusicItem, next: Bool) async throws {
        try await CiderAPI.post("/api/v1/playback/\(next ? "play-next" : "play-later")", ["type": item.type, "id": item.id])
    }
}
