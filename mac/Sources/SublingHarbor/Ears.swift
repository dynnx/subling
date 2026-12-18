import AVFoundation
import Foundation
import Network
import OSLog
import Speech

/// Subtitles made from a video's sound (docs/MADE-SUBTITLES.md): the Chrome extension sends the sound
/// of the video here, over a WebSocket that only this Mac can reach, and gets the words back with
/// their times. Apple's speech recognition does the work on this Mac; nothing goes out, nothing is kept.
///
/// One connection is one listening session:
///   → {"type":"hello"}                                 ← {"type":"hello","ok":true,"version":…,"langs":[…],"features":["hints"]}
///   → {"type":"start","lang":"es","live":true,         ← {"type":"loading"} (first use of a language) then {"type":"ready","locale":"es-ES"}
///      "hints":["Rocket League",…]}  (words to expect, at most 100; may be left out)
///   → {"type":"hints","hints":[…]}: other words to expect from now on
///   → binary: 16 kHz mono 16-bit little-endian sound   ← {"type":"text","final":false,"from":…,"to":…,"words":[["Hola",0.4,0.8],…]}
///   → {"type":"stop"}: what was heard so far is finished ← the last texts, then {"type":"done"}
///                                                      ← {"type":"error","code":…,"message":…}
/// Times are seconds of sound since "start". Each text replaces what was sent for its stretch before.
/// A browser may pair, and must once another has: "pair" and "token" in hello / start (EarsPairing.swift).
final class EarsServer: @unchecked Sendable {
    static let port: UInt16 = AppCopy.port
    static let features = ["hints", "pair"]
    static let log = Logger(subsystem: "io.github.dynnx.subling", category: "ears")

    private let queue = DispatchQueue(label: "subling.ears")
    private var listener: NWListener?
    private var sessions: [ObjectIdentifier: EarsConnection] = [:]
    private var retry = 0
    private let lock = NSLock()
    private var working = 0

    /// Some browser is getting subtitles from here right now.
    var isBusy: Bool { lock.withLock { working > 0 } }
    /// Told on the main thread when `isBusy` changes (the menu bar icon, the Dock badge).
    var onBusy: (@MainActor (Bool) -> Void)? {
        get { lock.withLock { busyHandler } }
        set { lock.withLock { busyHandler = newValue } }
    }
    private var busyHandler: (@MainActor (Bool) -> Void)?
    fileprivate func works(_ more: Int) {
        let (was, now, tell) = lock.withLock {
            let was = working > 0
            working += more
            return (was, working > 0, busyHandler)
        }
        guard was != now, let tell else { return }
        DispatchQueue.main.async { MainActor.assumeIsolated { tell(now) } }
    }

    func start() {
        queue.async { self.listen() }
    }

    /// Only a browser extension may connect: a web page can reach this port too, but the browser puts
    /// the page's address in Origin and the page can't change it.
    static func allowed(origin: String?) -> Bool {
        guard let o = origin?.lowercased() else { return false }
        return ["chrome-extension://", "moz-extension://", "safari-web-extension://"].contains { o.hasPrefix($0) && o.count > $0.count }
    }

    private func listen() {
        let ws = NWProtocolWebSocket.Options()
        ws.autoReplyPing = true
        ws.maximumMessageSize = 4 << 20
        ws.setClientRequestHandler(queue) { _, headers in
            let origin = headers.first { $0.name.lowercased() == "origin" }?.value
            let ok = Self.allowed(origin: origin)
            if !ok { Self.log.error("refused a connection from \(origin ?? "no origin", privacy: .public)") }
            return NWProtocolWebSocket.Response(status: ok ? .accept : .reject, subprotocol: nil)
        }
        let params = NWParameters.tcp
        params.allowLocalEndpointReuse = true
        params.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: NWEndpoint.Port(rawValue: Self.port)!)
        params.defaultProtocolStack.applicationProtocols.insert(ws, at: 0)
        guard let l = try? NWListener(using: params) else { return again() }
        l.newConnectionHandler = { [weak self] c in
            guard let self else { return }
            guard self.sessions.count < 6 else { return c.cancel() }
            let s = EarsConnection(c, queue: self.queue, works: { [weak self] in self?.works($0) }) { [weak self] s in self?.sessions[ObjectIdentifier(s)] = nil }
            self.sessions[ObjectIdentifier(s)] = s
            s.start()
        }
        l.stateUpdateHandler = { [weak self] st in
            switch st {
            case .ready:
                self?.retry = 0
                Self.log.info("listening on 127.0.0.1:\(Self.port)")
            case .failed(let e):
                Self.log.error("can't listen: \(e.localizedDescription, privacy: .public)")
                self?.listener?.cancel()
                self?.again()
            default: break
            }
        }
        listener = l
        l.start(queue: queue)
    }

    /// The port is taken (another copy of Subling closing, say): try again, less and less often.
    private func again() {
        listener = nil
        let wait = min(pow(2, Double(retry)) / 2, 30) // ½, 1, 2, 4… seconds
        retry = min(retry + 1, 8)
        queue.asyncAfter(deadline: .now() + wait) { [weak self] in self?.listen() }
    }
}

