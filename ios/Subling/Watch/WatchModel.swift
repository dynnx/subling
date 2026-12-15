import Foundation
import Observation
import UIKit
import WebKit

/// The Watch browser: one web view with Subling's content scripts in it (SublingRuntime.configureWatch).
/// For the extension it is "the tab" (tabs.query / tabs.sendMessage / tabs.create all land here).
@MainActor
@Observable
final class WatchModel: NSObject, SublingTab {
    @ObservationIgnored let webView: WKWebView
    /// Frames (iframes) whose content scripts said hello, for tabs.sendMessage and storage changes.
    @ObservationIgnored var frames: [WKFrameInfo] = []

    private(set) var url: URL?
    private(set) var title = ""
    private(set) var canGoBack = false
    private(set) var canGoForward = false
    private(set) var isLoading = false
    private(set) var progress = 0.0
    /// The start page shows over the browser (nothing opened yet, or the person went home).
    var showStart = true
    /// Landscape with the page's player filling the screen (Subling's subtitles on top).
    private(set) var fullscreen = false
    private(set) var preparingFile = false
    var fileError: String?

    @ObservationIgnored private var kvo: [NSKeyValueObservation] = []
    /// Set for a moment when Subling's shadowing asks for the microphone (see app.event "mic").
    @ObservationIgnored var micAllowedUntil = Date.distantPast
    @ObservationIgnored private var pendingSubtitle: (name: String, text: String)?
    @ObservationIgnored private var subtitleTask: Task<Void, Never>?

    override init() {
        let c = WKWebViewConfiguration()
        // Subtitles made from the sound: Apple's recognizer needs iOS 26 (ios/web/ios-ears.js asks for it).
        if #available(iOS 26, *) { SublingRuntime.shared.tabHandlers = [("ears", EarsBridge.shared)] }
        SublingRuntime.shared.configureWatch(c)
        webView = WKWebView(frame: .zero, configuration: c)
        webView.silenceInSimulator()
        super.init()
        webView.allowsBackForwardNavigationGestures = true
        webView.allowsLinkPreview = true
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.scrollView.contentInsetAdjustmentBehavior = .automatic
        // A tap while a page was loading crashed the app: the scroll view's delayed-touches recognizer
        // threw (insertObject: nil) inside UIKit. WebKit tells taps from scrolls itself; don't delay.
        webView.scrollView.delaysContentTouches = false
        webView.backgroundColor = .systemBackground
        #if DEBUG
        webView.isInspectable = true
        #endif
        kvo = [
            webView.observe(\.url, options: [.new]) { [weak self] wv, _ in MainActor.assumeIsolated { self?.url = wv.url } },
            webView.observe(\.title, options: [.new]) { [weak self] wv, _ in MainActor.assumeIsolated { self?.title = wv.title ?? "" } },
            webView.observe(\.canGoBack, options: [.new]) { [weak self] wv, _ in MainActor.assumeIsolated { self?.canGoBack = wv.canGoBack } },
            webView.observe(\.canGoForward, options: [.new]) { [weak self] wv, _ in MainActor.assumeIsolated { self?.canGoForward = wv.canGoForward } },
            webView.observe(\.isLoading, options: [.new]) { [weak self] wv, _ in MainActor.assumeIsolated { self?.isLoading = wv.isLoading } },
            webView.observe(\.estimatedProgress, options: [.new]) { [weak self] wv, _ in MainActor.assumeIsolated { self?.progress = wv.estimatedProgress } },
        ]
        SublingRuntime.shared.watch = self
    }

    var hasPage: Bool { url != nil && url?.absoluteString != "about:blank" }

    /// What the address field shows: the site, or the file's name for your own videos.
    var displayAddress: String {
        guard let url else { return "" }
        if url.isFileURL { return title.isEmpty ? String(localized: "Your Video") : title }
        var host = url.host() ?? url.absoluteString
        for p in ["www.", "m."] where host.hasPrefix(p) { host.removeFirst(p.count); break }
        return host
    }

