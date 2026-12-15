#if DEBUG
import OSLog
import UIKit

/// Debug builds only: tries the Twitch/TikTok player and the TikTok search without the feed.
///   -debugOtherClip tw:<slug>      plays a Twitch clip full screen, logs events and subtitles
///   -debugTikTok <interest>        finds TikTok videos for an interest, logs them, plays the first
///   -debugLang <code>              the learning language for both (default en)
///   -debugTranscribe <file or URL> transcribes, logs the json3
/// Logs go to stdout ("[otherclip] …"); run with `xcrun simctl launch --console-pty`.
@MainActor
enum OtherClipDebug {
    private static var player: OtherClipPlayer?

    static func start() {
        let lang = LaunchOptions.value("-debugLang") ?? "en"
        if let id = LaunchOptions.value("-debugOtherClip") {
            Task { try? await Task.sleep(nanoseconds: 2_000_000_000); show(id, tiktok: nil, lang: lang) }
        }
        if let topic = LaunchOptions.value("-debugTikTok") {
            Task {
                try? await Task.sleep(nanoseconds: 2_000_000_000)
                do {
                    let items = try await TikTokSource.shared.find(interests: topic.split(separator: ",").map(String.init), lang: lang, count: 8, exclude: [])
                    for i in items {
                        say("tiktok \(i.id) @\(i.author) captions=\(i.captions.keys.sorted()) play=\(i.playURL != nil) \(i.title.prefix(60))")
                    }
                    if let first = items.first(where: { $0.captions[lang] != nil }) ?? items.first {
                        show(first.id, tiktok: first, lang: lang)
                    }
                } catch {
                    say("tiktok failed: \(error.localizedDescription)")
                }
            }
        }
        if let s = LaunchOptions.value("-debugTikTokURL"), let url = URL(string: s) {
            Task {
                try? await Task.sleep(nanoseconds: 2_000_000_000)
                do {
                    let items = try await TikTokSource.shared.probe(url, desktop: LaunchOptions.args.contains("-debugDesktop"))
                    for i in items { say("tiktok \(i.id) @\(i.author) captions=\(i.captions.keys.sorted()) \(i.title.prefix(60))") }
                } catch {
                    say("tiktok failed: \(error.localizedDescription)")
                }
            }
        }
        if let s = LaunchOptions.value("-debugTranscribe") {
            Task {
                let url = s.hasPrefix("http") ? URL(string: s)! : URL(fileURLWithPath: s)
                let t = Date()
                let text = await Transcriber.shared.transcribe(url: url, lang: lang)
                say("transcribed in \(Int(Date().timeIntervalSince(t)))s: \(text ?? "nil")")
            }
        }
    }

    static func say(_ s: String) {
        print("[otherclip] \(s)")
        Logger(subsystem: "io.github.dynnx.subling", category: "otherclip").info("\(s, privacy: .public)")
    }

    private static func show(_ id: String, tiktok: TikTokItem?, lang: String) {
        let p = player ?? OtherClipPlayer()
        player = p
        var lastLogged = -1.0
        p.onEvent = { e in
            switch e {
            case .time(let t):
                if t - lastLogged >= 1 || t < lastLogged { lastLogged = t; say("time \(String(format: "%.1f", t)) / \(String(format: "%.1f", p.duration)) playing=\(p.playing)") }
            case .ended: say("ended")
            case .failed(let id, let m): say("failed \(id): \(m)")
            case .subtitles(let id, let text): say("subtitles \(id) (\(text.count) chars): \(text.prefix(1500))")
            case .noSubtitles(let id): say("no subtitles \(id)")
            }
        }
        let vc = UIViewController()
        vc.view.backgroundColor = .black
        p.view.frame = vc.view.bounds
        p.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        vc.view.addSubview(p.view)
        vc.modalPresentationStyle = .fullScreen
        let root = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?.rootViewController
        var top = root
        while let next = top?.presentedViewController { top = next }
        top?.present(vc, animated: false)
        say("load \(id) lang=\(lang)")
        p.load(id, tiktok: tiktok, start: 0, language: lang)
        p.play()
        if LaunchOptions.args.contains("-debugRate") {
            Task { try? await Task.sleep(nanoseconds: 4_000_000_000); p.rate = 1.5; say("rate 1.5") }
        }
    }
}
#endif
