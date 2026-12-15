// Tries the iPhone's subtitles-from-the-sound code on this Mac (nothing is played):
//   ios/scripts/ears-tool/run.sh live  <channel> <lang> <seconds> [hint,hint,…]
//   ios/scripts/ears-tool/run.sh vod   <broadcast id> <lang> <from> <seconds> [hint,hint,…]
//   ios/scripts/ears-tool/run.sh hls   <m3u8 address> <lang> <seconds>
//   ios/scripts/ears-tool/run.sh session <channel or broadcast id> <lang> <seconds> [behind or from]
//   ios/scripts/ears-tool/run.sh serve <port>      the simulator has no speech recognition: a debug
//                                                  build of the app started with `-ears <port>` asks here
import Foundation
import Network

setvbuf(stdout, nil, _IOLBF, 0)
let args = CommandLine.arguments
let start = Date()
func now() -> Double { Date().timeIntervalSince1970 }
func f(_ x: Double) -> String { String(format: "%.2f", x) }
func say(_ s: String) { print("[\(f(Date().timeIntervalSince(start)))] \(s)") }

func listen(_ source: SoundSource, lang: String, from: Double, seconds: Double, hints: [String]) async throws {
    let net = SoundSource.session()
    var (url, list) = try await source.open(net)
    say("\(list.segments.count) pieces, recording \(list.recording), encrypted \(list.encrypted), first date \(list.segments.first?.date.map(f) ?? "-")")
    let clock = Locked(SoundClock())
    let decoder = AACDecoder()
    let live = !list.recording
    let box = Locked<EarsRecognizer?>(nil)
    let r = EarsRecognizer(lang: lang, hints: hints) { e in
        switch e {
        case .loading(let p): say("downloading \(f(p))")
        case .ready(let l): say("ready \(l)")
        case .words(let w, let to):
            let c = clock.value
            let t = c.time(w.first?.start ?? 0), z = c.time(w.last?.end ?? to)
            let late = live ? " said \(f(now() - z)) s ago," : ""
            say("\(live ? "" : f(t) + "–" + f(z))\(late) \(f((box.value?.given ?? 0) - to)) s behind the feed, \(f(z - t)) s long: \(w.map(\.text).joined())")
        }
    }
    box.value = r
    let run = Task { do { try await r.run() } catch let e as EarsFailure { say("failed: \(e.code) \(e.message) \(e.reason)") } catch { say("failed: \(error)") } }
    var seq = -1, given = 0.0
    var t0: Double?
    outer: while true {
        for s in list.segments where s.seq > seq && s.t + s.d > (live ? 0 : from) {
            seq = s.seq
            let at = live ? s.date ?? s.t : s.t
            if t0 == nil { t0 = at }
            if at - t0! >= seconds { break outer }
            if s.ad { say("ad"); continue }
            let d = try await SoundSource.get(s.url, net)
            var head: Data?
            if let m = s.map { head = try await SoundSource.get(m, net) }
            guard let a = AACFrames.read(d, map: head) else { say("no sound in a piece (\(d.count) bytes, \(d.prefix(8).map { String($0, radix: 16) }))"); continue }
            let pcm = decoder.pcm(a)
            if given == 0 { say("a piece: \(d.count) bytes, \(a.frames.count) frames, \(a.rate) Hz, \(a.channels) ch, \(pcm.count) samples for \(f(s.d)) s") }
            clock.update { $0.mark(given, at: at) }
            given += Double(pcm.count) / 16000
            r.push(pcm)
        }
        if list.recording { break }
        try await Task.sleep(for: .seconds(1))
        list = HLSPlaylist.parse(String(decoding: try await SoundSource.get(url, net), as: UTF8.self), base: url)
    }
    say("\(f(given)) s of sound given; \(clock.value.marks.count) marks")
    r.finish()
    await run.value
}

final class Locked<T>: @unchecked Sendable {
    private let lock = NSLock()
    private var v: T
    init(_ v: T) { self.v = v }
    var value: T { get { lock.withLock { v } } set { lock.withLock { v = newValue } } }
    func update(_ f: (inout T) -> Void) { lock.withLock { f(&v) } }
}