    /// The address to share: the page, or nothing for a file on this iPhone.
    var shareURL: URL? { url.flatMap { $0.isFileURL ? nil : $0 } }

    // MARK: navigation

    func open(_ url: URL) {
        showStart = false
        pendingSubtitle = nil
        webView.load(URLRequest(url: url))
    }

    /// A typed address, or words to search on YouTube.
    func go(_ input: String) {
        let text = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        if let url = Self.webAddress(text) { open(url); return }
        var c = URLComponents(string: "https://m.youtube.com/results")!
        c.queryItems = [URLQueryItem(name: "search_query", value: text)]
        open(c.url!)
    }

    static func webAddress(_ text: String) -> URL? {
        if text.contains(" ") { return nil }
        if let u = URL(string: text), let s = u.scheme?.lowercased(), s == "http" || s == "https", u.host() != nil { return u }
        // example.com, youtu.be/abc, 192.168.1.2:8000
        if text.range(of: #"^[\w-]+(\.[\w-]+)+(:\d+)?(/.*)?$"#, options: .regularExpression) != nil
            || text.range(of: #"^(localhost|\d+\.\d+\.\d+\.\d+)(:\d+)?(/.*)?$"#, options: .regularExpression) != nil {
            let local = text.hasPrefix("localhost") || text.first?.isNumber == true
            return URL(string: (local ? "http://" : "https://") + text)
        }
        return nil
    }

    func goHome() {
        pauseMedia()
        setFullscreen(false)
        showStart = true
    }

    func pauseMedia() {
        webView.pauseAllMediaPlayback()
    }

    // MARK: landscape player

    func setFullscreen(_ on: Bool) {
        guard on != fullscreen else { return }
        fullscreen = on
        fill(on)
        webView.callAsyncJavaScript("globalThis.__slIOS && globalThis.__slIOS.setFullscreen(on); return 1;",
                                    arguments: ["on": on], in: nil, in: SublingRuntime.shared.world, completionHandler: nil)
    }

    /// In landscape the page goes to every edge, or a light band stays under the video.
    private func fill(_ on: Bool) {
        webView.scrollView.contentInsetAdjustmentBehavior = on ? .never : .automatic
    }

    // MARK: your own videos

    /// Plays a video from Files in a small player page, with the same Subling overlay; the subtitle
    /// file (optional: .srt, .vtt, .ass…) is handed to Subling like a file dropped on the video.
    func playFile(video: URL, subtitle: URL?) async {
        preparingFile = true
        fileError = nil
        defer { preparingFile = false }
        do {
            let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("Player", isDirectory: true)
            try? FileManager.default.removeItem(at: dir)
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let ext = video.pathExtension.isEmpty ? "mp4" : video.pathExtension.lowercased()
            let dest = dir.appendingPathComponent("video." + ext)
            try await Task.detached {
                let ok = video.startAccessingSecurityScopedResource()
                defer { if ok { video.stopAccessingSecurityScopedResource() } }
                try FileManager.default.copyItem(at: video, to: dest)
            }.value
            var sub: (String, String)?
            if let subtitle {
                let ok = subtitle.startAccessingSecurityScopedResource()
                defer { if ok { subtitle.stopAccessingSecurityScopedResource() } }
                let data = try Data(contentsOf: subtitle)
                let text = String(data: data, encoding: .utf8) ?? String(data: data, encoding: .utf16) ?? String(data: data, encoding: .windowsCP1252) ?? ""
                sub = (subtitle.lastPathComponent, text)
            }
            let name = video.deletingPathExtension().lastPathComponent
            let html = Self.playerHTML(title: name, file: dest.lastPathComponent)
            let page = dir.appendingPathComponent("index.html")
            try html.write(to: page, atomically: true, encoding: .utf8)
            showStart = false
            pendingSubtitle = sub
            webView.loadFileURL(page, allowingReadAccessTo: dir)
        } catch {
            fileError = error.localizedDescription
        }
    }

    private static func playerHTML(title: String, file: String) -> String {
        let esc = { (s: String) in
            s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
                .replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\"", with: "&quot;")
        }
        return """
        <!doctype html>
        <html lang="en"><head><meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
        <title>\(esc(title))</title>
        <style>
        html,body{margin:0;height:100%;background:#000;color:#f2f2f7;font:15px -apple-system,system-ui,sans-serif}
        body{display:flex;flex-direction:column}
        .stage{flex:none;width:100%;aspect-ratio:16/9;max-height:100vh;background:#000;display:flex}
        video{width:100%;height:100%;object-fit:contain;background:#000}
        .meta{padding:14px 16px;color:#aeaeb2}
        .meta b{display:block;color:#f2f2f7;font-weight:600;font-size:17px;margin-bottom:4px;overflow-wrap:anywhere}
        @media (orientation:landscape){.stage{height:100vh;aspect-ratio:auto}.meta{display:none}}
        </style></head>
        <body>
        <div class="stage"><video src="\(esc(file))" controls playsinline webkit-playsinline preload="auto"></video></div>
        <div class="meta"><b>\(esc(title))</b>On this iPhone</div>
        </body></html>
        """
    }

