import AVFoundation

/// Says a word or a line: the same voice as in the browser and in Shorts, or the iPhone's own when
/// that one can't be had: offline, or when it takes longer than a moment (a tap should be heard).
@MainActor
final class Speaker {
    static let shared = Speaker()

    private let speech = AVSpeechSynthesizer()
    private var player: AVAudioPlayer?
    private var task: Task<Void, Never>?

    func say(_ text: String, lang: String) {
        stop()
        guard !text.isEmpty else { return }
        task = Task {
            if !LaunchOptions.demo, !Connectivity.shared.offline {
                let r = await Self.networkVoice(text, lang: lang, within: .milliseconds(1500))
                guard !Task.isCancelled else { return }
                if let d = r.flatMap({ Data(base64Encoded: $0) }), let p = try? AVAudioPlayer(data: d), p.play() {
                    player = p
                    return
                }
            }
            guard !Task.isCancelled else { return }
            let u = AVSpeechUtterance(string: text)
            u.voice = ShortsModel.bestVoice(lang)
            u.rate = AVSpeechUtteranceDefaultSpeechRate * 0.9
            speech.speak(u)
        }
    }

    /// The engine's voice as base64 audio, or nil when it doesn't come in time. (A task group would
    /// wait for the slow answer anyway; this returns at the time limit and lets it finish unheard.)
    private static func networkVoice(_ text: String, lang: String, within limit: Duration) async -> String? {
        await withCheckedContinuation { (cont: CheckedContinuation<String?, Never>) in
            let once = Once(cont)
            Task { @MainActor in
                let r = try? await SublingRuntime.shared.send(["type": "feed.say", "text": text, "lang": lang])
                once.resume(r?["data"]?.stringValue)
            }
            Task { @MainActor in
                try? await Task.sleep(for: limit)
                once.resume(nil)
            }
        }
    }

    @MainActor
    private final class Once {
        private var cont: CheckedContinuation<String?, Never>?
        init(_ cont: CheckedContinuation<String?, Never>) { self.cont = cont }
        func resume(_ value: String?) {
            cont?.resume(returning: value)
            cont = nil
        }
    }

    func stop() {
        task?.cancel()
        player?.stop()
        player = nil
        speech.stopSpeaking(at: .immediate)
    }
}
