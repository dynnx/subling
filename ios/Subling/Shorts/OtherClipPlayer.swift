import AVFoundation
import Observation
import OSLog
import UIKit
import WebKit

/// The player of the Shorts feed's Twitch and TikTok clips (YouTube's stay in ShortsPlayer).
/// - Twitch clips are plain MP4 files: AVPlayer plays them, fitted on black (they're 16:9).
/// - TikTok videos: AVPlayer too, from the video's own address with TikTok's cookies (TikTokSource
///   found it in TikTok's page); without one (a saved clip) or when that fails, TikTok's own embed
///   player (www.tiktok.com/player/v1) in a web view, its <video> driven from a script in its frame
///   (its postMessage API didn't answer in testing).
/// Subtitles: TikTok's own caption file in the language when there is one, otherwise the clip's
/// speech recognized on the iPhone (Transcriber).
@MainActor
@Observable
final class OtherClipPlayer: NSObject, OtherClipPlaying {
    private(set) var playing = false
    private(set) var time = 0.0
    private(set) var duration = 0.0
    private(set) var clipId: String?
    var rate = 1.0 { didSet { if rate != oldValue { applyRate() } } }
    /// Starts the clip again at its end (after `.ended`), like a short does.
    @ObservationIgnored var loops = false

    @ObservationIgnored var onEvent: ((OtherClipEvent) -> Void)?
    @ObservationIgnored let view: UIView

    static let log = Logger(subsystem: "io.github.dynnx.subling", category: "otherclip")

    private enum Mode { case none, av, embed }
    @ObservationIgnored private var mode = Mode.none

    // AVPlayer
    @ObservationIgnored private let videoView = PlayerView()
    @ObservationIgnored private let avPlayer = AVPlayer()
    @ObservationIgnored private var timeObserver: Any?
    @ObservationIgnored private var statusObserver: NSKeyValueObservation?
    @ObservationIgnored private var itemObservers: [NSKeyValueObservation] = []
    @ObservationIgnored private var endObserver: NSObjectProtocol?
    // TikTok's embed player
    @ObservationIgnored private var web: WKWebView?
    @ObservationIgnored private var embedFrame: WKFrameInfo?
    @ObservationIgnored private var embedPending: [(String, Double)] = []
    @ObservationIgnored private var embedSource: URL?
    // The clip being played.
    @ObservationIgnored private var wantsPlay = false
    @ObservationIgnored private var language = ""
    @ObservationIgnored private var tiktokItem: TikTokItem?
    @ObservationIgnored private var tiktokRefreshed = false
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var loadTask: Task<Void, Never>?
    @ObservationIgnored private var subtitleTask: Task<Void, Never>?

