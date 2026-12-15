import AppKit
import WebKit

/// For checking the overlay from a script (mac/scripts/e2e.sh): with SUBLING_DEBUG_DIR set, the app
/// looks in that folder every half second for
///   cmd.js  → runs it in the overlay's content-script world (top-level `return` allowed, may await),
///             writes the result as JSON to cmd.out, then removes cmd.js;
///   page.js → the same in the main window's page (Home, Settings…), with the answer in page.out;
///   snap    → saves a picture of the overlay to overlay.png, then removes snap;
/// and keeps status.json up to date (connection, media, panel, pointer pass-through).
/// Nothing happens without the variable.
@MainActor
final class DebugHooks {
    private let dir: URL
    private weak var overlay: Overlay?
    private var timer: Timer?
    private var busy = false

    init?(overlay: Overlay) {
        guard let path = ProcessInfo.processInfo.environment["SUBLING_DEBUG_DIR"], !path.isEmpty else { return nil }
        dir = URL(fileURLWithPath: path, isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        self.overlay = overlay
        timer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.poll() }
        }
    }

    private func poll() {
        guard let overlay, !busy else { return }
        busy = true
        Task {
            defer { busy = false }
            let fm = FileManager.default
            let cmd = dir.appendingPathComponent("cmd.js")
            if let js = try? String(contentsOf: cmd, encoding: .utf8) {
                try? fm.removeItem(at: cmd)
                var out: Any
                do {
                    out = try await overlay.webView.callAsyncJavaScript(js, arguments: [:], in: nil, contentWorld: SublingRuntime.shared.world) ?? NSNull()
                } catch {
                    out = ["error": String(describing: error)]
                }
                write(out, to: "cmd.out")
            }
            // The main window's page (Home, Settings…) the same way: page.js → page.out.
            let pageCmd = dir.appendingPathComponent("page.js")
            if let js = try? String(contentsOf: pageCmd, encoding: .utf8), let page = PageWindows.shared.page {
                try? fm.removeItem(at: pageCmd)
                var out: Any
                do {
                    out = try await page.callAsyncJavaScript(js, arguments: [:], in: nil, contentWorld: .page) ?? NSNull()
                } catch {
                    out = ["error": String(describing: error)]
                }
                write(out, to: "page.out")
            }
            let snap = dir.appendingPathComponent("snap")
            if fm.fileExists(atPath: snap.path) {
                try? fm.removeItem(at: snap)
                if let img = try? await overlay.webView.takeSnapshot(configuration: nil),
                   let tiff = img.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
                    try? png.write(to: dir.appendingPathComponent("overlay.png"))
                }
            }
            var st: [String: Any] = [
                "connected": overlay.mpv.isConnected,
                "peerPid": overlay.mpv.peerPid.map { Int($0) } ?? 0,
                "media": overlay.mediaTitle ?? NSNull(),
                "music": overlay.isMusic,
                "song": overlay.music.song.map { "\($0.source.rawValue): \($0.title) — \($0.artist) @\(Int($0.position))s \($0.playing ? "playing" : "paused")" } ?? NSNull(),
                "musicProblem": overlay.music.problem ?? NSNull(),
                "lyricsWindow": overlay.lyricsWindow?.isVisible ?? false,
                "pageReady": overlay.pageReady,
                "panelVisible": overlay.panel.isVisible,
                "panelFrame": NSStringFromRect(overlay.panel.frame),
                "ignoresMouse": overlay.panel.ignoresMouseEvents,
                "panelKey": overlay.panel.isKeyWindow,
                "playerWindow": overlay.player.map { NSStringFromRect($0.frame) } ?? NSNull(),
            ]
            if let s = await overlay.status() { st["page"] = s }
            write(st, to: "status.json")
        }
    }

    private func write(_ obj: Any, to name: String) {
        let wrapped: Any = JSONSerialization.isValidJSONObject(obj) ? obj : ["value": String(describing: obj)]
        if let data = try? JSONSerialization.data(withJSONObject: wrapped, options: [.prettyPrinted, .sortedKeys]) {
            try? data.write(to: dir.appendingPathComponent(name), options: .atomic)
        }
    }
}
