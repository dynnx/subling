import Foundation

/// Apple Music's own lyrics for a song, line by line with their times, through Cider (the person's
/// own subscription). They come as TTML; Subling reads LRC, so they are turned into that.
enum AppleLyrics {
    /// nil: couldn't ask (no Cider, no key); else what Apple has, perhaps nothing.
    static func find(_ song: Song) async -> (synced: String?, plain: String?)? {
        do {
            let sf = try await CiderAPI.storefront()
            var ids: [String] = []
            if let id = song.catalogId { ids = [id] } else { ids = try await catalogIds(song, sf) }
            for id in ids {
                let d: [String: Any]
                do { d = try await CiderAPI.appleMusic("/v1/catalog/\(sf)/songs/\(id)/lyrics") } catch CiderAPI.Failure.refused { continue }
                let a = (d["data"] as? [[String: Any]])?.first?["attributes"] as? [String: Any]
                if let ttml = a?["ttml"] as? String, let got = parse(ttml) { return got }
            }
            return (nil, nil)
        } catch { return nil }
    }

    /// The song in Apple's catalogue, for one playing in the Music app (which doesn't say its number).
    private static func catalogIds(_ song: Song, _ sf: String) async throws -> [String] {
        let term = Lyrics.plainTitle(song.title) + " " + Lyrics.mainArtist(song.artist)
        let d = try await CiderAPI.appleMusic("/v1/catalog/\(sf)/search", ["term": term, "types": "songs", "limit": "10"])
        let songs = ((d["results"] as? [String: Any])?["songs"] as? [String: Any])?["data"] as? [[String: Any]] ?? []
        return songs.filter { s in
            let a = s["attributes"] as? [String: Any] ?? [:]
            let ms = (a["durationInMillis"] as? NSNumber)?.doubleValue ?? 0
            return Lyrics.same(title: a["name"] as? String ?? "", artist: a["artistName"] as? String ?? "", length: ms / 1000, as: song, within: 3)
        }.prefix(3).compactMap { $0["id"] as? String }
    }

    /// TTML → LRC (or plain lines when Apple has no times for them). "v2: " starts a line of a duet's
    /// other voice (mac/web/mpv-glue.js puts it on the other side).
    static func parse(_ ttml: String) -> (synced: String?, plain: String?)? {
        let p = TTML()
        let x = XMLParser(data: Data(ttml.utf8))
        x.delegate = p
        guard x.parse(), !p.lines.isEmpty else { return nil }
        let plain = p.lines.map(\.text).joined(separator: "\n")
        let timed = p.lines.filter { $0.begin != nil }
        guard p.timing != "None", !timed.isEmpty else { return (nil, plain) }
        var out: [String] = []
        for (i, l) in timed.enumerated() {
            out.append(stamp(l.begin!) + (p.second(l.agent) ? "v2: " : "") + l.text)
            // A pause before the next line: an empty line ends this one where Apple ends it.
            let next = i + 1 < timed.count ? timed[i + 1].begin! : .infinity
            if let e = l.end, e > l.begin!, next - e > 0.8 { out.append(stamp(e)) }
        }
        return (out.joined(separator: "\n"), plain)
    }

    static func stamp(_ t: Double) -> String {
        let cs = Int((t * 100).rounded())
        return String(format: "[%02d:%02d.%02d]", cs / 6000, (cs / 100) % 60, cs % 100)
    }

    /// "14.985", "1:02.5", "1:02:03.5" or "14.9s" → seconds.
    static func seconds(_ s: String) -> Double? {
        var t = 0.0
        for part in s.replacingOccurrences(of: "s", with: "").split(separator: ":") {
            guard let v = Double(part) else { return nil }
            t = t * 60 + v
        }
        return s.isEmpty ? nil : t
    }

    private final class TTML: NSObject, XMLParserDelegate {
        struct Line { var begin: Double?; var end: Double?; var agent: String?; var text: String }
        var lines: [Line] = []
        var timing = ""
        private var people: [String] = [] // who sings, in order; a group ("all") is none of them
        private var current: Line?
        private var skip = 0 // inside backing vocals: they overlap the line

        func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?, qualifiedName: String?, attributes a: [String: String]) {
            if name == "tt" { timing = a["itunes:timing"] ?? "" }
            if name == "ttm:agent", a["type"] != "group", let id = a["xml:id"] { people.append(id) }
            if name == "p" { current = Line(begin: a["begin"].flatMap(AppleLyrics.seconds), end: a["end"].flatMap(AppleLyrics.seconds), agent: a["ttm:agent"], text: "") }
            if skip > 0 || (current != nil && a["ttm:role"] == "x-bg") { skip += 1 }
        }

        /// Sides go by turns: the first singer's lines on the left, the next one's on the right.
        func second(_ agent: String?) -> Bool {
            guard let agent, let i = people.filter({ who in lines.contains { $0.agent == who } }).firstIndex(of: agent) else { return false }
            return i % 2 == 1
        }

        func parser(_ parser: XMLParser, foundCharacters s: String) {
            if skip == 0 { current?.text += s }
        }

        func parser(_ parser: XMLParser, didEndElement name: String, namespaceURI: String?, qualifiedName: String?) {
            if skip > 0 { skip -= 1 }
            if name == "p", var l = current {
                l.text = l.text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
                if !l.text.isEmpty { lines.append(l) }
                current = nil
            }
        }
    }
}