    override init() {
        view = UIView()
        super.init()
        view.backgroundColor = .black
        view.clipsToBounds = true
        view.accessibilityLabel = String(localized: "Video")
        videoView.frame = view.bounds
        videoView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        videoView.playerLayer.player = avPlayer
        videoView.playerLayer.videoGravity = .resizeAspect
        videoView.isHidden = true
        view.addSubview(videoView)
        avPlayer.automaticallyWaitsToMinimizeStalling = true
        avPlayer.actionAtItemEnd = .pause
        avPlayer.isMuted = Silence.on
        timeObserver = avPlayer.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 10), queue: .main) { [weak self] t in
            MainActor.assumeIsolated { self?.avTick(t) }
        }
        statusObserver = avPlayer.observe(\.timeControlStatus, options: [.new]) { [weak self] p, _ in
            let s = p.timeControlStatus
            Task { @MainActor in
                guard let self, self.mode == .av else { return }
                // Waiting (buffering) still counts as playing to the person.
                self.playing = s != .paused
            }
        }
    }

    // MARK: OtherClipPlaying

    func load(_ id: String, tiktok: TikTokItem?, start: Double, language: String) {
        stopCurrent()
        generation += 1
        let gen = generation
        clipId = id
        time = start
        duration = 0
        playing = false
        wantsPlay = false
        self.language = language
        tiktokItem = tiktok
        tiktokRefreshed = false
        switch ClipSource.of(id: id) {
        case .twitch:
            show(.av)
            let slug = String(id.dropFirst(3))
            loadTask = Task { [weak self] in
                do {
                    let clip = try await Self.twitchClip(slug)
                    guard let self, self.generation == gen else { return }
                    if clip.duration > 0 { self.duration = clip.duration }
                    self.playAV(AVURLAsset(url: clip.url), start: start)
                    self.makeSubtitles(gen: gen, id: id) { await Transcriber.shared.transcribe(url: clip.url, lang: language) }
                } catch {
                    guard let self, self.generation == gen else { return }
                    self.onEvent?(.failed(id: id, message: error.localizedDescription))
                }
            }
        case .tiktok:
            show(.av)
            loadTask = Task { [weak self] in
                // TikTok's own address for the video, found again when there's none (a saved clip).
                var item = tiktok
                if item?.playURL == nil {
                    item = (try? await TikTokSource.shared.item(id: id, author: tiktok?.author)) ?? item
                }
                guard let self, self.generation == gen else { return }
                self.tiktokItem = item
                if let url = item?.playURL {
                    let headers = await Self.tiktokHeaders(for: url)
                    guard self.generation == gen else { return }
                    self.playAV(AVURLAsset(url: url, options: ["AVURLAssetHTTPHeaderFieldsKey": headers]), start: start)
                } else {
                    self.loadEmbed(start: start)
                }
                self.makeSubtitles(gen: gen, id: id) { [weak self] in await self?.tiktokSubtitles(language: language) }
            }
        case .youtube:
            onEvent?(.failed(id: id, message: "YouTube clips play in ShortsPlayer"))
        }
    }

    func play() {
        wantsPlay = true
        switch mode {
        case .av:
            if let item = avPlayer.currentItem, item.duration.isNumeric, item.currentTime().seconds >= item.duration.seconds - 0.05 { avPlayer.seek(to: .zero) }
            if avPlayer.currentItem != nil { avPlayer.playImmediately(atRate: Float(rate)) }
        case .embed: embed("play")
        case .none: break
        }
    }

    func pause() {
        wantsPlay = false
        switch mode {
        case .av: avPlayer.pause()
        case .embed: embed("pause")
        case .none: break
        }
        playing = false
    }

    func stop() {
        stopCurrent()
        generation += 1
        clipId = nil
        tiktokItem = nil
        playing = false
        time = 0
        duration = 0
    }

    func seek(_ t: Double) {
        time = t
        switch mode {
        case .av: avPlayer.seek(to: CMTime(seconds: t, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero)
        case .embed: embed("seek", t)
        case .none: break
        }
    }

    private func applyRate() {
        switch mode {
        case .av:
            avPlayer.defaultRate = Float(rate)
            if avPlayer.rate != 0 { avPlayer.rate = Float(rate) }
        case .embed: embed("rate", rate)
        case .none: break
        }
    }

    private func show(_ m: Mode) {
        mode = m
        videoView.isHidden = m != .av
        web?.isHidden = m != .embed
    }

    private func stopCurrent() {
        loadTask?.cancel()
        subtitleTask?.cancel()
        avPlayer.pause()
        avPlayer.replaceCurrentItem(with: nil)
        itemObservers = []
        if let o = endObserver { NotificationCenter.default.removeObserver(o) }
        endObserver = nil
        if mode == .embed {
            embedFrame = nil
            embedPending = []
            embedSource = nil
            web?.loadHTMLString("<html><body style='background:#000'></body></html>", baseURL: nil)
        }
        show(.none)
    }

    /// TikTok's captions in the language, else the speech recognized from its video file.
    private func tiktokSubtitles(language: String) async -> String? {
        if let item = tiktokItem, let vtt = await TikTokSource.shared.captions(for: item, lang: language) { return vtt }
        if let url = tiktokItem?.playURL {
            return await Transcriber.shared.transcribe(url: url, lang: language, headers: await Self.tiktokHeaders(for: url))
        }
        // The embed's own video file, once the person started it.
        for _ in 0..<120 {
            if let src = embedSource {
                return await Transcriber.shared.transcribe(url: src, lang: language, headers: ["Referer": "https://www.tiktok.com/"])
            }
            try? await Task.sleep(nanoseconds: 500_000_000)
            if Task.isCancelled || mode != .embed { return nil }
        }
        return nil
    }

    private func makeSubtitles(gen: Int, id: String, _ work: @escaping @MainActor () async -> String?) {
        subtitleTask = Task { [weak self] in
            let text = await work()
            guard let self, self.generation == gen, !Task.isCancelled else { return }
            if let text, !text.isEmpty { self.onEvent?(.subtitles(id: id, text: text)) } else { self.onEvent?(.noSubtitles(id: id)) }
        }
    }

    private func ended() {
        onEvent?(.ended)
        guard loops else { return }
        seek(0)
        if wantsPlay { play() }
    }

    // MARK: Twitch

    struct TwitchClip { let url: URL; let duration: Double }

    /// The clip's MP4 address: from the engine (feed.twitch.clip) or, without it, from Twitch's GQL.
    static func twitchClip(_ slug: String) async throws -> TwitchClip {
        if let r = try? await SublingRuntime.shared.send(["type": "feed.twitch.clip", "slug": slug]),
           let s = r["url"]?.stringValue, let url = URL(string: s) {
            log.info("twitch clip \(slug, privacy: .public) from the engine")
            return TwitchClip(url: url, duration: r["duration"]?.doubleValue ?? 0)
        }
        log.info("twitch clip \(slug, privacy: .public) from Twitch's GQL (no answer from the engine)")
        return try await twitchClipFromGQL(slug)
    }

    enum TwitchFailure: LocalizedError {
        case gone, answer
        var errorDescription: String? {
            switch self {
            case .gone: String(localized: "This Twitch clip is gone.")
            case .answer: String(localized: "Twitch didn't give this clip's video.")
            }
        }
    }

    static func twitchClipFromGQL(_ slug: String) async throws -> TwitchClip {
        let safe = slug.filter { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }
        let query = """
        { clip(slug:"\(safe)"){ durationSeconds videoQualities{ quality sourceURL } \
        playbackAccessToken(params:{platform:"web",playerBackend:"mediaplayer",playerType:"site"}){ signature value } } }
        """
        var req = URLRequest(url: URL(string: "https://gql.twitch.tv/gql")!, timeoutInterval: 15)
        req.httpMethod = "POST"
        req.setValue("kimne78kx3ncx6brgo4mv6wki5h1ko", forHTTPHeaderField: "Client-Id")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: ["query": query])
        let (data, _) = try await URLSession.shared.data(for: req)
        guard let root = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let d = root["data"] as? [String: Any] else { throw TwitchFailure.answer }
        guard let clip = d["clip"] as? [String: Any] else { throw TwitchFailure.gone }
        let qualities = (clip["videoQualities"] as? [[String: Any]] ?? []).compactMap { q -> (Int, String)? in
            guard let s = q["sourceURL"] as? String else { return nil }
            return (Int(q["quality"] as? String ?? "") ?? 0, s)
        }
        // 720p is plenty on a phone; the best below it otherwise, else whatever there is.
        let pick = qualities.filter { $0.0 <= 720 }.max { $0.0 < $1.0 } ?? qualities.min { $0.0 < $1.0 }
        guard let source = pick?.1, var c = URLComponents(string: source) else { throw TwitchFailure.answer }
        if let tok = clip["playbackAccessToken"] as? [String: Any], let sig = tok["signature"] as? String, let value = tok["value"] as? String {
            let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-._~"))
            let token = value.addingPercentEncoding(withAllowedCharacters: allowed) ?? ""
            c.percentEncodedQuery = [c.percentEncodedQuery, "sig=\(sig)", "token=\(token)"].compactMap { $0 }.joined(separator: "&")
        }
        guard let url = c.url else { throw TwitchFailure.answer }
        return TwitchClip(url: url, duration: (clip["durationSeconds"] as? NSNumber)?.doubleValue ?? 0)
    }

    // MARK: AVPlayer (Twitch, TikTok's own address)

    static func tiktokHeaders(for url: URL) async -> [String: String] {
        var h = ["Referer": "https://www.tiktok.com/", "User-Agent": TikTokSource.userAgent]
        if let c = await TikTokSource.shared.cookieHeader(for: url) { h["Cookie"] = c }
        return h
    }

    private func playAV(_ asset: AVURLAsset, start: Double) {
        let item = AVPlayerItem(asset: asset)
        item.preferredForwardBufferDuration = 4
        let id = clipId
        let gen = generation
        itemObservers.append(item.observe(\.status, options: [.new]) { [weak self] item, _ in
            let status = item.status
            let message = item.error?.localizedDescription
            Task { @MainActor in
                guard let self, self.generation == gen else { return }
                if status == .failed { self.avFailed(id: id ?? "", message: message ?? "The video didn't play.") }
                if status == .readyToPlay, let d = try? await item.asset.load(.duration), d.seconds.isFinite, d.seconds > 0 { self.duration = d.seconds }
            }
        })
        itemObservers.append(item.observe(\.presentationSize, options: [.new]) { [weak self] item, _ in
            let size = item.presentationSize
            Task { @MainActor in
                // A vertical video fills the screen; the usual 16:9 Twitch clip fits, on black.
                self?.videoView.playerLayer.videoGravity = size.height > size.width ? .resizeAspectFill : .resizeAspect
            }
        })
        endObserver = NotificationCenter.default.addObserver(forName: AVPlayerItem.didPlayToEndTimeNotification, object: item, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.ended() }
        }
        avPlayer.replaceCurrentItem(with: item)
        avPlayer.defaultRate = Float(rate)
        if start > 0 { avPlayer.seek(to: CMTime(seconds: start, preferredTimescale: 600)) }
        if wantsPlay { avPlayer.playImmediately(atRate: Float(rate)) }
    }

    /// TikTok's own address can be refused (expired, cookies gone): its embed player then.
    private func avFailed(id: String, message: String) {
        Self.log.error("\(id, privacy: .public) didn't play: \(message, privacy: .public)")
        if ClipSource.of(id: id) == .tiktok, mode == .av {
            let t = time
            avPlayer.replaceCurrentItem(with: nil)
            itemObservers = []
            let gen = generation
            let refreshed = tiktokRefreshed
            tiktokRefreshed = true
            loadTask = Task { [weak self] in
                let fresh = refreshed ? nil : try? await TikTokSource.shared.item(id: id, author: self?.tiktokItem?.author)
                guard let self, self.generation == gen else { return }
                if let fresh, let url = fresh.playURL, url != self.tiktokItem?.playURL {
                    self.tiktokItem = fresh
                    let headers = await Self.tiktokHeaders(for: url)
                    guard self.generation == gen else { return }
                    self.playAV(AVURLAsset(url: url, options: ["AVURLAssetHTTPHeaderFieldsKey": headers]), start: t)
                } else {
                    self.loadEmbed(start: t)
                    if self.wantsPlay { self.embed("play") }
                }
            }
            return
        }
        onEvent?(.failed(id: id, message: message))
    }

    private func avTick(_ t: CMTime) {
        guard mode == .av, avPlayer.currentItem != nil, t.seconds.isFinite else { return }
        time = t.seconds
        onEvent?(.time(time))
    }

    // MARK: TikTok's embed player

    private static let world = WKContentWorld.world(name: "subling-tiktok")

    private func makeWeb() -> WKWebView {
        if let web { return web }
        let c = WKWebViewConfiguration()
        c.allowsInlineMediaPlayback = true
        c.mediaTypesRequiringUserActionForPlayback = []
        c.allowsPictureInPictureMediaPlayback = false
        c.dataDetectorTypes = []
        let ucc = c.userContentController
        ucc.addUserScript(WKUserScript(source: Self.frameScript, injectionTime: .atDocumentStart, forMainFrameOnly: false, in: Self.world))
        ucc.add(OtherClipHandler(self), contentWorld: Self.world, name: "slTikTokFrame")
        let wv = WKWebView(frame: view.bounds, configuration: c)
        wv.silenceInSimulator()
        wv.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        wv.isOpaque = false
        wv.backgroundColor = .black
        wv.scrollView.backgroundColor = .black
        wv.scrollView.isScrollEnabled = false
        wv.scrollView.contentInsetAdjustmentBehavior = .never
        // The last resort only (no address for the video): TikTok's own play button must be tapped
        // once, by the person, so taps reach its page.
        wv.isUserInteractionEnabled = true
        wv.navigationDelegate = self
        #if DEBUG
        wv.isInspectable = true
        #endif
        view.addSubview(wv)
        web = wv
        return wv
    }

    private func loadEmbed(start: Double) {
        guard let id = clipId?.dropFirst(3).filter(\.isNumber), !id.isEmpty else { return }
        let wv = makeWeb()
        show(.embed)
        embedFrame = nil
        embedSource = nil
        embedPending = start > 0 ? [("seek", start)] : []
        if rate != 1 { embedPending.append(("rate", rate)) }
        let params = "autoplay=0&controls=0&loop=0&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0"
        let html = """
        <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
        <style>html,body{margin:0;height:100%;background:#000;overflow:hidden}iframe{position:absolute;inset:0;width:100%;height:100%;border:0}</style>
        </head><body><iframe allow="autoplay; encrypted-media" src="https://www.tiktok.com/player/v1/\(id)?\(params)"></iframe></body></html>
        """
        let app = (Bundle.main.bundleIdentifier ?? "io.github.dynnx.subling").lowercased()
        wv.loadHTMLString(html, baseURL: URL(string: "https://\(app)/"))
    }

    /// A command to the <video> in TikTok's frame (play, pause, seek, rate); kept until the frame has one.
    private func embed(_ command: String, _ value: Double = 0) {
        guard let web, let embedFrame else {
            embedPending.removeAll { $0.0 == command || (["play", "pause"].contains(command) && ["play", "pause"].contains($0.0)) }
            embedPending.append((command, value))
            return
        }
        let gen = generation
        web.callAsyncJavaScript("return globalThis.__sl ? await globalThis.__sl.cmd(c, v) : 'none';", arguments: ["c": command, "v": value],
                                in: embedFrame, in: Self.world) { [weak self] r in
            MainActor.assumeIsolated {
                guard let self, self.generation == gen else { return }
                if case .success(let s as String) = r, s == "muted" { Self.log.info("TikTok's video plays muted (autoplay rules)") }
                if case .failure(let e) = r { Self.log.error("embed \(command, privacy: .public): \(e.localizedDescription, privacy: .public)") }
            }
        }
    }

    fileprivate func received(_ message: WKScriptMessage) {
        guard mode == .embed, let m = message.body as? [String: Any], let type = m["type"] as? String else { return }
        let host = message.frameInfo.securityOrigin.host
        guard host == "tiktok.com" || host.hasSuffix(".tiktok.com") else { return }
        let t = (m["t"] as? NSNumber)?.doubleValue
        let d = (m["d"] as? NSNumber)?.doubleValue ?? 0
        if d > 0, d.isFinite { duration = d }
        switch type {
        case "frame":
            // TikTok's player frame: commands go there now.
            embedFrame = message.frameInfo
            let pending = embedPending
            embedPending = []
            for (c, v) in pending { embed(c, v) }
            if wantsPlay, !pending.contains(where: { $0.0 == "play" }) { embed("play") }
        case "video", "loadedmetadata":
            if let s = m["src"] as? String, s.hasPrefix("https://"), let u = URL(string: s) { embedSource = u }
        case "time":
            if let t { time = t; onEvent?(.time(t)) }
        case "playing": playing = true
        case "pause": playing = false
        case "ended":
            playing = false
            ended()
        case "error":
            onEvent?(.failed(id: clipId ?? "", message: String(localized: "TikTok couldn't play this video.")))
        default: break
        }
    }

    /// In TikTok's frames: finds the <video>, says when it's there (with its file), passes on its
    /// clock and state, and takes commands.
    private static let frameScript = """
    (() => {
      if (!/(^|\\.)tiktok\\.com$/.test(location.hostname) || !location.pathname.startsWith('/player/')) return;
      const post = (m) => { try { webkit.messageHandlers.slTikTokFrame.postMessage(m); } catch (e) {} };
      let v = null;
      let rate = 1;
      let seekTo = null;
      let wantPlay = false;
      const info = (type) => post({ type, t: v ? v.currentTime : 0, d: v && isFinite(v.duration) ? v.duration : 0, src: v ? v.currentSrc || v.src || '' : '' });
      const hook = (x) => {
        if (v === x) return;
        v = x;
        x.playbackRate = rate;
        x.loop = false;
        for (const n of ['playing', 'pause', 'ended', 'loadedmetadata']) x.addEventListener(n, () => info(n));
        x.addEventListener('error', () => info('error'));
        x.addEventListener('play', () => { if (x.playbackRate !== rate) x.playbackRate = rate; });
        if (seekTo != null) { x.currentTime = seekTo; seekTo = null; }
        if (wantPlay) x.play().catch(() => {});
        info('video');
      };
      const find = () => { const x = document.querySelector('video'); if (x) hook(x); return v; };
      setInterval(() => { find(); if (v && !v.paused) info('time'); }, 100);
      globalThis.__sl = {
        async cmd(c, value) {
          find();
          switch (c) {
            case 'play':
              // The player makes its <video> on the first tap on its own play button (a tap from a
              // script doesn't count): it plays from then on.
              if (!v) { wantPlay = true; return 'waiting'; }
              v.muted = false;
              try { await v.play(); return 'ok'; } catch (e) { v.muted = true; await v.play().catch(() => {}); return 'muted'; }
            case 'pause': wantPlay = false; if (v) v.pause(); return 'ok';
            case 'seek': if (v) v.currentTime = value; else seekTo = value; return 'ok';
            case 'rate': rate = value; if (v) v.playbackRate = value; return 'ok';
          }
          return 'unknown';
        },
      };
      post({ type: 'frame' });
    })();
    """
}

extension OtherClipPlayer: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        // TikTok's player frame may try to open TikTok (logo, "watch on TikTok"): not in here.
        if action.navigationType == .linkActivated { return .cancel }
        if let url = action.request.url, url.scheme != "https", url.scheme != "about" { return .cancel }
        return .allow
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard mode == .embed else { return }
        loadEmbed(start: time)
    }
}

/// A view whose layer is an AVPlayerLayer, so the picture follows the view's size.
final class PlayerView: UIView {
    override static var layerClass: AnyClass { AVPlayerLayer.self }
    var playerLayer: AVPlayerLayer { layer as! AVPlayerLayer }
}

private final class OtherClipHandler: NSObject, WKScriptMessageHandler {
    weak var player: OtherClipPlayer?
    init(_ p: OtherClipPlayer) { player = p }
    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        MainActor.assumeIsolated { player?.received(message) }
    }
}
