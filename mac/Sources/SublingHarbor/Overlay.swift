import AppKit
import WebKit

/// A borderless, see-through panel that never activates Subling for the Mac: Harbor stays the app
/// in front while Subling's line, bar and cards draw over its video.
final class OverlayPanel: NSPanel {
    init() {
        super.init(contentRect: NSRect(x: 0, y: 0, width: 800, height: 450),
                   styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle, .stationary]
        hidesOnDeactivate = false
        ignoresMouseEvents = true
        isMovable = false
        isReleasedWhenClosed = false
        acceptsMouseMovedEvents = true
        becomesKeyOnlyIfNeeded = false
        animationBehavior = .none
    }

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

/// The overlay: Subling's content scripts in a web view laid over the player's window, with
/// mac/web/mpv-glue.js connecting them to mpv. For the extension this web view is "the tab".
@MainActor
final class Overlay: NSObject, SublingTab {
    let webView: WKWebView
    var frames: [WKFrameInfo] = []
    var micAllowedUntil = Date.distantPast

    let panel = OverlayPanel()
    let mpv: Mpv
    let media: MediaCapture
    let music: MusicSource
    /// Songs in Apple Music or Cider: Subling's lyrics in their own window (OverlayMusic.swift).
    var lyricsWindow: NSWindow?
    /// The lyrics window should be up while a song is followed: opened by a new song (when
    /// "Open Lyrics Automatically" is on) or by hand.
    var lyricsShown = false
    /// Closed by hand: no song opens it again until you open it yourself, or after a long break.
    var lyricsClosed = false
    var musicLastPlayed = Date.distantPast
    /// The song there was when Subling started out of sight, and whether it was playing (OverlayMusic.swift).
    var quietSong: (key: String, playing: Bool)?
    /// The music browser, over the lyrics in their window.
    var browser: MusicBrowser?
    var browsing = false
    /// The lyrics window's place before it grew for the browser, and the grown one.
    var smallLyrics: (was: NSRect, grown: NSRect)?
    /// The press a drag of the lyrics window starts from.
    var lyricsMouseDown: NSEvent?
    var lyricsMouseMonitor: Any?
    var musicArt: (key: String, data: String)?
    var appearanceWatch: NSKeyValueObservation?
    /// Seconds the lyrics come sooner (+) or later (−) for this song (Lyrics.shift).
    var lyricsShift: Double = 0
    var lyricsAsked: String?
    private let runtime = SublingRuntime.shared

    /// Turned off from the menu: the overlay stays hidden.
    var enabled = true { didSet { update() } }
    private(set) var pageReady = false
    private(set) var player: PlayerWindow.Info?
    var mediaId: String?
    var lastVideoRect: CGRect?
    var trackKey = ""
    private var textCache: [String: String] = [:]
    private var subTimer: Timer?
    private var tick: Timer?
    private var tickEvery: TimeInterval?
    private var stateEvery: TimeInterval?
    private var lastMouse = CGPoint(x: -1, y: -1)
    private var lastHitAsk = Date.distantPast
    private var hitBusy = false
    private var stateTimer: Timer?
    private var restartPending = false
    /// mpv's own subtitles were on when Subling hid them (put back when Subling lets go).
    private var mpvSubsWereVisible: Bool?
    var onStatus: (() -> Void)?