    /// Once the overlay found the video, hand it the subtitle file.
    private func deliverSubtitle() {
        guard let sub = pendingSubtitle else { return }
        pendingSubtitle = nil
        subtitleTask?.cancel()
        subtitleTask = Task { [weak self] in
            for _ in 0..<40 {
                guard !Task.isCancelled else { return }
                let state = await SublingRuntime.shared.sendToWatch(["type": "state"])
                if let state, state["ok"]?.boolValue == true, state["noPlayer"]?.boolValue != true { break }
                try? await Task.sleep(for: .milliseconds(300))
            }
            guard !Task.isCancelled else { return }
            let r = await SublingRuntime.shared.sendToWatch(["type": "loadText", "name": sub.name, "text": sub.text])
            if r?["ok"]?.boolValue != true {
                self?.fileError = r?["error"]?.stringValue ?? String(localized: "Subling couldn't read this subtitle file.")
            }
        }
    }
}

extension WatchModel: WKNavigationDelegate, WKUIDelegate {
    /// The microphone for Subling's shadowing (it asked a moment ago, through the content world the
    /// page cannot reach) without a second question; every other request asks as usual.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType, decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void) {
        if type == .microphone, Date() < micAllowedUntil {
            micAllowedUntil = .distantPast
            decisionHandler(.grant)
        } else {
            decisionHandler(.prompt)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url, let scheme = url.scheme?.lowercased() else { return .cancel }
        switch scheme {
        case "http", "https":
            // Stay in the app: don't hand YouTube links to the YouTube app (universal links).
            if action.navigationType == .linkActivated, action.targetFrame?.isMainFrame == true {
                return WKNavigationActionPolicy(rawValue: WKNavigationActionPolicy.allow.rawValue + 2) ?? .allow
            }
            return .allow
        case "file", "about", "blob", "data", WebScheme.scheme:
            return .allow
        default:
            return .cancel // app links (vnd.youtube:, intent:, itms-apps:…)
        }
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        frames.removeAll()
        if #available(iOS 26, *) { EarsBridge.shared.stop() }
        if fullscreen {
            // A new page: the landscape layout is set again on it.
            fullscreen = false
            if UIApplication.shared.isLandscape { setFullscreen(true) } else { fill(false) }
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView.url?.isFileURL == true { deliverSubtitle() }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        // target=_blank and window.open: same browser.
        if action.targetFrame == nil, let url = action.request.url { webView.load(URLRequest(url: url)) }
        return nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }
}

extension UIApplication {
    var isLandscape: Bool {
        (connectedScenes.first as? UIWindowScene)?.effectiveGeometry.interfaceOrientation.isLandscape ?? false
    }

    /// Turns the app's picture (the person can turn the phone back).
    func rotate(to mask: UIInterfaceOrientationMask) {
        guard let scene = connectedScenes.first as? UIWindowScene else { return }
        scene.requestGeometryUpdate(.iOS(interfaceOrientations: mask)) { _ in }
        scene.keyWindow?.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations()
    }
}
