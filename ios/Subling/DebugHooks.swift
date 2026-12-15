#if DEBUG
import Foundation
import SwiftUI
import WebKit

/// Debug builds only: lets tests drive the app without touching the screen.
///
/// Write a JSON array of commands to `<app data>/Documents/debug/cmd.json`; the app runs them and
/// appends one JSON line per command to `Documents/debug/out.jsonl`:
///   { "id": "1", "do": "js", "target": "watch" | "engine" | "page" | "shorts", "world": "subling" | "page", "code": "return …" }
///     ("frame": true with "shorts" runs it in YouTube's player frame)
///   { "id": "2", "do": "open", "url": "https://…" }
///   { "id": "3", "do": "tab", "tab": "words" }  (words / bookmarks open that half of Library)
///   { "id": "4", "do": "rotate", "to": "landscape" | "portrait" }
///   { "id": "5", "do": "send", "message": { "type": "sync.status" } }     (to the engine)
///   { "id": "6", "do": "playFile", "video": "clip.mp4", "subtitle": "clip.srt" }  (paths in Documents/debug)
/// Launch with `-open <url>` to open a page in Watch at start.
@MainActor
enum DebugHooks {
    private static var timer: Timer?
    private static weak var watch: WatchModel?
    private static weak var router: AppRouter?
    private static weak var shorts: ShortsModel?

    static var dir: URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("debug", isDirectory: true)
    }

    static func start(watch: WatchModel, router: AppRouter, shorts: ShortsModel) {
        self.shorts = shorts
        self.watch = watch
        self.router = router
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        if let s = LaunchOptions.value("-open"), let url = URL(string: s) { watch.open(url) }
        OtherClipDebug.start()
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 0.4, repeats: true) { _ in
            MainActor.assumeIsolated { poll() }
        }
    }

    private static func poll() {
        let cmd = dir.appendingPathComponent("cmd.json")
        guard let data = try? Data(contentsOf: cmd) else { return }
        try? FileManager.default.removeItem(at: cmd)
        guard let list = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
            write(["error": "bad cmd.json"])
            return
        }
        Task {
            for c in list { await run(c) }
        }
    }

    private static func run(_ c: [String: Any]) async {
        let id = c["id"] as? String ?? ""
        switch c["do"] as? String {
        case "js":
            let code = c["code"] as? String ?? "return null"
            let target = c["target"] as? String ?? "watch"
            let wv: WKWebView? = target == "engine" ? SublingRuntime.shared.engine : target == "page" ? topPage() : target == "shorts" ? shorts?.player.webView : watch?.webView
            let world: WKContentWorld = (c["world"] as? String ?? (target == "watch" ? "subling" : "page")) == "subling" ? SublingRuntime.shared.world : .page
            guard let wv else { write(["id": id, "error": "no web view"]); return }
            do {
                let r = try await wv.callAsyncJavaScript("const __r = await (async () => { \(code) })(); return JSON.stringify(__r === undefined ? null : __r);",
                                                         arguments: [:], in: c["frame"] as? Bool == true ? shorts?.player.frame : nil, contentWorld: world)
                write(["id": id, "result": r as? String ?? "null"])
            } catch {
                write(["id": id, "error": String(describing: error)])
            }
        case "open":
            if let s = c["url"] as? String, let url = URL(string: s) {
                router?.tab = .watch
                watch?.open(url)
            }
            write(["id": id, "ok": true])
        case "tab":
            if let t = (c["tab"] as? String).flatMap(AppTab.init(rawValue:)) { router?.show(t) }
            write(["id": id, "ok": true])
        case "rotate":
            UIApplication.shared.rotate(to: (c["to"] as? String) == "landscape" ? .landscapeRight : .portrait)
            write(["id": id, "ok": true])
        case "send":
            do {
                let r = try await SublingRuntime.shared.send(c["message"] as? [String: Any] ?? [:])
                let text = (try? r?.data()).flatMap { String(data: $0, encoding: .utf8) } ?? "null"
                write(["id": id, "result": text])
            } catch {
                write(["id": id, "error": error.localizedDescription])
            }
        case "playFile":
            guard let v = c["video"] as? String else { write(["id": id, "error": "no video"]); return }
            let sub = (c["subtitle"] as? String).map { dir.appendingPathComponent($0) }
            router?.tab = .watch
            await watch?.playFile(video: dir.appendingPathComponent(v), subtitle: sub)
            write(["id": id, "ok": true, "error": watch?.fileError ?? ""])
        default:
            write(["id": id, "error": "unknown command"])
        }
    }

    private static func topPage() -> WKWebView? {
        // The most recent extension page in the window.
        func find(_ v: UIView) -> WKWebView? {
            if let w = v as? WKWebView, w.url?.scheme == WebScheme.scheme, w !== SublingRuntime.shared.engine, w.window != nil { return w }
            for s in v.subviews.reversed() { if let f = find(s) { return f } }
            return nil
        }
        let windows = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }
        for w in windows { if let f = find(w) { return f } }
        return nil
    }

    private static func write(_ obj: [String: Any]) {
        guard let d = try? JSONSerialization.data(withJSONObject: obj), var line = String(data: d, encoding: .utf8) else { return }
        line += "\n"
        let out = dir.appendingPathComponent("out.jsonl")
        if let h = try? FileHandle(forWritingTo: out) {
            h.seekToEndOfFile()
            h.write(Data(line.utf8))
            try? h.close()
        } else {
            try? Data(line.utf8).write(to: out)
        }
    }
}
#endif
