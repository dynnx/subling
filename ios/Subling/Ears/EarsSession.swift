import Foundation
import Speech

/// What listens: Apple's recognizer (EarsRecognizer), or a stand-in in tests and in the simulator.
protocol EarsListener: AnyObject, Sendable {
    /// Seconds of sound given, and how far it has answered for.
    var given: Double { get }
    var heard: Double { get }
    func push(_ pcm: [Int16])
    func finish()
    func setHints(_ h: [String])
    func hurry(through t: Double)
    func run() async throws
}

enum EarsEvent: Sendable {
    case loading(Double)
    case ready(locale: String)
    case words([EarsWord], to: Double)
}

struct EarsWord: Equatable, Sendable {
    var text: String
    var start: Double
    var end: Double
}

struct EarsFailure: Error {
    let code: String
    let message: String
    var reason = ""
}

/// One video whose subtitles are being written. It reads the stream's sound by itself and keeps ahead
/// of where the video plays: an iPhone plays a live Twitch channel about 15 seconds after its sound is
/// there to read, so even live lines are ready, with their exact times, before they are said.
///
/// Times are the stream's own: the time of day for a live stream (its playlist and WebKit's
/// getStartDate() agree on it), seconds from the start for a recording.
actor EarsSession {
    enum Out: Equatable, Sendable {
        case state(phase: String, live: Bool, progress: Double?, code: String = "", message: String = "")
        case text([EarsWord], heard: Double, job: Int)
        case edge(Double)
        case failed(code: String, message: String)
    }

    /// Where the video is, told once a second by the page.
    struct Place: Equatable, Sendable {
        var t = 0.0
        var paused = true
    }

    typealias Listen = @Sendable (_ lang: String, _ hints: [String], _ emit: @escaping @Sendable (EarsEvent) -> Void) -> any EarsListener
    typealias Load = @Sendable (URL) async throws -> Data

    private let lang: String
    private var hints: [String]
    private let out: @Sendable (Out) -> Void
    private let listen: Listen
    private let open: @Sendable () async throws -> (URL, HLSPlaylist)
    private let load: Load
    private let now: @Sendable () -> Date

    private var place: Place?
    private var told = Date.distantPast
    private var pausedSince: Date?

    private var live = false
    private var list = HLSPlaylist()
    private var url: URL?
    private var listed = Date.distantPast

    private var job = 0
    private var engine: (any EarsListener)?
    private var clock = SoundClock()
    private var from = 0.0
    private var upTo = 0.0
    private var said = false
    private var failure: Error?
    private var ended = false
    /// An ad of Twitch's is all there is to read.
    private var ad = false
    /// Stretches of a recording written already.
    private(set) var covered: [ClosedRange<Double>] = []
    private var quiet = QuietCut()
    private var task: Task<Void, Never>?

    /// Seconds of a recording written ahead; less when the battery is being saved.
    static var ahead: Double { ProcessInfo.processInfo.isLowPowerModeEnabled ? 90 : 300 }

    init(lang: String, hints: [String], open: @escaping @Sendable () async throws -> (URL, HLSPlaylist), load: @escaping Load,
         listen: @escaping Listen, now: @escaping @Sendable () -> Date = { Date() }, out: @escaping @Sendable (Out) -> Void) {
        self.lang = lang
        self.hints = hints
        self.open = open
        self.load = load
        self.listen = listen
        self.now = now
        self.out = out
    }

    func start() {
        guard task == nil else { return }
        task = Task { await self.run() }
    }

    func stop() {
        task?.cancel()
        task = nil
        engine?.finish()
        engine = nil
    }

    func at(_ p: Place) {
        told = now()
        if p.paused { pausedSince = pausedSince ?? told } else { pausedSince = nil }
        place = p
    }

    func setHints(_ h: [String]) {
        hints = h
        engine?.setHints(h)
    }

    /// Nothing to write for: the video is paused, the app is in the background or the page is gone
    /// (it stops telling where it is), or the iPhone is too hot.
    private var resting: String? {
        if ProcessInfo.processInfo.thermalState == .critical { return "hot" }
        if now().timeIntervalSince(told) > 8 { return "away" }
        // A recording goes on writing a little: the pause may be for reading a line.
        if let p = pausedSince, now().timeIntervalSince(p) > (live ? 3 : 20) { return "paused" }
        return nil
    }

    // MARK: the work

    private func run() async {
        out(.state(phase: "starting", live: false, progress: nil))
        do {
            try await begin()
            while true {
                try Task.checkCancellation()
                if let why = resting {
                    if why == "hot" { out(.state(phase: "waiting", live: live, progress: nil, code: "hot", message: "The iPhone is too warm. Subtitles go on when it has cooled down.")) }
                    while resting != nil { try await Task.sleep(for: .milliseconds(400)) }
                }
                guard let t = next(after: place?.t ?? 0) else {
                    try await refresh()
                    try await Task.sleep(for: .milliseconds(500))
                    continue
                }
                try await write(from: t)
            }
        } catch is CancellationError {
        } catch let e as EarsFailure {
            out(.failed(code: e.code, message: e.message))
        } catch {
            out(.failed(code: "sound", message: "The sound of this video can’t be read."))
        }
        engine?.finish()
        engine = nil
    }

    private func begin() async throws {
        do {
            (url, list) = try await patiently { try await self.open() }
        } catch let e as EarsHTTP {
            throw e.code == 404 ? EarsFailure(code: "offline", message: "This channel isn’t live right now.")
                : EarsFailure(code: "sound", message: "The sound of this video can’t be read. It may be for subscribers only.")
        }
        listed = now()
        live = !list.recording
        if list.encrypted { throw EarsFailure(code: "sound", message: "This site doesn’t let its sound be read.") }
        if list.segments.isEmpty { throw EarsFailure(code: "sound", message: "The sound of this video can’t be read.") }
    }

    /// A lost connection is waited out; anything the server says is final.
    private func patiently<T: Sendable>(_ work: @Sendable () async throws -> T) async throws -> T {
        var tries = 0
        while true {
            do { return try await work() } catch let e as EarsHTTP where (400..<500).contains(e.code) || tries >= 5 { throw e } catch is CancellationError { throw CancellationError() } catch {
                try Task.checkCancellation()
                tries += 1
                if tries == 3 { out(.state(phase: "waiting", live: live, progress: nil, code: "network", message: "Waiting for the internet connection…")) }
                try await Task.sleep(for: .seconds(min(8, Double(tries))))
            }
        }
    }

    /// The stream's time of a piece.
    private func time(_ s: HLSSegment) -> Double { live ? s.date ?? s.t : s.t }

    /// Where to write next for a video at `t`, or nil when the next minutes are there already.
    func next(after t: Double) -> Double? {
        var t = t
        if let c = covered.first(where: { $0.lowerBound - 1 <= t && t < $0.upperBound - 2 }) {
            if !live, c.upperBound - t > 60 { return nil }
            t = c.upperBound
        }
        if live { return t }
        guard let last = list.segments.last, t < last.t + last.d - 0.5 else {
            if !ended, list.ended { ended = true; out(.state(phase: "done", live: false, progress: nil)) }
            return nil
        }
        return t
    }

    private func cover(_ a: Double, _ b: Double) {
        guard b > a else { return }
        var all = covered + [a...b]
        all.sort { $0.lowerBound < $1.lowerBound }
        covered = all.reduce(into: []) { o, r in
            if let l = o.last, r.lowerBound <= l.upperBound + 1 { o[o.count - 1] = l.lowerBound...max(l.upperBound, r.upperBound) } else { o.append(r) }
        }
    }

    private func got(_ e: EarsEvent, _ id: Int) {
        guard id == job else { return }
        switch e {
        case .loading(let p): out(.state(phase: "loading", live: live, progress: p))
        case .ready:
            ended = false
            if !ad { out(.state(phase: "listening", live: live, progress: nil)) }
        case .words(let words, let to):
            let w = words.map { EarsWord(text: $0.text, start: clock.time($0.start), end: clock.time($0.end - 0.001) + 0.001) }
            upTo = max(upTo, clock.time(to - 0.001))
            cover(from, upTo)
            if !w.isEmpty { out(.text(w, heard: upTo, job: id)) }
        }
    }

    private func over(_ id: Int, _ e: Error?) {
        guard id == job else { return }
        said = true
        failure = e
    }

    private func refresh() async throws {
        // (The recording of a stream still going on grows: looked at again now and then.)
        guard !list.ended, let u = url, now().timeIntervalSince(listed) >= (live ? 2.5 : 30) else { return }
        listed = now()
        do {
            let load = load
            let d = try await patiently { try await load(u) }
            list = HLSPlaylist.parse(String(decoding: d, as: UTF8.self), base: u)
        } catch let e as EarsHTTP {
            // The address ran out, or the stream ended.
            guard (400..<500).contains(e.code) else { throw e }
            (url, list) = try await patiently { try await self.open() }
        }
    }

    /// One stretch: a recognizer of its own from `t` on, until the video rests or goes elsewhere.
    private func write(from start: Double) async throws {
        job += 1
        let id = job
        clock = SoundClock()
        quiet = QuietCut()
        said = false
        failure = nil
        ad = false
        let (events, put) = AsyncStream<EarsEvent>.makeStream()
        let e = listen(lang, hints) { put.yield($0) }
        engine = e
        let listening = Task {
            defer { put.finish() }
            try await e.run()
        }
        // In the order they came, the end after the last words.
        Task { [weak self] in
            for await x in events { await self?.got(x, id) }
            switch await listening.result {
            case .success: await self?.over(id, nil)
            case .failure(let error): await self?.over(id, error)
            }
        }
        defer {
            e.finish()
            listening.cancel()
            if engine === e { engine = nil }
        }
        let decoder = AACDecoder()
        var maps: [URL: Data] = [:]
        var seq = -1
        var begun = false
        var sent = start // the stream's time of the sound given so far
        from = start
        upTo = start
        // (What is there already may reach further than the video: writing goes on from its end.)
        let low = min(start, place?.t ?? start) - 3
        let stop = live ? Double.infinity : covered.map(\.lowerBound).filter { $0 > start }.min() ?? .infinity

        feeding: while !said {
            try Task.checkCancellation()
            if resting != nil { break }
            let p = place?.t ?? start
            // The video is elsewhere now.
            if p < low || p > sent + (live ? 40 : 30) { return }
            try await refresh()
            for s in list.segments where s.seq > seq {
                let t = time(s)
                if t + s.d <= start { continue }
                if t >= stop { break feeding }
                if !live, t > max(p, place?.t ?? 0) + Self.ahead || e.given - e.heard > 120 { break }
                seq = s.seq
                if s.ad { // Twitch's ads: not worth subtitles
                    if live, !begun, !ad { ad = true; out(.state(phase: "waiting", live: true, progress: nil, code: "ad", message: "Twitch sends an ad first. The subtitles start after it.")) }
                    continue
                }
                if ad { ad = false; out(.state(phase: "listening", live: true, progress: nil)) }
                if let m = s.map, maps[m] == nil { maps = [m: try await piece(m) ?? Data()] }
                guard let d = try await piece(s.url), let a = AACFrames.read(d, map: s.map.flatMap { maps[$0] }) else { continue }
                if s.jump { decoder.reset() }
                let pcm = decoder.pcm(a)
                if !begun { from = min(start, t); begun = true }
                // A hole in the stream: its words don't run together.
                if sent > start, t - sent > 1 {
                    let n = [Int16](repeating: 0, count: Int(EarsSession.rate * 1.2))
                    clock.mark(e.given, at: sent)
                    e.push(n)
                }
                clock.mark(e.given, at: t)
                e.push(pcm)
                quiet.add(pcm, until: e.given)
                sent = t + s.d
                if resting != nil || said { break }
            }
            if live {
                out(.edge(list.segments.last.map { time($0) + $0.d } ?? 0))
                // What the video says in three seconds isn't written: cut at the last quiet moment.
                if clock.time(e.heard) < p + 4, let cut = quiet.cut(after: e.heard) { e.hurry(through: cut) }
            } else if list.segments.last.map({ $0.seq <= seq }) ?? true { break }
            try await Task.sleep(for: .milliseconds(400))
        }

        // The last words, then the next stretch.
        guard begun || said else { return }
        e.finish()
        let deadline = now().addingTimeInterval(20)
        while !said, now() < deadline { try await Task.sleep(for: .milliseconds(100)) }
        if let f = failure {
            if let f = f as? EarsFailure { throw f }
            if f is CancellationError { throw f }
            try await permission(f)
            return
        }
        stumbles = 0
        if begun { cover(from, live ? upTo : sent) }
    }

    private static let rate = 16000.0
    private var stumbles = 0

    /// Apple's recognizer stopped: asked for permission if that is why, else it is started again.
    private func permission(_ error: Error) async throws {
        let off = EarsFailure(code: "permission", message: "Speech recognition is off for Subling. Turn it on in the iPhone’s Settings, under Apps → Subling.")
        #if os(iOS)
        switch SFSpeechRecognizer.authorizationStatus() {
        case .denied, .restricted: throw off
        case .notDetermined:
            let s = await withCheckedContinuation { c in SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0) } }
            if s != .authorized { throw off }
        default: break
        }
        #endif
        stumbles += 1
        if stumbles >= 3 { throw EarsFailure(code: "failed", message: "Apple’s speech recognition stopped. Try again.", reason: error.localizedDescription) }
        try await Task.sleep(for: .seconds(1))
    }

    /// One piece of sound; nil when it is gone.
    private func piece(_ u: URL) async throws -> Data? {
        let load = load
        do { return try await patiently { try await load(u) } } catch let e as EarsHTTP {
            if (400..<500).contains(e.code) { return nil }
            throw e
        }
    }
}

/// The quietest moment of the last seconds: where to cut speech that has to be written now.
struct QuietCut {
    private var loud: [(t: Double, v: Float)] = []
    mutating func add(_ pcm: [Int16], until end: Double) {
        let n = 1600
        let begin = end - Double(pcm.count) / 16000
        for (k, i) in stride(from: 0, to: pcm.count - n + 1, by: n).enumerated() {
            var sum: Float = 0
            for x in pcm[i..<(i + n)] { sum += Float(x) * Float(x) }
            loud.append((begin + (Double(k) + 0.5) * 0.1, sum / Float(n)))
        }
        if loud.count > 80 { loud.removeFirst(loud.count - 80) }
    }
    /// The middle of the quietest 0.3 s between `a` + 1.5 s and half a second before the end.
    func cut(after a: Double) -> Double? {
        guard let end = loud.last?.t else { return nil }
        var best: (Double, Float)?
        for i in loud.indices.dropFirst().dropLast() where loud[i].t > max(a + 1.5, end - 5) && loud[i].t < end - 0.5 {
            let v = loud[i - 1].v + loud[i].v + loud[i + 1].v
            if best == nil || v <= best!.1 { best = (loud[i].t, v) }
        }
        return best?.0
    }
}
