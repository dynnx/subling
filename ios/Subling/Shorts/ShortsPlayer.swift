import Observation
import UIKit
import WebKit

/// The one YouTube player of the Shorts tab: YouTube's own embedded player (IFrame API) in a page
/// whose address names the app, as YouTube asks of apps. It moves from clip to clip
/// (`loadVideoById`), so only one ever plays. `ios/web/feed/frame.js` inside the player's frame
/// passes on the clock and the subtitle file the player loads; nothing is drawn over the picture.
@MainActor
@Observable
final class ShortsPlayer: NSObject {
    struct Track: Equatable { let lang: String; let auto: Bool }

    enum Event {
        case info(id: String, tracks: [Track])
        case subtitles(id: String, lang: String, text: String)
        case time(Double)
        case ended
        case failed(id: String, code: Int)
    }

    private(set) var playing = false
    private(set) var time = 0.0
    private(set) var duration = 0.0
    private(set) var videoId: String?
    /// YouTube's player code couldn't be loaded (offline).
    private(set) var offline = false
    var rate = 1.0 { didSet { if rate != oldValue { run("feed.rate(r)", ["r": rate]) } } }

    @ObservationIgnored var onEvent: ((Event) -> Void)?
    @ObservationIgnored private(set) var webView: WKWebView!
    @ObservationIgnored private(set) var frame: WKFrameInfo?
    @ObservationIgnored private var lang = ""
    @ObservationIgnored private var pageReady = false

    override init() {
        super.init()
        let c = WKWebViewConfiguration()
        c.allowsInlineMediaPlayback = true
        c.mediaTypesRequiringUserActionForPlayback = []
        c.allowsPictureInPictureMediaPlayback = false
        c.dataDetectorTypes = []
        let ucc = c.userContentController
        let world = SublingRuntime.shared.world
        ucc.addUserScript(WKUserScript(source: Self.file("content/inject.js"), injectionTime: .atDocumentStart, forMainFrameOnly: false, in: .page))
        ucc.addUserScript(WKUserScript(source: Self.file("ios/feed/frame.js"), injectionTime: .atDocumentStart, forMainFrameOnly: false, in: world))
        ucc.addUserScript(WKUserScript(source: Self.file("ios/feed/player.js"), injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: .page))
        ucc.add(WeakHandler(self), contentWorld: world, name: "feed")
        ucc.add(WeakHandler(self), contentWorld: .page, name: "feedHost")
        webView = WKWebView(frame: CGRect(x: 0, y: 0, width: 270, height: 480), configuration: c)
        webView.silenceInSimulator()
        webView.isOpaque = false
        webView.backgroundColor = .black
        webView.scrollView.backgroundColor = .black
        // Swipes over the video belong to the feed.
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.accessibilityLabel = String(localized: "Video")
        #if DEBUG
        webView.isInspectable = true
        #endif
    }

    private static func file(_ path: String) -> String {
        (try? String(contentsOf: WebScheme.root.appendingPathComponent(path), encoding: .utf8)) ?? ""
    }

    /// Opens the player page; a new learning language opens it again (the player's caption language).
    private func prepare(_ language: String) {
        guard lang != language || offline else { return }
        lang = language
        offline = false
        pageReady = false
        frame = nil
        let html = Self.file("ios/feed/player.html").replacingOccurrences(of: "<html>", with: "<html data-lang=\"\(language.filter { $0.isLetter || $0 == "-" })\">")
        let app = (Bundle.main.bundleIdentifier ?? "io.github.dynnx.subling").lowercased()
        webView.loadHTMLString(html, baseURL: URL(string: "https://\(app)/"))
    }

    // MARK: control

    func load(_ id: String, start: Double = 0, language: String) {
        videoId = id
        time = start
        duration = 0
        playing = false
        prepare(language)
        pending = (id, start)
        flush()
    }

