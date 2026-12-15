import AVFoundation
import Foundation

/// The sound of an HLS stream (Twitch's audio-only version, or the smallest version of another
/// site's), read piece by piece on its own: a page in WebKit can't hand its sound to the app.
/// No UIKit here (see EarsRecognizer).

// MARK: - playlists (pure)

struct HLSSegment: Equatable, Sendable {
    var url: URL
    /// Its number in the stream (a live playlist moves on).
    var seq: Int
    /// Seconds from the start of the playlist.
    var t: Double
    var d: Double
    /// The time of day it was made, when the playlist says it (1970 seconds).
    var date: Double?
    var map: URL?
    /// Not the stream itself: an ad put in by Twitch.
    var ad = false
    /// The stream's clock breaks before it.
    var jump = false
}

struct HLSPlaylist: Equatable, Sendable {
    var segments: [HLSSegment] = []
    var ended = false
    /// A recording, perhaps of a stream still going on (it grows at its end).
    var recording = false
    var encrypted = false
    var target = 6.0

    static func attributes(_ line: String) -> [String: String] {
        var out: [String: String] = [:]
        let body = line.drop { $0 != ":" }.dropFirst()
        var key = "", value = "", inKey = true, quoted = false
        func put() {
            let k = key.trimmingCharacters(in: .whitespaces)
            if !k.isEmpty { out[k] = value }
            key = ""; value = ""; inKey = true
        }
        for c in body {
            if inKey {
                if c == "=" { inKey = false } else if c == "," { put() } else { key.append(c) }
            } else if c == "\"" { quoted.toggle() } else if c == ",", !quoted { put() } else { value.append(c) }
        }
        put()
        return out
    }

    /// In a list of versions: the one with the sound and the least picture.
    static func smallest(_ text: String, base: URL) -> URL? {
        let lines = text.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }
        for l in lines where l.hasPrefix("#EXT-X-MEDIA:") {
            let a = attributes(l)
            if a["TYPE"] == "AUDIO", let u = a["URI"], let url = URL(string: u, relativeTo: base)?.absoluteURL, a["DEFAULT"] != "NO" { return url }
        }
        var best: (URL, Double)?
        for (i, l) in lines.enumerated() where l.hasPrefix("#EXT-X-STREAM-INF:") {
            guard let next = lines[(i + 1)...].first(where: { !$0.hasPrefix("#") }), let url = URL(string: next, relativeTo: base)?.absoluteURL else { continue }
            let a = attributes(l)
            let codecs = a["CODECS"] ?? ""
            let only = a["VIDEO"] == "audio_only" || (a["RESOLUTION"] == nil && codecs.contains("mp4a") && !codecs.contains(","))
            let size = only ? 0 : Double(a["BANDWIDTH"] ?? "") ?? 1e12
            if best == nil || size < best!.1 { best = (url, size) }
        }
        return best?.0
    }

    static let iso: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    static func date(_ s: String) -> Double? {
        (iso.date(from: s) ?? ISO8601DateFormatter().date(from: s))?.timeIntervalSince1970
    }

    static func parse(_ text: String, base: URL) -> HLSPlaylist {
        var p = HLSPlaylist()
        var t = 0.0, d = 0.0, seq = 0, title = "", map: URL?, date: Double?, jump = false
        var ads: [(Double, Double)] = []
        for raw in text.split(whereSeparator: \.isNewline) {
            let l = raw.trimmingCharacters(in: .whitespaces)
            if l.hasPrefix("#EXTINF:") {
                let v = l.dropFirst(8).split(separator: ",", maxSplits: 1)
                d = Double(v.first ?? "") ?? 0
                title = v.count > 1 ? String(v[1]) : ""
            } else if l.hasPrefix("#EXT-X-MEDIA-SEQUENCE:") { seq = Int(l.dropFirst(22)) ?? 0 }
            else if l.hasPrefix("#EXT-X-TARGETDURATION:") { p.target = Double(l.dropFirst(22)) ?? 6 }
            else if l.hasPrefix("#EXT-X-PROGRAM-DATE-TIME:") { date = Self.date(String(l.dropFirst(25))) }
            else if l == "#EXT-X-DISCONTINUITY" { jump = true }
            else if l == "#EXT-X-ENDLIST" { p.ended = true; p.recording = true }
            else if l.hasPrefix("#EXT-X-PLAYLIST-TYPE:") { p.recording = true }
            else if l.hasPrefix("#EXT-X-KEY:") { if (attributes(l)["METHOD"] ?? "NONE") != "NONE" { p.encrypted = true } }
            else if l.hasPrefix("#EXT-X-MAP:") { map = attributes(l)["URI"].flatMap { URL(string: $0, relativeTo: base)?.absoluteURL } }
            else if l.hasPrefix("#EXT-X-DATERANGE:") {
                let a = attributes(l)
                if a["CLASS"] == "twitch-stitched-ad", let s = a["START-DATE"].flatMap(Self.date), let len = Double(a["DURATION"] ?? "") { ads.append((s, s + len)) }
            } else if !l.isEmpty, !l.hasPrefix("#"), let url = URL(string: l, relativeTo: base)?.absoluteURL {
                var s = HLSSegment(url: url, seq: seq, t: t, d: d, date: date, map: map, jump: jump)
                s.ad = title.contains("Amazon") || ads.contains { r in date.map { $0 + 0.01 >= r.0 && $0 < r.1 - 0.01 } ?? false }
                p.segments.append(s)
                seq += 1
                t += d
                if let now = date { date = now + d }
                jump = false
            }
        }
        return p
    }
}