    init(mpv: Mpv, music: MusicSource) {
        self.mpv = mpv
        self.music = music
        media = MediaCapture(mpv: mpv)
        let c = WKWebViewConfiguration()
        let handler = GlueHandler()
        runtime.tabHandlers = [("mpv", handler)]
        if let mac = Overlay.macScripts() { runtime.tabScripts = (mac.main, mac.content) }
        runtime.configureWatch(c)
        webView = WKWebView(frame: panel.contentLayoutRect, configuration: c)
        super.init()
        handler.overlay = self
        webView.setValue(false, forKey: "drawsBackground")
        webView.underPageBackgroundColor = .clear
        webView.navigationDelegate = self
        webView.uiDelegate = self
        #if DEBUG
        webView.isInspectable = true
        #endif
        webView.autoresizingMask = [.width, .height]
        panel.contentView = webView
        runtime.watch = self
        runtime.captureTab = { [weak self] _ in
            guard let self else { throw MediaCapture.CaptureError.noMedia }
            if self.isMusic, let art = self.musicArt?.data { return "data:image/jpeg;base64," + art }
            let t = self.mpv.double("time-pos") ?? 0
            return "data:image/jpeg;base64," + (try await self.media.frame(at: t, maxW: 1280))
        }
        webView.load(URLRequest(url: WebScheme.url(Overlay.macScripts()?.overlay ?? "mac/overlay.html")))

        mpv.onEvent = { [weak self] e in self?.onMpv(e) }
        music.onChange = { [weak self] changed in
            guard let self else { return }
            if changed || (self.isMusic != (self.mediaId?.hasPrefix("song-") == true)) { self.sync() } else if self.isMusic { self.sendState() }
            self.onStatus?()
        }
        let ws = NSWorkspace.shared.notificationCenter
        ws.addObserver(self, selector: #selector(appsChanged), name: NSWorkspace.didActivateApplicationNotification, object: nil)
        ws.addObserver(self, selector: #selector(appsChanged), name: NSWorkspace.activeSpaceDidChangeNotification, object: nil)
    }

    struct MacScripts: Decodable {
        let main: [String]
        let content: [String]
        let overlay: String
    }

    static func macScripts() -> MacScripts? {
        guard let data = try? Data(contentsOf: WebScheme.root.appendingPathComponent("mac/app.json")) else { return nil }
        return try? JSONDecoder().decode(MacScripts.self, from: data)
    }

    // MARK: talking to the page

    @discardableResult
    func recv(_ message: [String: Any]) async -> Any? {
        guard pageReady else { return nil }
        let js = "return globalThis.__slMpv ? globalThis.__slMpv.recv(m) : null;"
        return try? await webView.callAsyncJavaScript(js, arguments: ["m": message], in: nil, contentWorld: runtime.world)
    }

    func post(_ message: [String: Any]) {
        Task { await recv(message) }
    }

    /// The page asks something of the player (through the `mpv` handler).
    func handle(_ m: [String: Any]) async throws -> Any? {
        switch m["op"] as? String ?? "" {
        case "ready":
            pageReady = true
            mediaId = nil
            trackKey = ""
            lastVideoRect = nil
            sync()
            return true
        case "seek":
            guard let t = (m["time"] as? NSNumber)?.doubleValue else { return nil }
            if isMusic { music.seek(max(0, t - lyricsShift)) } else { mpv.send(["seek", t, "absolute+exact"]) }
            return true
        case "pause":
            if isMusic { music.setPaused((m["on"] as? Bool) ?? true) } else { mpv.set("pause", (m["on"] as? Bool) ?? true) }
            return true
        case "skip" where isMusic:
            music.skip(next: m["to"] as? String == "next")
            return true
        case "home":
            PageWindows.shared.showMain()
            return true
        case "library":
            (NSApp.delegate as? AppDelegate)?.openMusic()
            return true
        case "dragWindow" where isMusic:
            dragLyricsWindow()
            return true
        case "speed":
            if isMusic { return false } // neither music app plays faster or slower for other apps
            if let v = (m["value"] as? NSNumber)?.doubleValue { mpv.set("speed", v) }
            return true
        case "frame" where isMusic:
            if let art = musicArt?.data { return ["data": art] }
            return ["error": "No cover for this song"]
        case "audio" where isMusic:
            return ["error": "Songs from Apple Music are protected, so cards get the cover and the line without the sound."]
        case "frame":
            let t = (m["time"] as? NSNumber)?.doubleValue ?? (mpv.double("time-pos") ?? 0)
            let w = (m["maxW"] as? NSNumber)?.intValue ?? 640
            do {
                return ["data": try await media.frame(at: t, maxW: w)]
            } catch {
                return ["error": error.localizedDescription]
            }
        case "audio":
            let s = (m["start"] as? NSNumber)?.doubleValue ?? 0
            let e = (m["end"] as? NSNumber)?.doubleValue ?? s + 3
            do {
                let a = try await media.audio(from: s, to: e)
                return ["data": a.data, "ext": a.ext]
            } catch {
                return ["error": error.localizedDescription]
            }
        default:
            return nil
        }
    }

    // MARK: mpv → page

    private func onMpv(_ e: Mpv.Event) {
        switch e {
        case .connected:
            mediaId = nil
            trackKey = ""
            lastVideoRect = nil
            mpvSubsWereVisible = nil
            sync()
        case .disconnected:
            mediaId = nil
            post(["t": "idle"])
            update()
        case .property(let name, _):
            switch name {
            case "time-pos":
                // Paused, the clock only moves when Harbor seeks: tell the page (playing, the state timer does).
                if mpv.bool("pause") != false, !isMusic { sendState() }
                return
            case "path", "media-title", "duration", "idle-active", "width", "height":
                sync()
            case "track-list", "sid":
                sendTracks()
            case "pause", "speed":
                // The video started again over a song (or stopped for one): switch what the page follows.
                if (mediaId?.hasPrefix("song-") == true) != isMusic { sync() } else { sendState() }
                retime()
            case "sub-text", "sub-start", "sub-end":
                subTimer?.invalidate()
                subTimer = Timer.scheduledTimer(withTimeInterval: 0.04, repeats: false) { [weak self] _ in
                    MainActor.assumeIsolated { self?.sendSub() }
                }
                return
            case "osd-dimensions":
                layout()
                return
            case "eof-reached":
                sendState()
            default:
                break
            }
        case .event(let name, _):
            if name == "playback-restart" {
                restartPending = true
                sendState()
            } else if name == "file-loaded" || name == "end-file" {
                sync()
            }
        }
        onStatus?()
    }

    /// What plays: a video in mpv first, else a song in Apple Music or Cider.
    var currentMediaId: String? { isMusic ? songId : (videoId ?? songId) }

    /// The video's identity: the file or address (without its query, which may carry a token).
    var videoId: String? {
        guard mpv.isConnected, mpv.bool("idle-active") != true, let path = mpv.string("path"), !path.isEmpty else { return nil }
        let base = path.split(separator: "?", maxSplits: 1).first.map(String.init) ?? path
        let title = mpv.string("media-title") ?? ""
        return Self.shortHash(base + "|" + title)
    }

    nonisolated static func shortHash(_ s: String) -> String {
        var h: UInt64 = 1469598103934665603
        for b in s.utf8 {
            h ^= UInt64(b)
            h = h &* 1099511628211
        }
        return String(h, radix: 36)
    }

    var mediaTitle: String? {
        if !isMusic, videoId != nil { return mpv.string("media-title") }
        return music.song.map { $0.artist.isEmpty ? $0.title : "\($0.title) — \($0.artist)" }
    }

    /// Media changed (or the page just loaded): tell the page what plays, then its tracks.
    func sync() {
        guard pageReady else { return update() }
        if isMusic { return syncSong() }
        guard let id = currentMediaId else {
            if mediaId != nil {
                mediaId = nil
                post(["t": "idle"])
            }
            update()
            return
        }
        var msg: [String: Any] = [
            "t": "media", "id": id,
            "title": mpv.string("media-title") ?? "",
            "paused": mpv.bool("pause") ?? true,
        ]
        if let d = mpv.double("duration") { msg["duration"] = d }
        if let t = mpv.double("time-pos") { msg["time"] = t }
        if let w = mpv.double("width"), let h = mpv.double("height") {
            msg["w"] = w
            msg["h"] = h
        }
        let changed = id != mediaId
        mediaId = id
        if changed {
            trackKey = ""
            textCache.removeAll()
            post(["t": "art", "music": false])
        }
        post(msg)
        if changed {
            hideMpvSubs()
            sendTracks()
            lastVideoRect = nil
        }
        update()
    }

    func sendState() {
        guard pageReady, let id = mediaId, id == currentMediaId else { return }
        if isMusic { return sendSongState() }
        var msg: [String: Any] = ["t": "state"]
        if let t = mpv.double("time-pos") { msg["time"] = t }
        if let p = mpv.bool("pause") { msg["paused"] = p }
        if let s = mpv.double("speed") { msg["speed"] = s }
        if let d = mpv.double("duration") { msg["duration"] = d }
        if mpv.bool("eof-reached") == true { msg["eof"] = true }
        if restartPending {
            msg["restart"] = true
            restartPending = false
        }
        post(msg)
    }

    /// The subtitle tracks: the text of every file mpv has loaded, and which track plays live.
    private func sendTracks() {
        guard pageReady, let id = mediaId, !isMusic else { return }
        let tracks = MpvSubTrack.parse(mpv.props["track-list"])
        let sel = tracks.first { $0.selected }
        let key = tracks.map { "\($0.id):\($0.externalFilename ?? "")" }.joined(separator: ",") + "|" + String(sel?.id ?? 0)
        if key == trackKey { return }
        trackKey = key
        Task {
            var list: [[String: Any]] = []
            for t in tracks where t.isText {
                var item: [String: Any] = ["key": String(t.id), "lang": t.lang, "title": t.title]
                if t.external, let f = t.externalFilename, let text = await self.text(of: f) { item["text"] = text }
                list.append(item)
            }
            guard self.mediaId == id else { return }
            var msg: [String: Any] = ["t": "tracks", "media": id, "list": list]
            // A selected track with no file (inside the video): its lines come as they play.
            if let sel, sel.isText, !(sel.external && sel.externalFilename.map { self.textCache[$0] != nil } == true) {
                msg["liveKey"] = String(sel.id)
            }
            await self.recv(msg)
            self.sendSub()
        }
    }

    private func text(of file: String) async -> String? {
        if let t = textCache[file] { return t }
        var data: Data?
        if file.hasPrefix("http://") || file.hasPrefix("https://"), let url = URL(string: file) {
            data = try? await URLSession.shared.data(from: url).0
        } else {
            let path = file.hasPrefix("file://") ? (URL(string: file)?.path ?? file) : file
            data = FileManager.default.contents(atPath: path)
        }
        guard let data, data.count < 20_000_000, let text = SubtitleText.decode(data) else { return nil }
        textCache[file] = text
        return text
    }

    private func sendSub() {
        guard pageReady, !isMusic, let id = mediaId, let text = mpv.string("sub-text"), !text.isEmpty,
              let start = mpv.double("sub-start") else { return }
        var msg: [String: Any] = ["t": "sub", "media": id, "text": text, "start": start]
        if let end = mpv.double("sub-end") { msg["end"] = end }
        post(msg)
    }

    /// Subling draws the subtitles: mpv's own are hidden while it does (and put back after).
    private func hideMpvSubs() {
        guard mpvSubsWereVisible == nil else {
            mpv.set("sub-visibility", false)
            return
        }
        Task {
            let v = await mpv.get("sub-visibility") as? Bool
            mpvSubsWereVisible = v ?? true
            mpv.set("sub-visibility", false)
        }
    }

    func restoreMpvSubs() {
        if let v = mpvSubsWereVisible, mpv.isConnected { mpv.set("sub-visibility", v) }
        mpvSubsWereVisible = nil
    }

    // MARK: the panel

    @objc private func appsChanged() {
        update()
    }

    /// Should the overlay show: something plays, the player's window is on screen, and the player
    /// (or Subling itself) is the app in front.
    func update() {
        if isMusic || lyricsWindow != nil { updateLyricsWindow() }
        if isMusic { return retime() }
        // The window of the app at the other end of mpv's socket (Harbor, or IINA / mpv).
        let pid = mpv.peerPid ?? PlayerWindow.runningPlayer()?.processIdentifier
        player = pid.flatMap { PlayerWindow.find(pid: $0) }
        let front = NSWorkspace.shared.frontmostApplication?.processIdentifier
        let inFront = (front != nil && front == pid) || front == ProcessInfo.processInfo.processIdentifier || panel.isKeyWindow
        let show = enabled && pageReady && mediaId != nil && player != nil && inFront
        if show, let player {
            if panel.frame != player.frame { panel.setFrame(player.frame, display: true) }
            layout()
            if !panel.isVisible { panel.orderFrontRegardless() }
        } else if panel.isVisible {
            panel.orderOut(nil)
            panel.ignoresMouseEvents = true
        }
        retime()
        onStatus?()
    }

    /// The timers run only while they have something to do, so a Subling that waits (at login, all
    /// day) costs no battery:
    /// - the tick: 30 a second while the overlay is on screen (the pointer: clicks go through to the
    ///   player except over Subling's parts), 8 a second while a video is loaded and its player is in
    ///   front (its window may move, or come up), else none (app and Space changes call `update`);
    /// - the clock for the page: 4 a second while a video plays and Subling shows, once a second while
    ///   it plays out of sight, none while paused (a seek then comes as an event).
    func retime() {
        let video = !isMusic && mediaId != nil && pageReady
        let pid = mpv.peerPid ?? player?.pid
        let playerInFront = pid != nil && NSWorkspace.shared.frontmostApplication?.processIdentifier == pid
        let wantTick: TimeInterval? = panel.isVisible ? 1 / 30 : (video && playerInFront && enabled) ? 0.12 : nil
        if wantTick != tickEvery {
            tickEvery = wantTick
            tick?.invalidate()
            tick = wantTick.map { every in
                let t = Timer(timeInterval: every, repeats: true) { [weak self] _ in
                    MainActor.assumeIsolated { self?.onTick() }
                }
                t.tolerance = every * 0.2
                RunLoop.main.add(t, forMode: .common)
                return t
            }
        }
        let playing = video && mpv.bool("pause") == false
        let wantState: TimeInterval? = playing ? (panel.isVisible ? 0.25 : 1) : nil
        if wantState != stateEvery {
            stateEvery = wantState
            stateTimer?.invalidate()
            stateTimer = wantState.map { every in
                let t = Timer(timeInterval: every, repeats: true) { [weak self] _ in
                    MainActor.assumeIsolated { self?.sendState() }
                }
                t.tolerance = every * 0.2
                RunLoop.main.add(t, forMode: .common)
                return t
            }
        }
    }

    var isShowing: Bool { panel.isVisible || lyricsWindow?.isVisible == true }

    func layout() {
        guard pageReady, mediaId != nil else { return }
        if isMusic { return layoutLyrics() }
        let size = panel.frame.size
        let rect = VideoRect.inWindow(osd: mpv.props["osd-dimensions"], size: size) ?? CGRect(origin: .zero, size: size)
        if rect != lastVideoRect {
            lastVideoRect = rect
            post(["t": "rect", "x": rect.minX, "y": rect.minY, "w": rect.width, "h": rect.height])
        }
    }

    private var lastWindowCheck = Date.distantPast

    private func onTick() {
        // Follow the window as it moves or resizes (8 times a second; the lyrics window says so itself).
        if Date().timeIntervalSince(lastWindowCheck) > 0.11 {
            lastWindowCheck = Date()
            if mediaId != nil || panel.isVisible { update() }
        }
        guard panel.isVisible else { return }
        // Clicks go through to the player except over Subling's own parts.
        let p = NSEvent.mouseLocation
        let f = panel.frame
        guard f.contains(p) else {
            if !panel.ignoresMouseEvents { panel.ignoresMouseEvents = true }
            return
        }
        let local = CGPoint(x: p.x - f.minX, y: f.maxY - p.y)
        let moved = local != lastMouse
        if !moved && Date().timeIntervalSince(lastHitAsk) < 0.25 { return }
        if hitBusy { return }
        lastMouse = local
        lastHitAsk = Date()
        hitBusy = true
        let inside = lastVideoRect?.contains(local) ?? true
        Task {
            let r = await recv(["t": "mouse", "x": local.x, "y": local.y, "inside": inside])
            hitBusy = false
            let over = (r as? Bool) ?? false
            if panel.ignoresMouseEvents == over { panel.ignoresMouseEvents = !over }
        }
    }

    /// Gives the overlay the keyboard (Subling's keys) without bringing Subling's app forward.
    func takeKeyboard() {
        if isMusic, let w = lyricsWindow, w.isVisible {
            if browsing { showLyricsWindow() }
            NSApp.activate(ignoringOtherApps: true)
            w.makeKeyAndOrderFront(nil)
            w.makeFirstResponder(webView)
            return
        }
        guard panel.isVisible else { return }
        panel.makeKey()
        panel.makeFirstResponder(webView)
    }

    func status() async -> [String: Any]? {
        await recv(["t": "status"]) as? [String: Any]
    }
}

extension Overlay: WKNavigationDelegate, WKUIDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        if url.scheme == WebScheme.scheme || url.scheme == "about" || url.scheme == "blob" || url.scheme == "data" {
            if action.targetFrame?.isMainFrame == true, url.path != WebScheme.url(Overlay.macScripts()?.overlay ?? "").path, url.scheme == WebScheme.scheme {
                // A link to one of Subling's pages from the overlay (Words, Cards…): its own window.
                PageWindows.shared.open(url)
                return .cancel
            }
            return .allow
        }
        if url.scheme == "http" || url.scheme == "https" { NSWorkspace.shared.open(url) }
        return .cancel
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url {
            if url.scheme == WebScheme.scheme { PageWindows.shared.open(url) } else { NSWorkspace.shared.open(url) }
        }
        return nil
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        pageReady = false
        frames.removeAll()
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        pageReady = false
        webView.load(URLRequest(url: WebScheme.url(Overlay.macScripts()?.overlay ?? "mac/overlay.html")))
    }

    /// Shadowing asks for the microphone: Subling's own request, granted without a second prompt.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType, decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void) {
        decisionHandler(Date() < micAllowedUntil ? .grant : .prompt)
    }
}

/// The `mpv` message handler: the page's requests to the player (mac/web/mpv-glue.js `post`).
final class GlueHandler: NSObject, WKScriptMessageHandlerWithReply {
    weak var overlay: Overlay?

    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        guard let body = message.body as? [String: Any] else {
            replyHandler(nil, "Bad message")
            return
        }
        MainActor.assumeIsolated {
            guard let overlay else {
                replyHandler(nil, "No overlay")
                return
            }
            _ = Task { @MainActor in
                do {
                    replyHandler(try await overlay.handle(body), nil)
                } catch {
                    replyHandler(nil, error.localizedDescription)
                }
            }
        }
    }
}