/// One browser connection. Everything here runs on the server's queue.
private final class EarsConnection: @unchecked Sendable {
    private let conn: NWConnection
    private let queue: DispatchQueue
    private let works: (Int) -> Void
    private let onClose: (EarsConnection) -> Void
    private var job: EarsJob? {
        didSet { if (oldValue == nil) != (job == nil) { works(job == nil ? -1 : 1) } }
    }
    private var closed = false
    /// The pairing key this browser gave (EarsPairing.swift).
    private var token: String?
    /// While a browser is connected macOS must not slow Subling down for being out of sight (App Nap),
    /// or the subtitles fall behind. The Mac may still go to sleep.
    private let awake = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "Making subtitles")

    init(_ c: NWConnection, queue: DispatchQueue, works: @escaping (Int) -> Void, onClose: @escaping (EarsConnection) -> Void) {
        conn = c
        self.queue = queue
        self.works = works
        self.onClose = onClose
    }

    func start() {
        conn.stateUpdateHandler = { [weak self] st in
            switch st {
            case .failed, .cancelled: self?.close()
            default: break
            }
        }
        conn.start(queue: queue)
        receive()
    }

    private func close() {
        guard !closed else { return }
        closed = true
        job?.cancel()
        job = nil
        conn.cancel()
        ProcessInfo.processInfo.endActivity(awake)
        onClose(self)
    }

    private func receive() {
        conn.receiveMessage { [weak self] data, ctx, _, error in
            guard let self, !self.closed else { return }
            if error != nil { return self.close() }
            let meta = ctx?.protocolMetadata(definition: NWProtocolWebSocket.definition) as? NWProtocolWebSocket.Metadata
            switch meta?.opcode {
            case .binary: if let data { self.job?.push(data) }
            case .text: if let data { self.command(data) }
            case .close, .none: return self.close()
            default: break
            }
            self.receive()
        }
    }

    private func command(_ data: Data) {
        guard let m = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], let type = m["type"] as? String else { return }
        switch type {
        case "hello":
            if let t = m["token"] as? String, !t.isEmpty { token = t }
            var paired = EarsPairing.shared.knows(token)
            var issued: String?
            if !paired, m["pair"] as? Bool == true, let t = EarsPairing.shared.pair() {
                token = t
                issued = t
                paired = true
            }
            let closed = !paired && m["pair"] as? Bool == true
            Task {
                var hello = await EarsJob.hello()
                hello["paired"] = paired
                if let issued { hello["token"] = issued }
                if closed { hello["pairing"] = "closed" }
                self.send(hello)
            }
        case "start":
            if let t = m["token"] as? String, !t.isEmpty { token = t }
            guard EarsPairing.shared.allows(token) else {
                EarsServer.log.error("refused to listen for a browser that isn't paired")
                return send(["type": "error", "code": "pair", "message": "Pair this browser with Subling: in Subling's menu, choose Pair a Browser…, then try again."])
            }
            job?.cancel()
            job = EarsJob(lang: m["lang"] as? String ?? "", live: m["live"] as? Bool ?? true, hints: EarsHints(m["hints"])) { [weak self] in self?.send($0) }
            job?.start()
        case "hints":
            job?.hints = EarsHints(m["hints"])
        case "stop":
            job?.finish()
        default: break
        }
    }

    private func send(_ m: [String: Any]) {
        guard let d = try? JSONSerialization.data(withJSONObject: m) else { return }
        queue.async {
            guard !self.closed else { return }
            let meta = NWProtocolWebSocket.Metadata(opcode: .text)
            self.conn.send(content: d, contentContext: .init(identifier: "text", metadata: [meta]), isComplete: true, completion: .contentProcessed { _ in })
        }
    }
}

/// One stretch of listening: sound in, words out.
private final class EarsJob: @unchecked Sendable {
    private let lang: String
    private let live: Bool
    private let send: ([String: Any]) -> Void
    private let sound: AsyncStream<Data>
    private let feed: AsyncStream<Data>.Continuation
    /// Sound waiting to be heard, in bytes. A model download can hold it back for minutes (that's
    /// fine), but never without end: past this much (about 25 minutes of sound) the job stops.
    static let maxQueued = 48 << 20
    private var queued = 0
    private var overflowed = false
    private var task: Task<Void, Never>?
    private let lock = NSLock()
    private var expected: EarsHints
    /// What to do with new hints once listening (the dictation model takes them itself).
    private var onHints: ((EarsHints) -> Void)?