// MARK: - the sound inside a piece (pure)

/// Coded sound: AAC frames and how to read them.
struct AACFrames: Equatable {
    /// AudioSpecificConfig: object type, sample rate and channels.
    var object = 2
    var rate = 48000.0
    var channels = 2
    var frames: [Data] = []

    static let rates: [Double] = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]

    /// From a transport stream, plain ADTS (with or without an ID3 tag before it), or fragmented MP4.
    static func read(_ data: Data, map: Data?) -> AACFrames? {
        let b = [UInt8](data)
        if b.count > 188, b[0] == 0x47, b[188] == 0x47 { return adts(ts(b)) }
        if let map, let r = mp4([UInt8](map), b) { return r }
        var at = 0
        if b.count > 10, b[0] == 0x49, b[1] == 0x44, b[2] == 0x33 {
            at = 10 + (Int(b[6]) << 21 | Int(b[7]) << 14 | Int(b[8]) << 7 | Int(b[9]))
        }
        return at < b.count ? adts(Array(b[at...])) : nil
    }

    /// The bytes of the first AAC stream in an MPEG transport stream.
    static func ts(_ b: [UInt8]) -> [UInt8] {
        var out: [UInt8] = []
        var pmt = -1, pid = -1
        var p = 0
        while p + 188 <= b.count {
            defer { p += 188 }
            guard b[p] == 0x47 else { return out }
            let start = b[p + 1] & 0x40 != 0
            let id = Int(b[p + 1] & 0x1F) << 8 | Int(b[p + 2])
            let ctl = (b[p + 3] >> 4) & 3
            guard ctl & 1 != 0 else { continue }
            let end = p + 188
            var o = p + 4 + (ctl & 2 != 0 ? Int(b[p + 4]) + 1 : 0)
            if id == 0, start, pmt < 0 {
                guard o < end else { continue }
                o += Int(b[o]) + 1
                guard o + 11 < end else { continue }
                pmt = Int(b[o + 10] & 0x1F) << 8 | Int(b[o + 11])
            } else if id == pmt, start, pid < 0 {
                guard o < end else { continue }
                o += Int(b[o]) + 1
                guard o + 11 < end else { continue }
                let stop = min(end, o + 3 + (Int(b[o + 1] & 0x0F) << 8 | Int(b[o + 2])) - 4)
                var q = o + 12 + (Int(b[o + 10] & 0x0F) << 8 | Int(b[o + 11]))
                while q + 4 < stop {
                    if b[q] == 0x0F { pid = Int(b[q + 1] & 0x1F) << 8 | Int(b[q + 2]); break }
                    q += 5 + (Int(b[q + 3] & 0x0F) << 8 | Int(b[q + 4]))
                }
            } else if id == pid, pid > 0 {
                if start { o += o + 8 < end ? 9 + Int(b[o + 8]) : 188 }
                if o < end { out.append(contentsOf: b[o..<end]) }
            }
        }
        return out
    }

    static func adts(_ b: [UInt8]) -> AACFrames? {
        var r = AACFrames()
        var i = 0
        while i + 7 <= b.count {
            guard b[i] == 0xFF, b[i + 1] & 0xF6 == 0xF0 else { i += 1; continue }
            let size = Int(b[i + 3] & 3) << 11 | Int(b[i + 4]) << 3 | Int(b[i + 5]) >> 5
            let head = b[i + 1] & 1 == 1 ? 7 : 9
            let freq = Int(b[i + 2] >> 2) & 15
            guard size > head, freq < rates.count else { i += 1; continue }
            guard i + size <= b.count else { break }
            r.object = Int(b[i + 2] >> 6) + 1
            r.rate = rates[freq]
            r.channels = max(1, Int(b[i + 2] & 1) << 2 | Int(b[i + 3]) >> 6)
            r.frames.append(Data(b[(i + head)..<(i + size)]))
            i += size
        }
        return r.frames.isEmpty ? nil : r
    }

    // Fragmented MP4: which track is the sound, and its frames' sizes in each fragment.
    private static func u32(_ b: [UInt8], _ i: Int) -> Int { i + 4 <= b.count && i >= 0 ? Int(b[i]) << 24 | Int(b[i + 1]) << 16 | Int(b[i + 2]) << 8 | Int(b[i + 3]) : 0 }
    private static func boxes(_ b: [UInt8], _ from: Int, _ to: Int) -> [(String, Int, Int, Int)] {
        var out: [(String, Int, Int, Int)] = []
        var i = from
        while i + 8 <= to {
            var size = u32(b, i), head = 8
            if size == 1 { size = u32(b, i + 8) << 32 | u32(b, i + 12); head = 16 } else if size == 0 { size = to - i }
            guard size >= head, i + size <= to else { break }
            out.append((String(decoding: b[(i + 4)..<(i + 8)], as: UTF8.self), i + head, i + size, i))
            i += size
        }
        return out
    }
    private static func find(_ b: [UInt8], _ path: [String], _ from: Int, _ to: Int) -> (Int, Int)? {
        guard let first = path.first else { return (from, to) }
        for x in boxes(b, from, to) where x.0 == first { if let r = find(b, Array(path.dropFirst()), x.1, x.2) { return r } }
        return nil
    }

    static func mp4(_ head: [UInt8], _ b: [UInt8]) -> AACFrames? {
        guard let moov = find(head, ["moov"], 0, head.count) else { return nil }
        var r = AACFrames()
        var track = -1
        for trak in boxes(head, moov.0, moov.1) where trak.0 == "trak" {
            guard let hdlr = find(head, ["mdia", "hdlr"], trak.1, trak.2), u32(head, hdlr.0 + 8) == 0x736F_756E, // soun
                  let tkhd = find(head, ["tkhd"], trak.1, trak.2),
                  let stsd = find(head, ["mdia", "minf", "stbl", "stsd"], trak.1, trak.2) else { continue }
            track = u32(head, tkhd.0 + (head[tkhd.0] == 1 ? 20 : 12))
            guard let entry = boxes(head, stsd.0 + 8, stsd.1).first, entry.0 == "mp4a", let esds = find(head, ["esds"], entry.1 + 28, entry.2) else { return nil }
            // The AudioSpecificConfig is the descriptor with tag 5.
            var i = esds.0 + 4
            while i + 2 < esds.1 {
                let tag = head[i]
                var n = 0
                i += 1
                while i < esds.1 { let c = head[i]; i += 1; n = n << 7 | Int(c & 0x7F); if c & 0x80 == 0 { break } }
                if tag == 3 { i += 3 } else if tag == 4 { i += 13 } else if tag == 5, i + 1 < esds.1 {
                    r.object = Int(head[i] >> 3)
                    let f = Int(head[i] & 7) << 1 | Int(head[i + 1] >> 7)
                    guard f < rates.count else { return nil }
                    r.rate = rates[f]
                    r.channels = max(1, Int(head[i + 1] >> 3) & 15)
                    break
                } else { i += n }
            }
            break
        }
        guard track >= 0 else { return nil }
        var usual = 0
        if let trex = boxes(head, moov.0, moov.1).filter({ $0.0 == "mvex" }).flatMap({ boxes(head, $0.1, $0.2) }).first(where: { $0.0 == "trex" && u32(head, $0.1 + 4) == track }) { usual = u32(head, trex.1 + 16) }
        for moof in boxes(b, 0, b.count) where moof.0 == "moof" {
            for traf in boxes(b, moof.1, moof.2) where traf.0 == "traf" {
                guard let tfhd = find(b, ["tfhd"], traf.1, traf.2), u32(b, tfhd.0 + 4) == track else { continue }
                let flags = u32(b, tfhd.0) & 0xFFFFFF
                var o = tfhd.0 + 8, base = moof.3, size = usual
                if flags & 1 != 0 { base = u32(b, o) << 32 | u32(b, o + 4); o += 8 }
                if flags & 2 != 0 { o += 4 }
                if flags & 8 != 0 { o += 4 }
                if flags & 0x10 != 0 { size = u32(b, o) }
                var at = base
                for run in boxes(b, traf.1, traf.2) where run.0 == "trun" {
                    let f = u32(b, run.1) & 0xFFFFFF
                    let n = u32(b, run.1 + 4)
                    var q = run.1 + 8
                    if f & 1 != 0 { at = base + Int(Int32(truncatingIfNeeded: u32(b, q))); q += 4 }
                    if f & 4 != 0 { q += 4 }
                    for _ in 0..<min(n, 100_000) {
                        var len = size
                        if f & 0x100 != 0 { q += 4 }
                        if f & 0x200 != 0 { len = u32(b, q); q += 4 }
                        if f & 0x400 != 0 { q += 4 }
                        if f & 0x800 != 0 { q += 4 }
                        guard len > 0, at >= 0, at + len <= b.count, q <= run.2 else { break }
                        r.frames.append(Data(b[at..<(at + len)]))
                        at += len
                    }
                }
            }
        }
        return r.frames.isEmpty ? nil : r
    }
}

