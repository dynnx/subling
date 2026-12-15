import XCTest

/// Subtitles made from the sound (Subling/Ears): the playlists, the sound inside a piece, which
/// moment it belongs to, and a whole session with a made-up recognizer. Nothing here uses the network.
final class EarsTests: XCTestCase {
    private let base = URL(string: "https://example.com/a/list.m3u8")!

    private func fixture(_ name: String) throws -> Data {
        let u = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "tone", withExtension: name))
        return try Data(contentsOf: u)
    }

    // MARK: playlists

    func testAttributesKeepCommasInQuotes() {
        let a = HLSPlaylist.attributes(#"#EXT-X-STREAM-INF:BANDWIDTH=160000,CODECS="mp4a.40.2,avc1.4D",VIDEO="audio_only""#)
        XCTAssertEqual(a, ["BANDWIDTH": "160000", "CODECS": "mp4a.40.2,avc1.4D", "VIDEO": "audio_only"])
    }

    func testTheVersionWithTheLeastPicture() {
        let twitch = """
        #EXTM3U
        #EXT-X-STREAM-INF:BANDWIDTH=6000000,CODECS="avc1.64002A,mp4a.40.2",RESOLUTION=1920x1080,VIDEO="chunked"
        https://example.com/big.m3u8
        #EXT-X-STREAM-INF:BANDWIDTH=7000000,CODECS="mp4a.40.2",VIDEO="audio_only"
        https://example.com/sound.m3u8
        """
        XCTAssertEqual(HLSPlaylist.smallest(twitch, base: base)?.absoluteString, "https://example.com/sound.m3u8")
        let other = """
        #EXTM3U
        #EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=1280x720
        720/p.m3u8
        #EXT-X-STREAM-INF:BANDWIDTH=200000,RESOLUTION=284x160
        160/p.m3u8
        """
        XCTAssertEqual(HLSPlaylist.smallest(other, base: base)?.absoluteString, "https://example.com/a/160/p.m3u8")
        let apart = "#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",DEFAULT=YES,URI=\"fr.m3u8\"\n" + other
        XCTAssertEqual(HLSPlaylist.smallest(apart, base: base)?.absoluteString, "https://example.com/a/fr.m3u8")
    }

    func testALivePlaylist() {
        let p = HLSPlaylist.parse("""
        #EXTM3U
        #EXT-X-TARGETDURATION:6
        #EXT-X-MEDIA-SEQUENCE:40
        #EXT-X-DATERANGE:ID="stitched-ad-1",CLASS="twitch-stitched-ad",START-DATE="2026-12-15T20:00:02.000Z",DURATION=2.0
        #EXT-X-PROGRAM-DATE-TIME:2026-12-15T20:00:00.000Z
        #EXTINF:2.000,live
        a.ts
        #EXT-X-DISCONTINUITY
        #EXTINF:2.000,
        b.ts
        #EXTINF:2.000,Amazon|123
        c.ts
        #EXT-X-PROGRAM-DATE-TIME:2026-12-15T20:00:10.500Z
        #EXTINF:2.000,live
        d.ts
        """, base: base)
        XCTAssertFalse(p.recording)
        XCTAssertFalse(p.encrypted)
        XCTAssertEqual(p.segments.map(\.seq), [40, 41, 42, 43])
        XCTAssertEqual(p.segments.map(\.ad), [false, true, true, false])
        XCTAssertEqual(p.segments.map(\.jump), [false, true, false, false])
        let first = p.segments[0].date!
        XCTAssertEqual(p.segments.map { $0.date! - first }, [0, 2, 4, 10.5])
        XCTAssertEqual(first, 1797364800, accuracy: 0.001)
    }

    func testTheRecordingOfAStreamStillGoingOn() {
        let p = HLSPlaylist.parse("#EXTM3U\n#EXT-X-PLAYLIST-TYPE:EVENT\n#EXTINF:10.0,\n0.ts\n#EXTINF:10.0,\n1.ts\n", base: base)
        XCTAssertTrue(p.recording)
        XCTAssertFalse(p.ended)
        XCTAssertEqual(p.segments.map(\.t), [0, 10])
        XCTAssertTrue(HLSPlaylist.parse("#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"k\"\n#EXTINF:1,\n0.ts\n#EXT-X-ENDLIST", base: base).encrypted)
    }

    // MARK: sound

    func testTheSameSoundInThreeWrappings() throws {
        let plain = try XCTUnwrap(AACFrames.read(fixture("aac"), map: nil))
        XCTAssertEqual(plain.rate, 48000)
        XCTAssertEqual(plain.channels, 2)
        XCTAssertGreaterThan(plain.frames.count, 90)
        let ts = try XCTUnwrap(AACFrames.read(fixture("ts"), map: nil))
        XCTAssertEqual(ts, plain)
        let whole = try fixture("mp4")
        let mp4 = try XCTUnwrap(AACFrames.read(whole, map: whole))
        XCTAssertEqual(mp4.rate, 48000)
        XCTAssertEqual(mp4.frames, plain.frames)
        // An ID3 tag first, as in packed audio.
        let tagged = Data([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 5, 1, 2, 3, 4, 5]) + (try fixture("aac"))
        XCTAssertEqual(AACFrames.read(tagged, map: nil), plain)
        XCTAssertNil(AACFrames.read(Data("<html>not found</html>".utf8), map: nil))
        XCTAssertNil(AACFrames.read(Data(), map: nil))
    }

    func testDecodingGoesOnFromPieceToPiece() throws {
        let a = try XCTUnwrap(AACFrames.read(fixture("ts"), map: nil))
        let d = AACDecoder()
        let one = d.pcm(a), two = d.pcm(a)
        XCTAssertEqual(Double(one.count + two.count) / 16000, Double(a.frames.count * 2048) / 48000, accuracy: 0.1)
        XCTAssertGreaterThan(two.map { abs(Int($0)) }.max() ?? 0, 1000)
    }

    func testDamagedSoundIsLeftOut() throws {
        let d = try fixture("mp4")
        for cut in stride(from: 1, to: d.count, by: 97) {
            _ = AACFrames.read(d.prefix(cut), map: d.prefix(cut))
            _ = AACFrames.read(try fixture("ts").prefix(cut), map: nil)
        }
    }

    // MARK: moments

    func testSoundClock() {
        var c = SoundClock()
        c.mark(0, at: 100)
        c.mark(2, at: 102.05)
        c.mark(4, at: 130) // an ad was left out
        XCTAssertEqual(c.marks.count, 2)
        XCTAssertEqual(c.time(3), 103, accuracy: 0.001)
        XCTAssertEqual(c.time(5), 131, accuracy: 0.001)
    }

    func testCutAtTheQuietestMoment() throws {
        var q = QuietCut()
        XCTAssertNil(q.cut(after: 0))
        var pcm = [Int16](repeating: 8000, count: 16000 * 6)
        for i in (16000 * 4)..<(16000 * 4 + 6400) { pcm[i] = 10 }
        q.add(pcm, until: 6)
        XCTAssertEqual(try XCTUnwrap(q.cut(after: 0)), 4.2, accuracy: 0.15)
        XCTAssertNil(q.cut(after: 5), "too little since the last words")
    }

    // MARK: a whole session

    /// Says one word in the middle of each two seconds it is given.
    private final class Fake: EarsListener, @unchecked Sendable {
        private let lock = NSLock()
        private var g = 0.0, h = 0.0, over = false
        let emit: @Sendable (EarsEvent) -> Void
        init(_ emit: @escaping @Sendable (EarsEvent) -> Void) { self.emit = emit }
        var given: Double { lock.withLock { g } }
        var heard: Double { lock.withLock { h } }
        func push(_ pcm: [Int16]) { lock.withLock { g += Double(pcm.count) / 16000 } }
        func finish() { lock.withLock { over = true } }
        func setHints(_ h: [String]) {}
        func hurry(through t: Double) {}
        func run() async throws {
            emit(.ready(locale: "fr-FR"))
            while true {
                let (a, b, end) = lock.withLock { (h, g, over) }
                if b - a >= 1.9 {
                    lock.withLock { h = a + 2 }
                    emit(.words([EarsWord(text: "w", start: a + 0.8, end: a + 1.2)], to: a + 2))
                } else if end { return }
                try await Task.sleep(for: .milliseconds(5))
            }
        }
    }

    private final class Log: @unchecked Sendable {
        private let lock = NSLock()
        private var all: [EarsSession.Out] = []
        private var _starts = 0
        func add(_ o: EarsSession.Out) { lock.withLock { all.append(o) } }
        func started() { lock.withLock { _starts += 1 } }
        var outs: [EarsSession.Out] { lock.withLock { all } }
        var starts: Int { lock.withLock { _starts } }
        var words: [Double] { outs.flatMap { o -> [Double] in if case .text(let w, _, _) = o { return w.map(\.start) } else { return [] } } }
        var phases: [String] { outs.compactMap { o -> String? in if case .state(let p, _, _, let code, _) = o { return code.isEmpty ? p : "\(p):\(code)" } else { return nil } } }
    }

    private func session(_ text: String, _ log: Log) throws -> EarsSession {
        let list = HLSPlaylist.parse(text, base: base), base = base, piece = try fixture("ts")
        return EarsSession(lang: "fr", hints: [], open: { (base, list) }, load: { u in u == base ? Data(text.utf8) : piece },
                           listen: { _, _, emit in log.started(); return Fake(emit) }, out: { log.add($0) })
    }

    private func wait(_ s: String, _ seconds: Double = 15, _ ok: () async -> Bool) async throws {
        let end = Date().addingTimeInterval(seconds)
        while await !ok() {
            if Date() > end { return XCTFail("not in time: \(s)") }
            try await Task.sleep(for: .milliseconds(30))
        }
    }

    func testARecordingIsWrittenFromWhereItPlays() async throws {
        let log = Log()
        let s = try session("#EXTM3U\n#EXT-X-PLAYLIST-TYPE:EVENT\n" + (0..<30).map { "#EXTINF:2.0,\n\($0).ts\n" }.joined() + "#EXT-X-ENDLIST\n", log)
        await s.at(.init(t: 40, paused: false))
        await s.start()
        try await wait("the end") { log.phases.contains("done") }
        XCTAssertEqual(log.words.count, 10)
        XCTAssertEqual(try XCTUnwrap(log.words.first), 40.8, accuracy: 0.15)
        XCTAssertEqual(try XCTUnwrap(log.words.last), 58.8, accuracy: 0.3)
        // Back to the start: only what is missing is written.
        await s.at(.init(t: 0, paused: false))
        try await wait("the start") { log.words.count >= 30 }
        XCTAssertEqual(log.words[10], 0.8, accuracy: 0.15)
        let covered = await s.covered
        XCTAssertEqual(covered.count, 1)
        // Nothing left: it doesn't listen again and again.
        let n = log.starts
        try await Task.sleep(for: .seconds(1))
        XCTAssertEqual(log.starts, n)
        XCTAssertLessThanOrEqual(n, 3)
        await s.stop()
    }

    func testWritingGoesOnFromItsEndWhileTheVideoIsFurtherBack() async throws {
        let log = Log()
        let s = try session("#EXTM3U\n" + (0..<60).map { "#EXTINF:2.0,\n\($0).ts\n" }.joined() + "#EXT-X-ENDLIST\n", log)
        await s.at(.init(t: 60, paused: false))
        await s.start()
        try await wait("the end") { log.phases.contains("done") }
        await s.at(.init(t: 20, paused: false))
        try await wait("the stretch before") { await s.covered.first?.lowerBound ?? 99 <= 20 }
        XCTAssertLessThanOrEqual(log.starts, 3)
        await s.stop()
    }

    func testALiveStreamTellsTheTimeOfDay() async throws {
        let log = Log(), day = 1797364800.0
        let s = try session("""
        #EXTM3U
        #EXT-X-MEDIA-SEQUENCE:7
        #EXT-X-PROGRAM-DATE-TIME:2026-12-15T20:00:00.000Z
        #EXTINF:2.0,Amazon
        ad.ts
        #EXTINF:2.0,live
        a.ts
        #EXTINF:2.0,live
        b.ts
        #EXT-X-PROGRAM-DATE-TIME:2026-12-15T20:00:20.000Z
        #EXTINF:2.0,live
        c.ts
        #EXTINF:2.0,live
        e.ts
        """, log)
        await s.at(.init(t: day, paused: false))
        await s.start()
        // (The hole before the last piece gets a silence, which this recognizer hears a word in.)
        try await wait("after the hole") { await s.at(.init(t: day, paused: false)); return log.words.contains { $0 > day + 20 } }
        let said = log.words.map { (($0 - day) * 2).rounded() / 2 }
        XCTAssertEqual(Array(said.prefix(2)), [3, 5], "\(log.outs)")
        XCTAssertTrue(log.phases.starts(with: ["starting"]))
        XCTAssertTrue(log.phases.contains("waiting:ad"))
        XCTAssertEqual(log.phases.last, "listening")
        XCTAssertTrue(log.outs.contains(.edge(day + 24)))
        // Paused, and then the page is silent: it rests, and takes it up again without a storm.
        await s.at(.init(t: day + 6, paused: false))
        let n = log.starts
        try await Task.sleep(for: .seconds(1.2))
        XCTAssertEqual(log.starts, n)
        await s.stop()
    }

    func testWhatTheServerRefusesIsSaid() async throws {
        for (code, says) in [(404, "offline"), (403, "sound")] {
            let log = Log()
            let s = EarsSession(lang: "fr", hints: [], open: { throw EarsHTTP(code: code) }, load: { _ in Data() }, listen: { _, _, e in Fake(e) }, out: { log.add($0) })
            await s.start()
            try await wait("the error") { if case .failed(let c, _)? = log.outs.last { return c == says } else { return false } }
        }
    }
}