    /// Words to expect. They may change while listening (the streamer starts another game).
    var hints: EarsHints {
        get { lock.withLock { expected } }
        set {
            let tell = lock.withLock {
                expected = newValue
                return onHints
            }
            tell?(newValue)
        }
    }

    init(lang: String, live: Bool, hints: EarsHints, send: @escaping ([String: Any]) -> Void) {
        expected = hints
        self.lang = lang
        self.live = live
        self.send = send
        (sound, feed) = AsyncStream<Data>.makeStream()
    }

    func push(_ d: Data) {
        let over = lock.withLock {
            guard !overflowed else { return false }
            queued += d.count
            if queued > Self.maxQueued { overflowed = true }
            return overflowed
        }
        if over {
            EarsServer.log.error("too much sound waiting: stopped")
            send(["type": "error", "code": "behind", "message": "Subling fell too far behind the sound. Start again."])
            cancel()
            return
        }
        feed.yield(d)
    }
    func finish() { feed.finish() }
    func cancel() {
        feed.finish()
        task?.cancel()
    }

    static func hello() async -> [String: Any] {
        var m: [String: Any] = ["type": "hello", "ok": false, "version": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "", "features": EarsServer.features]
        guard #available(macOS 26, *) else {
            m["why"] = "macos"
            return m
        }
        let a = SpeechTranscriber.isAvailable ? await SpeechTranscriber.supportedLocales : []
        let b = await DictationTranscriber.supportedLocales
        let langs = Set((a + b).map { EarsLang.base($0.identifier(.bcp47)) }).sorted()
        m["ok"] = !langs.isEmpty
        m["langs"] = langs
        return m
    }

    func start() {
        task = Task { [self] in
            guard #available(macOS 26, *) else {
                return send(["type": "error", "code": "macos", "message": "Making subtitles needs macOS 26 or later."])
            }
            do {
                try await run()
                send(["type": "done"])
            } catch is CancellationError {
            } catch let e as EarsError {
                send(["type": "error", "code": e.code, "message": e.message])
            } catch {
                EarsServer.log.error("listening failed: \(error.localizedDescription, privacy: .public)")
                send(["type": "error", "code": "failed", "message": error.localizedDescription])
            }
        }
    }

    @available(macOS 26, *)
    private func run() async throws {
        // SpeechTranscriber first (better with conversation and noise), the dictation model for the
        // languages it lacks (Russian, Arabic, Polish, Dutch…).
        let asked = Locale(identifier: EarsLang.locale(lang))
        if SpeechTranscriber.isAvailable, let loc = await SpeechTranscriber.supportedLocale(equivalentTo: asked), EarsLang.same(loc, lang) {
            let t = SpeechTranscriber(locale: loc, transcriptionOptions: [], reportingOptions: live ? [.volatileResults, .fastResults] : [], attributeOptions: [.audioTimeRange, .transcriptionConfidence])
            // This model takes hints and does nothing with them: the app uses them on its words (EarsHints.swift).
            let spelling = EarsSpelling(lang)
            try await listen(t, locale: loc) { for try await r in t.results { await self.emit(r.text, r.range, r.isFinal, spelling) } }
        } else if let loc = await DictationTranscriber.supportedLocale(equivalentTo: asked), EarsLang.same(loc, lang) {
            let t = DictationTranscriber(locale: loc, contentHints: [.farField], transcriptionOptions: [.punctuation], reportingOptions: live ? [.volatileResults, .frequentFinalization] : [], attributeOptions: [.audioTimeRange])
            try await listen(t, locale: loc, takesHints: true) { for try await r in t.results { await self.emit(r.text, r.range, r.isFinal, nil) } }
        } else {
            throw EarsError(code: "language", message: "Apple's speech recognition doesn't know this language.")
        }
    }

    @available(macOS 26, *)
    private func listen(_ module: any SpeechModule, locale: Locale, takesHints: Bool = false, results: @escaping @Sendable () async throws -> Void) async throws {
        if let install = try await AssetInventory.assetInstallationRequest(supporting: [module]) {
            send(["type": "loading"])
            try await install.downloadAndInstall()
        }
        guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [module]) else {
            throw EarsError(code: "format", message: "Apple's speech recognition isn't ready. Try again in a moment.")
        }
        let toFormat = EarsSound(to: format)
        let (input, cont) = AsyncStream<AnalyzerInput>.makeStream()
        let analyzer = SpeechAnalyzer(modules: [module])
        let reader = Task { try await results() }
        defer {
            cont.finish()
            reader.cancel()
            lock.withLock { onHints = nil }
        }
        if takesHints {
            let tell = { (h: EarsHints) in
                let c = AnalysisContext()
                c.contextualStrings = [.general: h.words]
                _ = Task { try? await analyzer.setContext(c) }
            }
            lock.withLock { onHints = tell }
            if !hints.words.isEmpty { tell(hints) }
        }
        try await analyzer.start(inputSequence: input)
        send(["type": "ready", "locale": locale.identifier(.bcp47)])
        for await d in sound {
            lock.withLock { queued -= d.count }
            try Task.checkCancellation()
            if let b = toFormat.buffer(d) { cont.yield(AnalyzerInput(buffer: b)) }
        }
        cont.finish()
        if Task.isCancelled {
            await analyzer.cancelAndFinishNow()
            throw CancellationError()
        }
        try await analyzer.finalizeAndFinishThroughEndOfInput()
        try await reader.value
    }

    @available(macOS 26, *)
    private func emit(_ text: AttributedString, _ range: CMTimeRange, _ final: Bool, _ spelling: EarsSpelling?) async {
        var words = text.runs.map { run in
            let t = run.audioTimeRange ?? range
            return EarsHints.Word(text: String(text[run.range].characters), start: t.start.seconds, end: t.end.seconds, sure: run.transcriptionConfidence ?? 1)
        }
        let h = hints
        if let spelling, !h.words.isEmpty {
            await spelling.look(up: words.map { EarsHints.bare($0.text) })
            words = h.fix(words, known: spelling.knows)
        }
        send(["type": "text", "final": final, "from": EarsLang.r2(range.start.seconds), "to": EarsLang.r2(range.end.seconds),
              "words": words.map { [$0.text, EarsLang.r2($0.start), EarsLang.r2($0.end)] as [Any] }])
    }
}