    @ObservationIgnored private var pending: (String, Double)?
    private func flush() {
        guard pageReady, let p = pending else { return }
        pending = nil
        run("feed.load(id, t)", ["id": p.0, "t": p.1])
    }

    func play() { run("feed.play()") }
    func pause() { run("feed.pause()"); playing = false }
    func stop() { pending = nil; videoId = nil; run("feed.stop()"); playing = false }
    func seek(_ t: Double) { time = t; run("feed.seek(t)", ["t": t]) }

    /// Asks the player for its subtitles in a language; they arrive as `.subtitles`.
    func showSubtitles(_ t: Track) {
        webView.callAsyncJavaScript("return globalThis.__slFeed ? await globalThis.__slFeed.captions(l, k) : false;",
                                    arguments: ["l": t.lang, "k": t.auto ? "asr" : ""], in: frame, in: SublingRuntime.shared.world, completionHandler: nil)
    }

    private func run(_ js: String, _ args: [String: Any] = [:]) {
        webView.callAsyncJavaScript("if (window.feed) \(js); return 1;", arguments: args, in: nil, in: .page, completionHandler: nil)
    }

    // MARK: messages

    fileprivate func received(_ message: WKScriptMessage) {
        guard let m = message.body as? [String: Any], let kind = m["kind"] as? String else { return }
        if message.name == "feedHost" {
            guard message.frameInfo.isMainFrame else { return }
            switch kind {
            case "ready":
                pageReady = true
                if rate != 1 { run("feed.rate(r)", ["r": rate]) }
                flush()
            case "offline": offline = true; lang = ""
            case "state":
                guard (m["id"] as? String) == videoId else { return }
                let s = (m["state"] as? NSNumber)?.intValue ?? -1
                if s != 3 { playing = s == 1 } // 3: buffering, still "playing" to the person
                if s == 0 { onEvent?(.ended) }
            case "error":
                if let id = m["id"] as? String { onEvent?(.failed(id: id, code: (m["code"] as? NSNumber)?.intValue ?? 0)) }
            default: break
            }
            return
        }
        // From the player's frame only.
        let host = message.frameInfo.securityOrigin.host
        guard host == "youtube.com" || host.hasSuffix(".youtube.com") else { return }
        switch kind {
        case "frame":
            frame = message.frameInfo
        case "info":
            guard let id = m["id"] as? String else { return }
            let tracks = (m["tracks"] as? [[String: Any]] ?? []).map { Track(lang: $0["lang"] as? String ?? "", auto: $0["asr"] as? Bool ?? false) }
            onEvent?(.info(id: id, tracks: tracks))
        case "subs":
            guard let id = m["id"] as? String, let text = m["text"] as? String, (m["translated"] as? Bool) != true else { return }
            onEvent?(.subtitles(id: id, lang: m["lang"] as? String ?? "", text: text))
        case "time":
            // The clock of the clip before, still running down, is not this one's.
            guard (m["v"] as? String) == videoId else { return }
            time = (m["t"] as? NSNumber)?.doubleValue ?? 0
            duration = (m["d"] as? NSNumber)?.doubleValue ?? 0
            onEvent?(.time(time))
        default: break
        }
    }
}

extension ShortsPlayer: WKNavigationDelegate, WKUIDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        // The page itself and YouTube's frames; a tap on YouTube's logo or title opens YouTube.
        if action.navigationType == .linkActivated, let url = action.request.url {
            if url.scheme == "https" { await UIApplication.shared.open(url) }
            return .cancel
        }
        return .allow
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, url.scheme == "https" { UIApplication.shared.open(url) }
        return nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        let l = lang
        lang = ""
        if let id = videoId { pending = (id, time) }
        prepare(l)
    }
}

/// A web view keeps its message handlers; this one doesn't keep the player.
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var player: ShortsPlayer?
    init(_ p: ShortsPlayer) { player = p }
    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        MainActor.assumeIsolated { player?.received(message) }
    }
}