/// One TCP connection is one listening. In: a line of JSON {lang, hints}, then blocks of
/// [4-byte length][16-bit sound]; length 0 ends it, 0xFFFFFFFF + 4 bytes: hurry to that moment (ms).
/// Out: lines of JSON.
final class Serve: @unchecked Sendable {
    let c: NWConnection
    var r: EarsRecognizer?
    init(_ c: NWConnection) { self.c = c }
    func send(_ o: [String: Any]) {
        c.send(content: (try! JSONSerialization.data(withJSONObject: o)) + Data([10]), completion: .contentProcessed { _ in })
    }
    func go() {
        c.start(queue: .main)
        line(Data())
    }
    func line(_ got: Data) {
        c.receive(minimumIncompleteLength: 1, maximumLength: 1) { d, _, done, e in
            guard let d, e == nil else { return }
            if d == Data([10]) { self.begin(got) } else { self.line(got + d) }
        }
    }
    func begin(_ head: Data) {
        guard let o = (try? JSONSerialization.jsonObject(with: head)) as? [String: Any] else { return c.cancel() }
        say("listening: \(String(decoding: head, as: UTF8.self))")
        let r = EarsRecognizer(lang: o["lang"] as? String ?? "", hints: o["hints"] as? [String] ?? []) { e in
            switch e {
            case .loading(let p): self.send(["loading": p])
            case .ready(let l): self.send(["ready": l])
            case .words(let w, let to): self.send(["words": w.map { [$0.text, $0.start, $0.end] }, "to": to])
            }
        }
        self.r = r
        Task {
            do { try await r.run(); self.send(["done": true]) } catch let e as EarsFailure { self.send(["code": e.code, "message": e.message]) } catch { self.send(["code": "failed", "message": "\(error)"]) }
            say("done")
        }
        block()
    }
    func block() {
        c.receive(minimumIncompleteLength: 4, maximumLength: 4) { d, _, _, e in
            guard let d, d.count == 4, e == nil else { self.r?.finish(); return }
            let n = d.withUnsafeBytes { $0.loadUnaligned(as: UInt32.self) }
            if n == 0 { self.r?.finish(); return }
            let size = n == .max ? 4 : Int(n)
            self.c.receive(minimumIncompleteLength: size, maximumLength: size) { b, _, _, e in
                guard let b, b.count == size, e == nil else { self.r?.finish(); return }
                if n == .max { self.r?.hurry(through: Double(b.withUnsafeBytes { $0.loadUnaligned(as: UInt32.self) }) / 1000) }
                else { self.r?.push(b.withUnsafeBytes { Array($0.bindMemory(to: Int16.self)) }) }
                self.block()
            }
        }
    }
}

/// The app's whole session, with a video playing `behind` seconds after the live sound (or from `at`).
func session(_ source: SoundSource, lang: String, at: Double?, behind: Double, seconds: Double, hints: [String]) async {
    let net = SoundSource.session()
    let t0 = now()
    let place: @Sendable () -> Double = { at.map { $0 + now() - t0 } ?? now() - behind }
    let s = EarsSession(lang: lang, hints: hints, open: { try await source.open(net) }, load: { try await SoundSource.get($0, net) },
                        listen: { EarsRecognizer(lang: $0, hints: $1, emit: $2) }) { o in
        switch o {
        case .edge: break
        case .text(let w, _, let job):
            let a = w.first!.start, z = w.last!.end
            say("job \(job): starts in \(f(a - place())) s, \(f(z - a)) s long: \(w.map(\.text).joined())")
        default: say("\(o)")
        }
    }
    await s.at(.init(t: place(), paused: false))
    await s.start()
    while now() - t0 < seconds {
        try? await Task.sleep(for: .seconds(1))
        await s.at(.init(t: place(), paused: false))
    }
    await s.stop()
}

if args.count > 4, args[1] == "session" {
    let channel = Int(args[2]) == nil
    await session(channel ? .channel(args[2]) : .broadcast(args[2]), lang: args[3], at: channel ? nil : Double(args.count > 5 ? args[5] : "0"),
                  behind: Double(args.count > 5 ? args[5] : "18")!, seconds: Double(args[4])!, hints: [])
} else if args.count > 4, args[1] == "live" {
    try await listen(.channel(args[2]), lang: args[3], from: 0, seconds: Double(args[4])!, hints: args.count > 5 ? args[5].components(separatedBy: ",") : [])
} else if args.count > 5, args[1] == "vod" {
    try await listen(.broadcast(args[2]), lang: args[3], from: Double(args[4])!, seconds: Double(args[5])!, hints: args.count > 6 ? args[6].components(separatedBy: ",") : [])
} else if args.count > 4, args[1] == "hls" {
    try await listen(.stream(URL(string: args[2])!), lang: args[3], from: 0, seconds: Double(args[4])!, hints: [])
} else if args.count > 2, args[1] == "serve" {
    let p = NWParameters.tcp
    p.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: NWEndpoint.Port(args[2])!)
    let l = try NWListener(using: p)
    var all: [Serve] = []
    l.newConnectionHandler = { c in let s = Serve(c); all.append(s); s.go() }
    l.start(queue: .main)
    say("waiting on 127.0.0.1:\(args[2])")
    while true { try await Task.sleep(for: .seconds(3600)) }
} else { print("see the top of ios/scripts/ears-tool/main.swift") }
