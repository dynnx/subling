import AppKit

/// Mini lyrics: a small strip over every window, at the bottom of the screen, with the line being
/// sung and its translation. Clicks go through it to what is under it. On or off in Controls.
/// The lines and translations are the lyrics window's own (asked of its page every few seconds);
/// which one is sung comes from the song's clock here, so it keeps time with the window closed.
@MainActor
final class MiniLyrics {
    static let key = "miniLyrics"
    static var isOn: Bool {
        get { UserDefaults.standard.bool(forKey: key) }
        set { UserDefaults.standard.set(newValue, forKey: key) }
    }

    typealias Line = (start: Double, end: Double, text: String, tr: String)

    private unowned let overlay: Overlay
    private var panel: NSPanel?
    private let line = MiniLyrics.label(size: 20, weight: .semibold, alpha: 1)
    private let tr = MiniLyrics.label(size: 14, weight: .medium, alpha: 0.78)
    private var timer: Timer?
    private var lines: [Line] = []
    private var linesFor = ""
    private var asked = Date.distantPast
    private var asking = false

    init(overlay: Overlay) { self.overlay = overlay }

    /// Shown while it is on and a song is there, unless the lyrics window itself is in front.
    func refresh() {
        let song = overlay.music.song
        let front = overlay.lyricsWindow.map { $0.isVisible && $0.isKeyWindow } ?? false
        let want = Self.isOn && Overlay.lyricsOn && overlay.enabled && song != nil && !front
        if want { show() } else { hide() }
    }

    /// The line being sung, or the last one sung (in a pause between lines); nil before the first.
    nonisolated static func index(at t: Double, in lines: [Line]) -> Int? {
        var k: Int?
        for (i, l) in lines.enumerated() where !l.text.isEmpty {
            if l.start > t { break }
            k = i
        }
        return k
    }

    private func show() {
        let p = panel ?? make()
        panel = p
        place(p)
        if !p.isVisible { p.orderFrontRegardless() }
        if timer == nil {
            let t = Timer(timeInterval: 0.25, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.tick() } }
            t.tolerance = 0.05
            RunLoop.main.add(t, forMode: .common)
            timer = t
            tick()
        }
    }

    private func hide() {
        timer?.invalidate()
        timer = nil
        panel?.orderOut(nil)
    }

    private func tick() {
        guard let s = overlay.music.song else { return hide() }
        let id = overlay.mediaId ?? ""
        // The page's lines: at once for a new song, then every few seconds (translations come in).
        if !asking, linesFor != id || Date().timeIntervalSince(asked) > 3 {
            asking = true
            asked = Date()
            Task {
                let r = await overlay.recv(["t": "lines"]) as? [String: Any]
                asking = false
                guard let r, r["media"] as? String == overlay.mediaId, let list = r["lines"] as? [[Any]] else {
                    if linesFor != id { lines = []; linesFor = id }
                    return
                }
                lines = list.compactMap { a in
                    guard a.count >= 4, let s = (a[0] as? NSNumber)?.doubleValue, let e = (a[1] as? NSNumber)?.doubleValue else { return nil }
                    return (s, e, a[2] as? String ?? "", a[3] as? String ?? "")
                }
                linesFor = id
            }
        }
        let t = s.positionNow + overlay.lyricsShift
        let i = linesFor == id ? Self.index(at: t, in: lines) : nil
        let text = i.map { lines[$0].text } ?? (s.artist.isEmpty ? s.title : "\(s.title) — \(s.artist)")
        let sub = i.map { lines[$0].tr } ?? ""
        if line.stringValue != text { line.stringValue = text }
        if tr.stringValue != sub {
            tr.stringValue = sub
            tr.isHidden = sub.isEmpty
        }
    }

    private func make() -> NSPanel {
        let p = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 720, height: 78), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        p.isFloatingPanel = true
        p.level = .floating
        p.ignoresMouseEvents = true // clicks go through, to what is under it
        p.hasShadow = true
        p.isOpaque = false
        p.backgroundColor = .clear
        p.hidesOnDeactivate = false
        p.isReleasedWhenClosed = false
        p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        let bg = NSVisualEffectView()
        bg.material = .hudWindow
        bg.blendingMode = .behindWindow
        bg.state = .active
        bg.appearance = NSAppearance(named: .vibrantDark)
        bg.wantsLayer = true
        bg.layer?.cornerRadius = 16
        bg.layer?.masksToBounds = true
        let stack = NSStackView(views: [line, tr])
        stack.orientation = .vertical
        stack.alignment = .centerX
        stack.spacing = 3
        stack.translatesAutoresizingMaskIntoConstraints = false
        bg.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerYAnchor.constraint(equalTo: bg.centerYAnchor),
            stack.leadingAnchor.constraint(equalTo: bg.leadingAnchor, constant: 18),
            stack.trailingAnchor.constraint(equalTo: bg.trailingAnchor, constant: -18),
        ])
        p.contentView = bg
        p.setAccessibilityLabel("Mini lyrics")
        return p
    }

    /// Bottom middle of the screen with the pointer's window, above the Dock.
    private func place(_ p: NSPanel) {
        guard let screen = NSScreen.main else { return }
        let f = screen.visibleFrame
        let w = min(720, f.width - 40)
        let frame = NSRect(x: f.midX - w / 2, y: f.minY + 24, width: w, height: 78)
        if p.frame != frame { p.setFrame(frame, display: true) }
    }

    private static func label(size: CGFloat, weight: NSFont.Weight, alpha: CGFloat) -> NSTextField {
        let l = NSTextField(labelWithString: "")
        l.font = .systemFont(ofSize: size, weight: weight)
        l.textColor = NSColor.white.withAlphaComponent(alpha)
        l.alignment = .center
        l.lineBreakMode = .byTruncatingTail
        l.maximumNumberOfLines = 1
        l.cell?.truncatesLastVisibleLine = true
        l.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        return l
    }
}
