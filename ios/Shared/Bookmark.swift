import Foundation

/// A saved subtitle line (docs/SYNC.md, `bookmarks[id]`). The document keeps bookmarks as raw JSON
/// so fields this version doesn't know survive a sync; this is the typed view the app shows.
struct Bookmark: Identifiable, Hashable, Sendable {
    let id: String
    let ts: Int64
    let key: String
    let url: URL
    let title: String
    let site: String
    let time: Double
    let end: Double
    let text: String
    let translation: String
    let lang: String
    let thumb: String?

    var date: Date { Date(timeIntervalSince1970: Double(ts) / 1000) }

    /// nil for tombstones and entries without a usable web address.
    init?(json: JSONValue) {
        guard let o = json.objectValue, let id = o["id"]?.stringValue, !id.isEmpty,
              o["deleted"]?.boolValue != true,
              let raw = o["url"]?.stringValue, let url = URL(string: raw),
              let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http"
        else { return nil }
        self.id = id
        self.ts = o["ts"]?.int64Value ?? 0
        self.url = url
        let k = o["key"]?.stringValue ?? ""
        self.key = k.isEmpty ? VideoKey.of(raw) : k
        self.title = o["title"]?.stringValue ?? ""
        self.site = o["site"]?.stringValue ?? ""
        let t = max(0, o["time"]?.doubleValue ?? 0)
        self.time = t.isFinite ? t : 0
        self.end = max(self.time, o["end"]?.doubleValue ?? 0)
        self.text = o["text"]?.stringValue ?? ""
        self.translation = o["translation"]?.stringValue ?? ""
        self.lang = o["lang"]?.stringValue ?? ""
        let th = o["thumb"]?.stringValue ?? ""
        self.thumb = th.hasPrefix("data:image/") ? th : nil
    }

    /// JPEG/PNG bytes of the thumbnail data URL.
    var thumbData: Data? {
        guard let thumb, let comma = thumb.firstIndex(of: ",") else { return nil }
        return Data(base64Encoded: String(thumb[thumb.index(after: comma)...]))
    }

    /// YouTube's own still for videos saved without a frame (DRM, or a frame the browser couldn't read).
    var youTubeStill: URL? {
        guard key.hasPrefix("yt:") else { return nil }
        let vid = key.dropFirst(3)
        guard !vid.isEmpty, vid.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }) else { return nil }
        return URL(string: "https://i.ytimg.com/vi/\(vid)/mqdefault.jpg")
    }

    /// The address that opens the video at this line: YouTube and Netflix take `t=<seconds>`,
    /// other pages get a media fragment `#t=` (works for plain video files, ignored elsewhere).
    var openURL: URL { VideoKey.url(url, at: time) }

    /// "1:23" or "1:02:03".
    static func clock(_ seconds: Double) -> String {
        let s = wholeSeconds(seconds)
        let h = s / 3600, m = (s % 3600) / 60, r = s % 60
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, r) : String(format: "%d:%02d", m, r)
    }

    /// Seconds as a whole number, 0 for nonsense; capped (a year) so a stray huge `time` from a
    /// synced bookmark can't overflow `Int` and stop the app.
    static func wholeSeconds(_ seconds: Double) -> Int {
        guard seconds.isFinite, seconds > 0 else { return 0 }
        return Int(min(seconds, 366 * 86_400))
    }

    /// A removal as it is synced: `{ id, ts, deleted: true }`.
    static func tombstone(id: String, ts: Int64) -> JSONValue {
        .object(["id": .string(id), "ts": .number(Double(ts)), "deleted": .bool(true)])
    }
}

/// Same as SL.videoKey in the extension: one key per video ('yt:<id>', 'nf:<id>', else origin + path).
enum VideoKey {
    static func of(_ raw: String) -> String {
        guard let c = URLComponents(string: raw), let scheme = c.scheme, let host0 = c.host?.lowercased() else { return raw }
        var host = host0
        for p in ["www.", "m."] where host.hasPrefix(p) { host.removeFirst(p.count); break }
        let path = c.percentEncodedPath
        if host == "youtu.be" { return "yt:" + path.dropFirst() }
        if host == "youtube.com" || host.hasSuffix(".youtube.com") {
            if let v = c.queryItems?.first(where: { $0.name == "v" })?.value, !v.isEmpty { return "yt:" + v }
            for prefix in ["/shorts/", "/embed/", "/live/"] where path.hasPrefix(prefix) {
                let id = path.dropFirst(prefix.count).prefix { $0.isLetter || $0.isNumber || $0 == "_" || $0 == "-" }
                if id.count >= 6 { return "yt:" + id }
            }
        }
        if host == "netflix.com" || host.hasSuffix(".netflix.com"), let r = path.range(of: #"/watch/(\d+)"#, options: .regularExpression) {
            return "nf:" + path[r].dropFirst("/watch/".count)
        }
        let sch = scheme.lowercased()
        var origin = sch + "://" + host0
        // Like URL.origin: default ports are left out.
        if let port = c.port, !(sch == "https" && port == 443), !(sch == "http" && port == 80) { origin += ":\(port)" }
        var p = path
        while p.hasSuffix("/") { p.removeLast() }
        return origin + p
    }

    static func url(_ url: URL, at time: Double) -> URL {
        let secs = Bookmark.wholeSeconds(time)
        guard var c = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return url }
        let key = of(url.absoluteString)
        if key.hasPrefix("yt:") || key.hasPrefix("nf:") {
            var items = (c.queryItems ?? []).filter { $0.name != "t" && $0.name != "start" }
            if secs > 0 { items.append(URLQueryItem(name: "t", value: key.hasPrefix("yt:") ? "\(secs)s" : "\(secs)")) }
            c.queryItems = items.isEmpty ? nil : items
        } else if secs > 0 && (c.fragment ?? "").isEmpty {
            c.fragment = "t=\(secs)"
        }
        return c.url ?? url
    }
}
