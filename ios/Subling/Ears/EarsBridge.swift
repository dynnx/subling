import Foundation
import Speech
import WebKit

/// Subtitles made from the sound, for the Watch browser: ios/web/ios-ears.js asks here what the
/// extension asks its offscreen page in Chrome, and the words go back to the same made.js.
///
///   → { do: "start", id, lang, hints, channel | vod, stream }   { do: "at", id, t, paused }
///     { do: "hints", id, hints }   { do: "stop", id }
///   ← { id, type: "state", phase, live, … }  { id, type: "text", words, heard, job }
///     { id, type: "edge", t }  { id, type: "error", code, message }
/// Times are the stream's own (EarsSession); the page turns them into the video's.
@available(iOS 26, *)
@MainActor
final class EarsBridge: NSObject, WKScriptMessageHandlerWithReply {
    static let shared = EarsBridge()
    /// One video at a time.
    private var session: EarsSession?
    private var id = ""
    private var order: Task<Void, Never>?
    private weak var webView: WKWebView?
    private var frame: WKFrameInfo?
    private let net = SoundSource.session()

    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        guard let m = message.body as? [String: Any], let what = m["do"] as? String, let id = m["id"] as? String else { return replyHandler(nil, "Bad message") }
        switch what {
        case "start":
            webView = message.webView
            frame = message.frameInfo.isMainFrame ? nil : message.frameInfo
            start(id, m)
        case "at":
            guard id == self.id, let s = session else { break }
            let place = EarsSession.Place(t: m["t"] as? Double ?? 0, paused: m["paused"] as? Bool ?? false)
            then { await s.at(place) }
        case "hints":
            guard id == self.id, let s = session else { break }
            let hints = Self.hints(m)
            then { await s.setHints(hints) }
        case "stop":
            if id == self.id { stop() }
        default: break
        }
        replyHandler(nil, nil)
    }

    /// The page is gone, or another one is there.
    func stop() {
        id = ""
        if let s = session { then { await s.stop() } }
        session = nil
        frame = nil
    }

    /// One after the other, as they came.
    private func then(_ work: @escaping @Sendable () async -> Void) {
        let before = order
        order = Task {
            await before?.value
            await work()
        }
    }

    private static func hints(_ m: [String: Any]) -> [String] {
        (m["hints"] as? [Any] ?? []).compactMap { $0 as? String }.filter { !$0.isEmpty && $0.count <= 60 }.prefix(100).map { $0 }
    }

    private static func source(_ m: [String: Any]) -> SoundSource? {
        if let v = m["vod"] as? String, v.range(of: #"^\d{5,20}$"#, options: .regularExpression) != nil { return .broadcast(v) }
        if let c = m["channel"] as? String, c.range(of: #"^\w{2,25}$"#, options: .regularExpression) != nil { return .channel(c.lowercased()) }
        return player(m).map { .stream($0) }
    }
    /// The address the page's player has.
    private static func player(_ m: [String: Any]) -> URL? {
        guard let s = m["stream"] as? String, let u = URL(string: s), u.scheme == "https" || u.scheme == "http" else { return nil }
        return u
    }

    private func start(_ id: String, _ m: [String: Any]) {
        stop()
        guard let source = Self.source(m) else { return post(["id": id, "type": "error", "code": "sound", "message": "The sound of this video can’t be read."]) }
        self.id = id
        let net = net, player = Self.player(m)
        let s = EarsSession(lang: String((m["lang"] as? String ?? "").prefix(12)), hints: Self.hints(m),
                            open: { try await source.open(net, player: player) }, load: { try await SoundSource.get($0, net) }, listen: Self.listener) { [weak self] o in
            let d = Self.message(o)
            // (The main queue keeps their order.)
            DispatchQueue.main.async { MainActor.assumeIsolated { if let self, self.id == id { self.post(d.merging(["id": id]) { a, _ in a }) } } }
        }
        session = s
        let place = EarsSession.Place(t: m["t"] as? Double ?? 0, paused: false)
        then {
            await s.at(place)
            await s.start()
        }
    }

    private static let listener: EarsSession.Listen = { lang, hints, emit in
        #if DEBUG
        if let port = LaunchOptions.value("-ears").flatMap(UInt16.init) { return RemoteEars(port: port, lang: lang, hints: hints, emit: emit) }
        #endif
        return EarsRecognizer(lang: lang, hints: hints, emit: emit)
    }

    nonisolated static func message(_ o: EarsSession.Out) -> [String: Any] {
        let r = { (x: Double) in (x * 1000).rounded() / 1000 }
        switch o {
        case .state(let phase, let live, let progress, let code, let message):
            var d: [String: Any] = ["type": "state", "phase": phase, "live": live, "code": code, "message": message]
            if let progress { d["progress"] = r(progress) }
            return d
        case .text(let words, let heard, let job):
            return ["type": "text", "words": words.map { [$0.text, r($0.start), r($0.end)] as [Any] }, "heard": r(heard), "job": job]
        case .edge(let t): return ["type": "edge", "t": r(t)]
        case .failed(let code, let message): return ["type": "error", "code": code, "message": message]
        }
    }

    private func post(_ m: [String: Any]) {
        if m["type"] as? String == "error" { session = nil }
        webView?.callAsyncJavaScript("if (globalThis.__slEars) globalThis.__slEars(m); return 1;", arguments: ["m": m],
                                     in: frame, in: SublingRuntime.shared.world, completionHandler: nil)
    }
}
