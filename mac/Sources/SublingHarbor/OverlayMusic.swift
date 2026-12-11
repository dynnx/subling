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
            "paused": !s.playing, "time": s.position, "w": 1280, "h": 720,
        ]
        if s.duration > 0 { msg["duration"] = s.duration }
        post(msg)
        if changed {
            trackKey = ""
            lastVideoRect = nil
            if lyricsDismissed != s.key { lyricsDismissed = nil }
            post(["t": "art", "music": true, "title": s.title, "artist": s.artist, "source": s.source.rawValue])
            loadSongExtras(s, id: id)
        }
        update()
    }

    func sendSongState() {
        guard let s = music.song else { return }
        var msg: [String: Any] = ["t": "state", "time": s.position, "paused": !s.playing, "speed": 1.0]
        if s.duration > 0 { msg["duration"] = s.duration }
        post(msg)
    }

    /// The cover and the lyrics, fetched once per song.
    private func loadSongExtras(_ s: Song, id: String) {
        if musicArt?.key != s.key { musicArt = nil }
        Task {
            // Apple Music hands over the cover itself; Cider gives its address; else Apple's search.
            let own = s.source == .music ? await music.appleMusicArtwork() : nil
            if musicArt == nil, let data = await (own != nil ? own : Lyrics.artwork(s)), let jpeg = Self.jpeg(data) {
                musicArt = (s.key, jpeg)
            }
            guard mediaId == id else { return }
            if let art = musicArt?.data { post(["t": "art", "music": true, "title": s.title, "artist": s.artist, "source": s.source.rawValue, "image": art]) }
        }
        Task {
            lyricsAsked = id
            post(["t": "lyrics", "media": id, "state": "looking"])
            let found = await Lyrics.find(s)
            guard mediaId == id else { return }
            var msg: [String: Any] = ["t": "lyrics", "media": id, "title": s.title, "artist": s.artist]
            if let lrc = found?.synced { msg["lrc"] = lrc; msg["state"] = "synced" }
            else if found?.plain != nil { msg["state"] = "plain" }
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

    // MARK: the lyrics window

    private func makeLyricsWindow() -> NSWindow {
        let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 980, height: 640),
                         styleMask: [.titled, .closable, .resizable, .miniaturizable, .fullSizeContentView], backing: .buffered, defer: false)
        w.title = "Subling — Lyrics"
        w.titlebarAppearsTransparent = true
        w.titleVisibility = .hidden
        w.isMovableByWindowBackground = false
        w.backgroundColor = NSColor(white: 0.07, alpha: 1)
        w.minSize = NSSize(width: 420, height: 360)
        w.isReleasedWhenClosed = false
        w.delegate = self
        w.center()
        w.setFrameAutosaveName("Subling-lyrics-2") // wider than before: the lyrics list beside the cover
        w.collectionBehavior = [.fullScreenPrimary]
        return w
    }

    /// The window shows while a song is followed (unless closed for this song), with the page in it.
    func updateLyricsWindow() {
        let show = isMusic && enabled && pageReady && music.song != nil && lyricsDismissed != music.song?.key
        if show {
            let w = lyricsWindow ?? makeLyricsWindow()
            lyricsWindow = w
            if webView.window !== w {
                if panel.isVisible { panel.orderOut(nil) }
                panel.contentView = NSView()
                webView.removeFromSuperview()
                w.contentView = webView
                lastVideoRect = nil
            }
            if !w.isVisible {
                w.orderFrontRegardless() // shown without taking the keyboard from the music app
            }
            layoutLyrics()
        } else if let w = lyricsWindow, webView.window === w {
            if w.isVisible { w.orderOut(nil) }
            // Back over the video, for when Harbor plays again.
            w.contentView = NSView()
            webView.removeFromSuperview()
            panel.contentView = webView
            lastVideoRect = nil
        }
    }

    func layoutLyrics() {
        guard let w = lyricsWindow, webView.window === w else { return }
        let size = w.contentLayoutRect.size
        let full = w.contentView?.bounds.size ?? size
        // The "video": the whole window below the title bar.
        let rect = CGRect(x: 0, y: full.height - size.height, width: size.width, height: size.height)
        if rect != lastVideoRect {
            lastVideoRect = rect
            post(["t": "rect", "x": rect.minX, "y": rect.minY, "w": rect.width, "h": rect.height])
        }
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        if sender === lyricsWindow {
            // Closed: not again for this song (the next one opens it), or from the menu.
            lyricsDismissed = music.song?.key
            updateLyricsWindow()
            onStatus?()
            return false
        }
        return true
    }

    func showLyricsWindow() {
        lyricsDismissed = nil
        if !Self.lyricsOn { Self.lyricsOn = true }
        sync()
        if let w = lyricsWindow, w.isVisible {
            NSApp.activate(ignoringOtherApps: true)
            w.makeKeyAndOrderFront(nil)
        }
    }
}
