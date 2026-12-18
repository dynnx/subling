import AppKit
import WebKit

/// Songs in Apple Music or Cider: the same page and the same Subling as for a video, in a window of
/// its own (a song has no picture to lay Subling over). The cover stands in for the picture; the
/// lyrics are the subtitles: dual lines, word lookups, the lyrics browser, play modes and cards
/// (cover and line; the sound of a protected song can't be recorded).
extension Overlay: NSWindowDelegate {
    /// Lyrics for music, on in the menu (on unless turned off).
    static var lyricsOn: Bool {
        get { UserDefaults.standard.object(forKey: "lyricsOn") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "lyricsOn") }
    }

    /// New songs open the lyrics window by themselves (on unless turned off).
    static var lyricsAutoOpen: Bool {
        get { UserDefaults.standard.object(forKey: "lyricsAutoOpen") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "lyricsAutoOpen") }
    }

    /// After this long with no song playing, a window closed by hand opens with songs again.
    static let lyricsBreak: TimeInterval = 15 * 60

    var songId: String? {
        guard Self.lyricsOn, let s = music.song else { return nil }
        return "song-" + Self.shortHash(s.source.rawValue + "|" + s.key)
    }

    /// The page follows a song: nothing is loaded in mpv, or a song plays while the video is paused.
    var isMusic: Bool {
        guard songId != nil, let s = music.song else { return false }
        if videoId == nil { return true }
        if mpv.bool("pause") == false { return false } // the video plays: it wins
        // A song started while the video waits; and stays (a song paused by a play mode stays).
        return s.playing || mediaId?.hasPrefix("song-") == true
    }

    func syncSong() {
        guard pageReady, let s = music.song, let id = songId else { return }
        let changed = id != mediaId
        mediaId = id
        var msg: [String: Any] = [
            "t": "media", "id": id,
            "title": s.artist.isEmpty ? s.title : "\(s.title) — \(s.artist)",
            "paused": !s.playing, "time": s.positionNow + lyricsShift, "w": 1280, "h": 720,
        ]
        if s.duration > 0 { msg["duration"] = s.duration }
        post(msg)
        if changed {
            trackKey = ""
            lastVideoRect = nil
            if lyricsClosed, Date().timeIntervalSince(musicLastPlayed) > Self.lyricsBreak { lyricsClosed = false }
            if Self.lyricsAutoOpen, !lyricsClosed { lyricsShown = true }
            post(["t": "art", "music": true, "title": s.title, "artist": s.artist, "source": s.source.rawValue])
            loadSongExtras(s, id: id)
        }
        update()
    }

    func sendSongState() {
        guard let s = music.song else { return }
        if s.playing { musicLastPlayed = Date() }
        var msg: [String: Any] = ["t": "state", "time": s.positionNow + lyricsShift, "paused": !s.playing, "speed": 1.0]
        if s.duration > 0 { msg["duration"] = s.duration }
        post(msg)
    }

    /// The cover and the lyrics, fetched once per song.
    private func loadSongExtras(_ s: Song, id: String) {
        if musicArt?.key != s.key { musicArt = nil }
        lyricsShift = Lyrics.shift(s)
        Task {
            // Apple Music hands over the cover itself; Cider gives its address; else Apple's search.
            let own = s.source == .music ? await music.appleMusicArtwork() : nil
            if musicArt == nil, let data = await (own != nil ? own : Lyrics.artwork(s)), let jpeg = Self.jpeg(data) {
                musicArt = (s.key, jpeg)
            }
            guard mediaId == id else { return }
            if let art = musicArt?.data { post(["t": "art", "music": true, "title": s.title, "artist": s.artist, "source": s.source.rawValue, "image": art]) }
            sendTint()
        }
        Task {
            lyricsAsked = id
            post(["t": "lyrics", "media": id, "state": "looking"])
            var found = await Lyrics.find(s)
            guard mediaId == id else { return }
            // Nobody answered: say so, and ask again a few times while the song plays.
            for wait in [15, 30, 60] where found == nil {
                await recv(["t": "lyrics", "media": id, "state": "offline"])
                try? await Task.sleep(for: .seconds(wait))
                guard mediaId == id else { return }
                found = await Lyrics.find(s)
                guard mediaId == id else { return }
            }
            var msg: [String: Any] = ["t": "lyrics", "media": id, "title": s.title, "artist": s.artist, "source": found?.source ?? ""]
            if let lrc = found?.synced { msg["lrc"] = lrc; msg["state"] = "synced" }
            else if let p = found?.plain { msg["plain"] = p; msg["state"] = "plain" }
            else { msg["state"] = found == nil ? "offline" : "none" }
            await recv(msg)
        }
    }

    /// Any picture as a JPEG (base64), at most 640 px wide.
    static func jpeg(_ data: Data) -> String? {
        guard let img = NSImage(data: data), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return nil }
        let w = min(640, cg.width)
        let h = max(1, Int(Double(cg.height) * Double(w) / Double(cg.width)))
        guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        ctx.interpolationQuality = .high
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
        guard let out = ctx.makeImage() else { return nil }
        let rep = NSBitmapImageRep(cgImage: out)
        return rep.representation(using: .jpeg, properties: [.compressionFactor: 0.85])?.base64EncodedString()
    }

    // MARK: timing

    /// Lines too late or too early for this song: half a second at a time, kept with its lyrics.
    /// nil puts them back as they came.
    func nudgeLyrics(_ by: Double?) {
        guard let s = music.song else { return }
        lyricsShift = by.map { max(-10, min(10, ((lyricsShift + $0) * 10).rounded() / 10)) } ?? 0
        Lyrics.setShift(s, lyricsShift)
        sendSongState()
    }

    // MARK: the lyrics window

    /// The window's colours from the cover (grey without one), for Light or Dark mode as it is now.
    func sendTint() {
        guard isMusic || lyricsWindow != nil else { return }
        let dark = CoverTint.isDark(lyricsWindow)
        let t = musicArt.flatMap { Data(base64Encoded: $0.data) }.flatMap { CoverTint.from($0, dark: dark) } ?? CoverTint.plain(dark: dark)
        post(["t": "tint", "top": t.top, "bottom": t.bottom])
        lyricsWindow?.backgroundColor = t.window
    }

    private func makeLyricsWindow() -> NSWindow {
        let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 980, height: 640),
                         styleMask: [.titled, .closable, .resizable, .miniaturizable, .fullSizeContentView], backing: .buffered, defer: false)
        w.title = "Subling — Lyrics"
        w.titlebarAppearsTransparent = true
        w.titleVisibility = .hidden
        w.isMovableByWindowBackground = false
        w.backgroundColor = CoverTint.plain(dark: CoverTint.isDark(nil)).window
        // Light or Dark mode switched: the colours follow.
        appearanceWatch = NSApp.observe(\.effectiveAppearance, options: [.new]) { [weak self] _, _ in
            DispatchQueue.main.async { self?.sendTint() }
        }
        w.minSize = Self.lyricsMin
        w.contentView = NSView() // the page, and the music browser over it
        w.isReleasedWhenClosed = false
        w.delegate = self
        w.center()
        w.setFrameAutosaveName("Subling-lyrics-2") // wider than before: the lyrics list beside the cover
        w.collectionBehavior = [.fullScreenPrimary]
        lyricsMouseMonitor = NSEvent.addLocalMonitorForEvents(matching: .leftMouseDown) { [weak self, weak w] e in
            if e.window === w { self?.lyricsMouseDown = e }
            return e
        }
        return w
    }

    /// The window shows while a song is followed (unless closed for this song), with the page in it,
    /// and while the music browser is up, which lies over the page.
    func updateLyricsWindow() {
        if music.song?.playing == true { musicLastPlayed = Date() }
        let lyrics = isMusic && enabled && pageReady && music.song != nil && lyricsShown && !waitsForMusic
        if lyrics || browsing {
            let made = lyricsWindow == nil
            let w = lyricsWindow ?? makeLyricsWindow()
            lyricsWindow = w
            if made { sendTint() }
            if lyrics, webView.window !== w {
                if panel.isVisible { panel.orderOut(nil) }
                panel.contentView = NSView()
                webView.removeFromSuperview()
                if let stage = w.contentView {
                    webView.frame = stage.bounds
                    webView.autoresizingMask = [.width, .height]
                    webView.isHidden = browsing
                    stage.addSubview(webView, positioned: .below, relativeTo: nil)
                }
                lastVideoRect = nil
            } else if !lyrics { pageToPanel() }
            if !w.isVisible, !w.isMiniaturized {
                Quiet.end()
                w.orderFrontRegardless() // shown without taking the keyboard from the music app
            }
            layoutLyrics()
        } else if let w = lyricsWindow {
            if w.isVisible { w.orderOut(nil) }
            pageToPanel()
        }
    }

    /// Started out of sight, Subling leaves a paused song, or one that was playing already, alone:
    /// the lyrics come up when you next play something.
    private var waitsForMusic: Bool {
        guard Quiet.isOn else {
            quietSong = nil
            return false
        }
        guard let s = music.song else { return true }
        if quietSong == nil { quietSong = (s.key, s.playing) }
        if !s.playing, s.key == quietSong?.key { quietSong?.playing = false }
        return !s.playing || (s.key == quietSong?.key && quietSong?.playing == true)
    }

    /// The page back over the video, for when Harbor plays again.
    private func pageToPanel() {
        guard let w = lyricsWindow, webView.window === w else { return }
        webView.removeFromSuperview()
        webView.isHidden = false
        panel.contentView = webView
        lastVideoRect = nil
    }

    // MARK: the music browser, over the lyrics

    private static let browserMin = NSSize(width: 760, height: 480)
    private static let lyricsMin = NSSize(width: 420, height: 360)

    /// The music browser comes up over the lyrics, in the same window.
    func showBrowser() {
        Quiet.end()
        if !browsing {
            browsing = true
            let b = browser ?? MusicBrowser(MusicBrowserModel(source: music, showLyrics: { [weak self] in self?.showLyricsWindow() },
                                                              connectCider: { [weak self] in if let self { CiderSetup.showDialog(music: self.music) } }))
            browser = b
            b.model.resume()
            updateLyricsWindow()
            guard let w = lyricsWindow, let stage = w.contentView else { return }
            makeRoom(w)
            dressWindow()
            b.cover.frame = stage.bounds
            b.cover.isHidden = false
            stage.addSubview(b.cover) // on top
            w.makeFirstResponder(b.cover)
            b.slide(up: true) { [weak self] in
                guard let self, self.browsing else { return }
                self.webView.isHidden = self.webView.window === self.lyricsWindow
            }
        }
        NSApp.activate(ignoringOtherApps: true)
        lyricsWindow?.makeKeyAndOrderFront(nil)
    }

    /// Off the lyrics again. It stays as it is (page, scroll, search) for the next time.
    private func hideBrowser() {
        guard browsing, let w = lyricsWindow else { return }
        browsing = false
        browser?.model.stop()
        webView.isHidden = false
        browser?.title = w.title
        giveRoomBack(w)
        dressWindow()
        layoutLyrics()
        w.makeFirstResponder(webView)
        browser?.slide(up: false) { [weak self] in
            guard let self, !self.browsing else { return }
            self.browser?.cover.isHidden = true
        }
    }

    /// The title bar each side wants: the browser's has its title, the way back and the search
    /// field; the lyrics go up to the top of the window.
    private func dressWindow() {
        guard let w = lyricsWindow else { return }
        w.titlebarAppearsTransparent = !browsing
        w.titleVisibility = browsing ? .visible : .hidden
        w.toolbarStyle = .unified
        w.toolbar?.isVisible = browsing
        w.title = browsing ? browser?.title ?? "Music" : "Subling — Lyrics"
        w.minSize = browsing ? Self.browserMin : Self.lyricsMin
    }

    /// A small lyrics window grows to hold the browser, and shrinks back after it.
    private func makeRoom(_ w: NSWindow) {
        let f = w.frame
        let size = NSSize(width: max(f.width, 960), height: max(f.height, 600))
        guard f.width < Self.browserMin.width || f.height < Self.browserMin.height else { return }
        var r = NSRect(x: f.midX - size.width / 2, y: f.maxY - size.height, width: size.width, height: size.height)
        if let s = w.screen?.visibleFrame {
            r.size.width = min(r.width, s.width)
            r.size.height = min(r.height, s.height)
            r.origin.x = max(s.minX, min(r.minX, s.maxX - r.width))
            r.origin.y = max(s.minY, min(r.minY, s.maxY - r.height))
        }
        w.setFrame(r, display: true)
        smallLyrics = (f, w.frame)
    }

    private func giveRoomBack(_ w: NSWindow) {
        if let s = smallLyrics, w.frame == s.grown { // not moved or sized by hand since
            w.minSize = Self.lyricsMin
            w.setFrame(s.was, display: true)
        }
        smallLyrics = nil
    }

    /// The page fills the window, title bar included, so macOS never sees a drag: the page says when
    /// one starts on an empty spot (mpv-glue.js) and the window follows the pointer from there.
    func dragLyricsWindow() {
        guard let w = lyricsWindow, w.isVisible, let e = lyricsMouseDown, NSEvent.pressedMouseButtons & 1 == 1 else { return }
        w.performDrag(with: e)
    }

    func layoutLyrics() {
        guard let w = lyricsWindow, webView.window === w, !browsing else { return }
        let size = w.contentLayoutRect.size
        let full = w.contentView?.bounds.size ?? size
        // The "video": the whole window below the title bar.
        let rect = CGRect(x: 0, y: full.height - size.height, width: size.width, height: size.height)
        if rect != lastVideoRect {
            lastVideoRect = rect
            post(["t": "rect", "x": rect.minX, "y": rect.minY, "w": rect.width, "h": rect.height])
        }
    }

    /// The lyrics follow the window's size (no timer watches it).
    func windowDidResize(_ notification: Notification) {
        if notification.object as? NSWindow === lyricsWindow { layoutLyrics() }
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        if sender === lyricsWindow {
            // Closed: songs don't open it again until you do (Controls → Show Lyrics, ⌘L, the Dock),
            // or after a long break from music.
            lyricsShown = false
            lyricsClosed = true
            if let b = browser {
                giveRoomBack(lyricsWindow!)
                b.model.stop()
                b.cover.removeFromSuperview()
                browser = nil
                browsing = false
                lyricsWindow?.toolbar = nil
                dressWindow()
                webView.isHidden = false
            }
            updateLyricsWindow()
            onStatus?()
            return false
        }
        return true
    }

    func showLyricsWindow() {
        Quiet.end()
        lyricsShown = true
        lyricsClosed = false
        if !Self.lyricsOn { Self.lyricsOn = true }
        sync()
        if browsing, isMusic { // (not while a film has Subling: there are no lyrics to go to)
            updateLyricsWindow()
            hideBrowser()
        }
        if let w = lyricsWindow, w.isVisible {
            NSApp.activate(ignoringOtherApps: true)
            w.makeKeyAndOrderFront(nil)
        }
    }
}