// MARK: - decoding

/// AAC frames → 16 kHz mono, one stream from piece to piece (no clicks where they join).
final class AACDecoder {
    private var converter: AVAudioConverter?
    private var from: AVAudioFormat?
    private var like = AACFrames()
    private let to = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true)!

    func reset() { converter = nil }

    func pcm(_ a: AACFrames) -> [Int16] {
        if converter == nil || like.rate != a.rate || like.channels != a.channels || like.object != a.object {
            like = a
            like.frames = []
            var d = AudioStreamBasicDescription(mSampleRate: a.rate, mFormatID: kAudioFormatMPEG4AAC, mFormatFlags: UInt32(a.object), mBytesPerPacket: 0,
                                                mFramesPerPacket: 1024, mBytesPerFrame: 0, mChannelsPerFrame: UInt32(min(2, a.channels)), mBitsPerChannel: 0, mReserved: 0)
            guard let f = AVAudioFormat(streamDescription: &d), let c = AVAudioConverter(from: f, to: to) else { return [] }
            c.downmix = true
            from = f
            converter = c
        }
        guard let converter, let from else { return [] }
        var next = 0
        var out: [Int16] = []
        while true {
            guard let b = AVAudioPCMBuffer(pcmFormat: to, frameCapacity: 16384) else { break }
            var error: NSError?
            let st = converter.convert(to: b, error: &error) { _, status in
                guard next < a.frames.count else {
                    status.pointee = .noDataNow
                    return nil
                }
                // A hundred frames at a time.
                let some = a.frames[next..<min(next + 100, a.frames.count)]
                next += some.count
                let c = AVAudioCompressedBuffer(format: from, packetCapacity: AVAudioPacketCount(some.count), maximumPacketSize: some.map(\.count).max() ?? 1)
                var at = 0
                for (i, f) in some.enumerated() {
                    f.withUnsafeBytes { c.data.advanced(by: at).copyMemory(from: $0.baseAddress!, byteCount: f.count) }
                    c.packetDescriptions![i] = AudioStreamPacketDescription(mStartOffset: Int64(at), mVariableFramesInPacket: 0, mDataByteSize: UInt32(f.count))
                    at += f.count
                }
                c.byteLength = UInt32(at)
                c.packetCount = AVAudioPacketCount(some.count)
                status.pointee = .haveData
                return c
            }
            if b.frameLength > 0 { out.append(contentsOf: UnsafeBufferPointer(start: b.int16ChannelData![0], count: Int(b.frameLength))) }
            if st == .error { self.converter = nil; break }
            if st != .haveData || b.frameLength == 0 { break }
        }
        return out
    }
}

