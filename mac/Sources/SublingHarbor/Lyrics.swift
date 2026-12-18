import Foundation

/// Lyrics for a song, and its cover.
///
/// Apple Music's own when Cider is connected (AppleLyrics.swift), else LRCLIB's (lrclib.net: free,
/// open, no key), else words without times from lyrics.ovh. The last two are asked by title,
/// artist, album and length, nothing more. Answers are kept on disk, so a song is asked about once.
enum Lyrics {
    struct Found: Codable, Equatable {
        var synced: String? // LRC: "[mm:ss.xx] line"
        var plain: String?
        var checked: Date
        var source: String? // where they are from (nil: before there were several sources)
        var apple: Bool? // Apple was asked too (Cider was open)
        var voices: Bool? // a duet's lines say whose they are (Apple's, since the flowing lyrics)
        var shift: Double? // seconds the lines come sooner (+) or later (−), set by hand for this song
    }

    private static let agent = "Subling (https://github.com/dynnx/subling)"

    private static var dir: URL {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let d = support.appendingPathComponent(AppCopy.folder + "/lyrics", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }

    private static func cacheFile(_ song: Song) -> URL {
        dir.appendingPathComponent(Overlay.shortHash([song.title, song.artist, song.album].joined(separator: "|").lowercased()) + ".json")
    }

    /// The timing nudge for a song (kept with its lyrics on disk), and setting it.
    static func shift(_ song: Song) -> Double {
        (try? Data(contentsOf: cacheFile(song))).flatMap { try? JSONDecoder().decode(Found.self, from: $0) }?.shift ?? 0
    }

    @discardableResult
    static func setShift(_ song: Song, _ value: Double) -> Bool {
        let file = cacheFile(song)
        guard let data = try? Data(contentsOf: file), var f = try? JSONDecoder().decode(Found.self, from: data) else { return false }
        f.shift = value == 0 ? nil : value
        guard let out = try? JSONEncoder().encode(f) else { return false }
        return (try? out.write(to: file)) != nil
    }

    static func find(_ song: Song) async -> Found? {
        let file = cacheFile(song)
        var old: Found?
        if let data = try? Data(contentsOf: file), let f = try? JSONDecoder().decode(Found.self, from: data) {
            // Lyrics with times stay; anything less is asked again after a week (the sources grow),
            // or at once when it was looked up before there were several sources.
            if f.synced != nil {
                // Apple's lines kept before they said who sings: asked for once more.
                if f.source != "Apple Music" || f.voices == true { return f }
                guard await CiderAPI.answers(), let s = await AppleLyrics.find(song)?.synced else { return f }
                var new = f
                new.synced = s
                new.voices = true
                if let data = try? JSONEncoder().encode(new) { try? data.write(to: file) }
                return new
            }
            if f.source != nil, Date().timeIntervalSince(f.checked) < 7 * 86400 {
                if f.apple == true { return f }
                if await !CiderAPI.answers() { return f } // else Apple can be asked now
            }
            old = f
        }
        let (found, sure, apple) = await lookUp(song)
        guard var f = found ?? (sure ? Found(synced: nil, plain: old?.plain, checked: Date(), source: "none") : nil) else {
            return old?.plain != nil ? old : nil // couldn't ask them all: ask next time
        }
        f.apple = apple
        f.shift = old?.shift
        if f.synced != nil || sure, let data = try? JSONEncoder().encode(f) { try? data.write(to: file) }
        return f
    }

    /// Apple's own lyrics first (they fit the recording), then LRCLIB, then lyrics without times.
    /// `sure`: every source answered, so "none" can be believed for a while.
    private static func lookUp(_ song: Song) async -> (Found?, sure: Bool, apple: Bool) {
        var plain: Found?
        let apple = await AppleLyrics.find(song)
        if let s = apple?.synced { return (Found(synced: s, plain: apple?.plain, checked: Date(), source: "Apple Music", voices: true), true, true) }
        if let p = apple?.plain { plain = Found(synced: nil, plain: p, checked: Date(), source: "Apple Music") }
        let lib = await lrclib(song)
        if var f = lib.found {
            f.source = "LRCLIB"
            if f.synced != nil { return (f, true, apple != nil) }
            if plain == nil, f.plain != nil { plain = f }
        }
        if plain == nil, let p = await ovh(song) { plain = Found(synced: nil, plain: p, checked: Date(), source: "lyrics.ovh") }
        return (plain, lib.answered, apple != nil)
    }

    /// lyrics.ovh: words only, no times.
    private static func ovh(_ song: Song) async -> String? {
        let allowed = CharacterSet.urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))
        guard let a = mainArtist(song.artist).addingPercentEncoding(withAllowedCharacters: allowed),
              let t = plainTitle(song.title).addingPercentEncoding(withAllowedCharacters: allowed), !a.isEmpty, !t.isEmpty,
              let u = URL(string: "https://api.lyrics.ovh/v1/\(a)/\(t)"), let obj = await fetchJSON(u) as? [String: Any],
              let text = nonEmpty(obj["lyrics"]) else { return nil }
        // Some start with a heading of the site they came from.
        let lines = text.components(separatedBy: .newlines).filter { !$0.hasPrefix("Paroles de la chanson") }
        return nonEmpty(lines.joined(separator: "\n"))
    }

    /// "Stromae & Camila Cabello" → "Stromae".
    static func mainArtist(_ a: String) -> String {
        let first = a.replacingOccurrences(of: #"\s*(,|&| x | feat\.? | ft\.? | with ).*$"#, with: "", options: [.regularExpression, .caseInsensitive])
        return first.trimmingCharacters(in: .whitespaces).isEmpty ? a : first.trimmingCharacters(in: .whitespaces)
    }

    private static func folded(_ s: String) -> String {
        s.folding(options: [.diacriticInsensitive, .caseInsensitive, .widthInsensitive], locale: nil).filter { $0.isLetter || $0.isNumber }
    }

    /// The same recording: its title and (first) artist, and about its length.
    static func same(title: String, artist: String, length: Double, as song: Song, within: Double) -> Bool {
        if song.duration > 0, length > 0, abs(length - song.duration) > within { return false }
        let (a, b) = (folded(plainTitle(title)), folded(plainTitle(song.title)))
        guard !a.isEmpty, !b.isEmpty, a == b || a.hasPrefix(b) || b.hasPrefix(a) else { return false }
        let (x, y) = (folded(artist), folded(mainArtist(song.artist)))
        return y.isEmpty || x.contains(y) || folded(song.artist).contains(folded(mainArtist(artist)))
    }

    /// "Song (feat. X) - Remastered 2011" → "Song".
    static func plainTitle(_ t: String) -> String {
        var s = t
        for p in [#"\s*[\(\[](feat\.?|ft\.?|with|from)[^\)\]]*[\)\]]"#, #"\s+-\s+.*(remaster|version|edit|mix|live|mono|stereo).*$"#,
                  #"\s*[\(\[][^\)\]]*(remaster|version|edit|live|mono|stereo)[^\)\]]*[\)\]]"#] {
            s = s.replacingOccurrences(of: p, with: "", options: [.regularExpression, .caseInsensitive])
        }
        return s.trimmingCharacters(in: .whitespaces)
    }

    private static func lrclib(_ song: Song) async -> (found: Found?, answered: Bool) {
        var q: [URLQueryItem] = [
            .init(name: "track_name", value: song.title),
            .init(name: "artist_name", value: song.artist),
        ]
        if !song.album.isEmpty { q.append(.init(name: "album_name", value: song.album)) }
        if song.duration > 0 { q.append(.init(name: "duration", value: String(Int(song.duration.rounded())))) }
        guard let exact = await get("/api/get", q) else { return (nil, false) }
        let f = exact.map { Found(synced: nonEmpty($0["syncedLyrics"]), plain: nonEmpty($0["plainLyrics"]), checked: Date()) }
        if f?.synced != nil { return (f, true) }
        // No exact match: by title and artist, then by words, and the same recording among the answers.
        var plain = f?.plain != nil ? f : nil
        let title = plainTitle(song.title), artist = mainArtist(song.artist)
        for q in [[URLQueryItem(name: "track_name", value: title), .init(name: "artist_name", value: artist)], [.init(name: "q", value: title + " " + artist)]] {
            var c = URLComponents(string: "https://lrclib.net/api/search")
            c?.queryItems = q
            guard let u = c?.url, let list = await fetchJSON(u) as? [[String: Any]] else { return (plain, false) }
            let close = list.filter {
                same(title: $0["trackName"] as? String ?? "", artist: $0["artistName"] as? String ?? "",
                     length: ($0["duration"] as? NSNumber)?.doubleValue ?? 0, as: song, within: 4)
            }
            if let hit = close.first(where: { nonEmpty($0["syncedLyrics"]) != nil }) {
                return (Found(synced: nonEmpty(hit["syncedLyrics"]), plain: nonEmpty(hit["plainLyrics"]), checked: Date()), true)
            }
            if plain == nil, let p = close.lazy.compactMap({ nonEmpty($0["plainLyrics"]) }).first { plain = Found(synced: nil, plain: p, checked: Date()) }
        }
        return (plain, true)
    }

    /// nil: no answer (offline); .some(nil): not found; .some(obj): found.
    private static func get(_ path: String, _ q: [URLQueryItem]) async -> [String: Any]?? {
        guard var c = URLComponents(string: "https://lrclib.net" + path) else { return nil }
        c.queryItems = q
        guard let url = c.url else { return nil }
        var req = URLRequest(url: url, timeoutInterval: 8)
        req.setValue(agent, forHTTPHeaderField: "User-Agent")
        guard let (data, res) = try? await URLSession.shared.data(for: req), let http = res as? HTTPURLResponse else { return nil }
        if http.statusCode == 404 { return .some(nil) }
        guard http.statusCode == 200 else { return nil }
        return .some(try? JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    private static func fetchJSON(_ url: URL) async -> Any? {
        var req = URLRequest(url: url, timeoutInterval: 8)
        req.setValue(agent, forHTTPHeaderField: "User-Agent")
        guard let (data, res) = try? await URLSession.shared.data(for: req), (res as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return try? JSONSerialization.jsonObject(with: data)
    }

    private static func nonEmpty(_ v: Any?) -> String? {
        guard let s = v as? String, !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        return s
    }

    // MARK: cover

    /// The song's cover as JPEG data: Cider gives its address; for Apple Music, Apple's own search.
    static func artwork(_ song: Song) async -> Data? {
        var url = song.artwork
        if url == nil {
            var c = URLComponents(string: "https://itunes.apple.com/search")
            c?.queryItems = [.init(name: "term", value: "\(song.artist) \(plainTitle(song.title))"),
                             .init(name: "entity", value: "song"), .init(name: "limit", value: "5")]
            if let u = c?.url, let obj = await fetchJSON(u) as? [String: Any], let results = obj["results"] as? [[String: Any]] {
                let byArtist = results.filter { (($0["artistName"] as? String) ?? "").lowercased().contains(song.artist.lowercased()) }
                let pool = byArtist.isEmpty ? results : byArtist
                let best = pool.first { ($0["collectionName"] as? String)?.lowercased() == song.album.lowercased() } ?? pool.first
                if let a = best?["artworkUrl100"] as? String { url = URL(string: a.replacingOccurrences(of: "100x100bb", with: "600x600bb")) }
            }
        }
        guard let url, url.scheme == "https" else { return nil }
        guard let (data, res) = try? await URLSession.shared.data(from: url), (res as? HTTPURLResponse)?.statusCode == 200, data.count < 5_000_000 else { return nil }
        return data
    }
}
