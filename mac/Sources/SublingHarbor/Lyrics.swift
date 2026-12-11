import Foundation

/// Synced lyrics for a song from LRCLIB (lrclib.net: free, open, no key), and its cover.
///
/// Neither Apple Music nor Cider hands timed lyrics to other apps, so the song's title, artist,
/// album and length are looked up on LRCLIB. Answers (and "none") are kept on disk, so a song is
/// asked about once.
enum Lyrics {
    struct Found: Codable, Equatable {
        var synced: String? // LRC: "[mm:ss.xx] line"
        var plain: String?
        var checked: Date
    }

    private static let agent = "Subling for Harbor (https://github.com/dynnx/subling)"

    private static var dir: URL {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let d = support.appendingPathComponent("Subling/lyrics", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }

    private static func cacheFile(_ song: Song) -> URL {
        dir.appendingPathComponent(Overlay.shortHash([song.title, song.artist, song.album].joined(separator: "|").lowercased()) + ".json")
    }

    static func find(_ song: Song) async -> Found? {
        let file = cacheFile(song)
        if let data = try? Data(contentsOf: file), let f = try? JSONDecoder().decode(Found.self, from: data) {
            // Found lyrics stay; "none" is asked again after a week (LRCLIB grows).
            if f.synced != nil || f.plain != nil || Date().timeIntervalSince(f.checked) < 7 * 86400 { return f }
        }
        guard let f = await lookUp(song) else { return nil } // offline: ask next time
        if let data = try? JSONEncoder().encode(f) { try? data.write(to: file) }
        return f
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

    private static func lookUp(_ song: Song) async -> Found? {
        var q: [URLQueryItem] = [
            .init(name: "track_name", value: song.title),
            .init(name: "artist_name", value: song.artist),
        ]
        if !song.album.isEmpty { q.append(.init(name: "album_name", value: song.album)) }
        if song.duration > 0 { q.append(.init(name: "duration", value: String(Int(song.duration.rounded())))) }
        switch await get("/api/get", q) {
        case .some(.some(let obj)):
            let f = Found(synced: nonEmpty(obj["syncedLyrics"]), plain: nonEmpty(obj["plainLyrics"]), checked: Date())
            if f.synced != nil { return f }
            return await search(song) ?? f
        case .some(.none):
            return await search(song) ?? Found(synced: nil, plain: nil, checked: Date())
        case .none:
            return nil
        }
    }

    /// No exact match: search by title and artist, and take synced lyrics of about the same length.
    private static func search(_ song: Song) async -> Found? {
        let title = plainTitle(song.title)
        guard let url = URL(string: "https://lrclib.net/api/search"),
              var c = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        c.queryItems = [.init(name: "track_name", value: title), .init(name: "artist_name", value: song.artist)]
        guard let u = c.url, let list = await fetchJSON(u) as? [[String: Any]] else { return nil }
        let close = list.filter { item in
            guard song.duration > 0, let d = (item["duration"] as? NSNumber)?.doubleValue else { return true }
            return abs(d - song.duration) <= 4
        }
        if let hit = close.first(where: { nonEmpty($0["syncedLyrics"]) != nil }) ?? close.first {
            return Found(synced: nonEmpty(hit["syncedLyrics"]), plain: nonEmpty(hit["plainLyrics"]), checked: Date())
        }
        return nil
    }

    /// nil: no answer (offline); .some(nil): not found; .some(obj): found.
    private static func get(_ path: String, _ q: [URLQueryItem]) async -> [String: Any]?? {
        guard var c = URLComponents(string: "https://lrclib.net" + path) else { return nil }
        c.queryItems = q
        guard let url = c.url else { return nil }
        var req = URLRequest(url: url, timeoutInterval: 12)
        req.setValue(agent, forHTTPHeaderField: "User-Agent")
        guard let (data, res) = try? await URLSession.shared.data(for: req), let http = res as? HTTPURLResponse else { return nil }
        if http.statusCode == 404 { return .some(nil) }
        guard http.statusCode == 200 else { return nil }
        return .some(try? JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    private static func fetchJSON(_ url: URL) async -> Any? {
        var req = URLRequest(url: url, timeoutInterval: 12)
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