struct EarsError: Error {
    let code: String
    let message: String
}

/// 16 kHz mono 16-bit sound as the recognizer wants it (the same on every Mac seen so far).
final class EarsSound {
    private let from = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true)!
    private let to: AVAudioFormat
    private let converter: AVAudioConverter?

    init(to: AVAudioFormat) {
        self.to = to
        converter = to == from ? nil : AVAudioConverter(from: from, to: to)
        converter?.primeMethod = .none
    }

    func buffer(_ d: Data) -> AVAudioPCMBuffer? {
        let n = d.count / 2
        guard n > 0, let b = AVAudioPCMBuffer(pcmFormat: from, frameCapacity: AVAudioFrameCount(n)) else { return nil }
        b.frameLength = AVAudioFrameCount(n)
        d.withUnsafeBytes { raw in
            _ = memcpy(b.int16ChannelData![0], raw.baseAddress!, n * 2)
        }
        guard let converter else { return b }
        let cap = AVAudioFrameCount((Double(n) * to.sampleRate / from.sampleRate).rounded(.up)) + 32
        guard let out = AVAudioPCMBuffer(pcmFormat: to, frameCapacity: cap) else { return nil }
        var given = false
        converter.convert(to: out, error: nil) { _, status in
            status.pointee = given ? .noDataNow : .haveData
            given = true
            return b
        }
        return out.frameLength > 0 ? out : nil
    }
}

/// Subling's language codes ("es", "zh-TW", "pt-BR") and Apple's locales.
enum EarsLang {
    static let preferred: [String: String] = [
        "en": "en-US", "es": "es-ES", "pt": "pt-BR", "pt-br": "pt-BR", "pt-pt": "pt-PT", "fr": "fr-FR", "de": "de-DE", "it": "it-IT", "ja": "ja-JP",
        "ko": "ko-KR", "zh": "zh-CN", "zh-cn": "zh-CN", "zh-tw": "zh-TW", "yue": "yue-CN", "ru": "ru-RU", "ar": "ar-SA", "nl": "nl-NL", "tr": "tr-TR",
        "pl": "pl-PL", "sv": "sv-SE", "uk": "uk-UA", "vi": "vi-VN", "th": "th-TH", "id": "id-ID", "hi": "hi-IN", "no": "nb-NO", "nb": "nb-NO",
        "da": "da-DK", "fi": "fi-FI", "el": "el-GR", "he": "he-IL", "iw": "he-IL", "cs": "cs-CZ", "ro": "ro-RO", "hu": "hu-HU", "sk": "sk-SK",
        "hr": "hr-HR", "ca": "ca-ES", "ms": "ms-MY",
    ]
    static func locale(_ lang: String) -> String {
        let l = lang.replacingOccurrences(of: "_", with: "-")
        return preferred[l.lowercased()] ?? l
    }
    static func base(_ tag: String) -> String { String(tag.lowercased().split(separator: "-").first ?? "") }
    /// The recognizer answers with the nearest locale it has: not one of another language.
    static func same(_ loc: Locale, _ lang: String) -> Bool { base(loc.identifier(.bcp47)) == base(locale(lang)) }
    static func r2(_ x: Double) -> Double { x.isFinite ? (x * 100).rounded() / 100 : 0 }
}