// MARK: - which moment a piece of sound belongs to

/// Sound given to the recognizer (seconds) ↔ the stream's own time. They run together until a piece
/// is missing, an ad is left out or the listening starts elsewhere.
struct SoundClock: Sendable {
    private(set) var marks: [(s: Double, t: Double)] = []
    mutating func mark(_ s: Double, at t: Double) {
        if let l = marks.last, abs(l.t + s - l.s - t) < 0.12 { return }
        marks.append((s, t))
        if marks.count > 300 { marks.removeFirst(100) }
    }
    func time(_ s: Double) -> Double {
        let m = marks.last { $0.s <= s + 0.001 } ?? marks.first
        return m.map { $0.t + s - $0.s } ?? s
    }
}

// MARK: - where the playlist is

enum SoundSource: Equatable, Sendable {
    case channel(String)
    case broadcast(String)
    /// Any other HLS stream: the address the page's player has.
    case stream(URL)

    private static let twitchClient = "kimne78kx3ncx6brgo4mv6wki5h1ko" // the public id twitch.tv itself uses

    static func session() -> URLSession {
        let c = URLSessionConfiguration.ephemeral
        c.httpShouldSetCookies = false
        c.urlCache = nil
        c.timeoutIntervalForRequest = 12
        return URLSession(configuration: c)
    }

    static func get(_ url: URL, _ s: URLSession) async throws -> Data {
        let (d, r) = try await s.data(from: url)
        let code = (r as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(code) else { throw EarsHTTP(code: code) }
        return d
    }

    /// What Twitch only gives subscribers is asked for at the address the page's own player has
    /// (theirs, when they are signed in).
    func open(_ s: URLSession, player: URL?) async throws -> (URL, HLSPlaylist) {
        do { return try await open(s) } catch let e as EarsHTTP where e.code == 403 {
            guard let player, self != .stream(player) else { throw e }
            return try await Self.stream(player).open(s)
        }
    }

    /// The address of the playlist with only the sound (or the least picture), and what it says now.
    func open(_ s: URLSession) async throws -> (URL, HLSPlaylist) {
        var url: URL
        switch self {
        case .channel(let login): url = try await Self.twitch(login, vod: false, s)
        case .broadcast(let id): url = try await Self.twitch(id, vod: true, s)
        case .stream(let u): url = u
        }
        var text = String(decoding: try await Self.get(url, s), as: UTF8.self)
        guard text.hasPrefix("#EXTM3U") else { throw EarsHTTP(code: 0) }
        if text.contains("#EXT-X-STREAM-INF") {
            guard let small = HLSPlaylist.smallest(text, base: url) else { throw EarsHTTP(code: 0) }
            url = small
            text = String(decoding: try await Self.get(url, s), as: UTF8.self)
        }
        return (url, HLSPlaylist.parse(text, base: url))
    }

    private static func twitch(_ id: String, vod: Bool, _ s: URLSession) async throws -> URL {
        let field = vod ? "videoPlaybackAccessToken(id:$v," : "streamPlaybackAccessToken(channelName:$v,"
        var req = URLRequest(url: URL(string: "https://gql.twitch.tv/gql")!)
        req.httpMethod = "POST"
        req.setValue(twitchClient, forHTTPHeaderField: "Client-ID")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: [
            "query": "query($v:\(vod ? "ID" : "String")!){t:\(field)params:{platform:\"web\",playerBackend:\"mediaplayer\",playerType:\"site\"}){value signature}}",
            "variables": ["v": id],
        ])
        let (d, _) = try await s.data(for: req)
        guard let o = try JSONSerialization.jsonObject(with: d) as? [String: Any], let t = (o["data"] as? [String: Any])?["t"] as? [String: Any],
              let token = t["value"] as? String, let sig = t["signature"] as? String else { throw EarsHTTP(code: 403) }
        var c = URLComponents(string: vod ? "https://usher.ttvnw.net/vod/\(id).m3u8" : "https://usher.ttvnw.net/api/channel/hls/\(id).m3u8")!
        c.queryItems = ["allow_source": "true", "allow_audio_only": "true", "player": "twitchweb", "sig": sig, "token": token].map { URLQueryItem(name: $0.key, value: $0.value) }
        // (A + in the token would be read as a space.)
        c.percentEncodedQuery = c.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        return c.url!
    }
}

struct EarsHTTP: Error { let code: Int }
