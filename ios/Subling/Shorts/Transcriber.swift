import AVFoundation
import Foundation
import OSLog
import Speech

/// Subtitles for clips that come without any (Twitch, most TikToks): Apple's speech recognition on
/// the clip's sound, on the iPhone when the language allows it, otherwise Apple's servers. The words
/// come back with their own times, written as json3 (YouTube's timed text) so the engine's
/// feed.captions makes tappable lines of them like it does for YouTube's automatic captions.
@MainActor
final class Transcriber: Transcribing {
    static let shared = Transcriber()
    static let log = Logger(subsystem: "io.github.dynnx.subling", category: "transcriber")

    /// The last recognitions, by clip address and language (a clip seen again needn't be heard again).
    private var cache: [String: String] = [:]
    private var cacheOrder: [String] = []
    /// One recognition at a time: the recognizer handles one well, several slowly.
    private var queue: Task<Void, Never>?

    // MARK: Transcribing

    func transcribe(url: URL, lang: String) async -> String? {
        await transcribe(url: url, lang: lang, headers: [:])
    }

    /// The same, for an address that needs headers to download (TikTok's cookies and referer).
    func transcribe(url: URL, lang: String, headers: [String: String]) async -> String? {
        let key = url.absoluteString + "|" + lang
        if let hit = cache[key] { return hit }
        let previous = queue
        let job = Task { @MainActor () -> String? in
            await previous?.value
            return await self.run(url: url, lang: lang, headers: headers)
        }
        queue = Task { _ = await job.value }
        guard let text = await job.value else { return nil }
        cache[key] = text
        cacheOrder.append(key)
        if cacheOrder.count > 30 { cache[cacheOrder.removeFirst()] = nil }
        return text
    }

    /// Whether the person allowed speech recognition (asked the first time it's needed).
    static func authorized() async -> Bool {
        switch SFSpeechRecognizer.authorizationStatus() {
        case .authorized: return true
        case .notDetermined:
            let s = await withCheckedContinuation { (c: CheckedContinuation<SFSpeechRecognizerAuthorizationStatus, Never>) in
                SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0) }
            }
            return s == .authorized
        default: return false
        }
    }

    /// The recognizer for a language ("es", "pt-BR"), when Apple has one.
    static func recognizer(for lang: String) -> SFSpeechRecognizer? {
        let wanted = lang.replacingOccurrences(of: "_", with: "-").lowercased()
        let base = String(wanted.split(separator: "-").first ?? "")
        let supported = SFSpeechRecognizer.supportedLocales().map { $0.identifier.replacingOccurrences(of: "_", with: "-") }
        let preferred: [String: String] = [
            "en": "en-US", "es": "es-ES", "pt": "pt-BR", "fr": "fr-FR", "de": "de-DE", "it": "it-IT", "ja": "ja-JP", "ko": "ko-KR",
            "zh": "zh-CN", "ru": "ru-RU", "ar": "ar-SA", "nl": "nl-NL", "tr": "tr-TR", "pl": "pl-PL", "sv": "sv-SE", "uk": "uk-UA",
            "vi": "vi-VN", "th": "th-TH", "id": "id-ID", "hi": "hi-IN",
        ]
        let region = Locale.current.region?.identifier ?? ""
        let candidates = [wanted, "\(base)-\(region.lowercased())", preferred[base]?.lowercased() ?? ""]
        let pick = candidates.lazy.compactMap { c in supported.first { $0.lowercased() == c } }.first
            ?? supported.first { $0.lowercased().hasPrefix(base + "-") || $0.lowercased() == base }
        guard let pick, let r = SFSpeechRecognizer(locale: Locale(identifier: pick)), r.isAvailable else { return nil }
        return r
    }

    // MARK: the work

    private func run(url: URL, lang: String, headers: [String: String]) async -> String? {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("transcribe-\(UUID().uuidString)", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        let audio: URL
        do {
            let video = url.isFileURL ? url : try await Self.download(url, headers: headers, into: dir)
            audio = try await Self.audio(of: video, into: dir)
        } catch {
            Self.log.error("no sound to transcribe: \(error.localizedDescription, privacy: .public)")
            return nil
        }
        // iOS 26's SpeechAnalyzer: on the iPhone, any length, words timed; the older recognizer otherwise.
        if #available(iOS 26, *) {
            if !SpeechTranscriber.isAvailable { Self.log.info("SpeechAnalyzer isn't available here") }
        }
        if #available(iOS 26, *), SpeechTranscriber.isAvailable {
            do {
                if let words = try await Self.analyze(audio, lang: lang) {
                    Self.log.info("\(words.count) words (SpeechAnalyzer)")
                    return Self.json3(words, lang: lang)
                }
            } catch {
                Self.log.info("SpeechAnalyzer failed (\(error.localizedDescription, privacy: .public)), trying SFSpeechRecognizer")
            }
        }
        return await recognize(audio: audio, lang: lang)
    }

    private func recognize(audio: URL, lang: String) async -> String? {
        guard await Self.authorized() else {
            Self.log.info("speech recognition not allowed")
            return nil
        }
        guard let recognizer = Self.recognizer(for: lang) else {
            Self.log.info("no recognizer for \(lang, privacy: .public)")
            return nil
        }
        do {
            var onDevice = recognizer.supportsOnDeviceRecognition
            var segments: [Word]
            do {
                segments = try await Self.recognize(audio, with: recognizer, onDevice: onDevice)
            } catch where onDevice {
                // The language's model on the iPhone can be missing or broken: Apple's servers then.
                Self.log.info("on-device recognition failed (\(error.localizedDescription, privacy: .public)), trying Apple's servers")
                onDevice = false
                segments = try await Self.recognize(audio, with: recognizer, onDevice: false)
            }
            Self.log.info("\(segments.count) words (\(recognizer.locale.identifier, privacy: .public), on device: \(onDevice))")
            return Self.json3(segments, lang: lang)
        } catch {
            Self.log.error("transcription failed: \(error.localizedDescription, privacy: .public)")
            return nil
        }
    }

    enum Failure: LocalizedError {
        case download(Int), noSound, export(String)
        var errorDescription: String? {
            switch self {
            case .download(let code): "download failed (\(code))"
            case .noSound: "the clip has no sound"
            case .export(let m): "couldn't take the sound out: \(m)"
            }
        }
    }

    private static func download(_ url: URL, headers: [String: String], into dir: URL) async throws -> URL {
        var req = URLRequest(url: url, timeoutInterval: 60)
        for (k, v) in headers { req.setValue(v, forHTTPHeaderField: k) }
        let (tmp, resp) = try await URLSession.shared.download(for: req)
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 || code == 206 else { throw Failure.download(code) }
        let dest = dir.appendingPathComponent("clip.mp4")
        try FileManager.default.moveItem(at: tmp, to: dest)
        return dest
    }

    /// The sound alone, as m4a (the recognizer reads audio files).
    private static func audio(of video: URL, into dir: URL) async throws -> URL {
        let asset = AVURLAsset(url: video)
        guard try await !asset.loadTracks(withMediaType: .audio).isEmpty else { throw Failure.noSound }
        guard let export = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetAppleM4A) else { throw Failure.export("no session") }
        let out = dir.appendingPathComponent("sound.m4a")
        if #available(iOS 18, *) {
            try await export.export(to: out, as: .m4a)
        } else {
            export.outputURL = out
            export.outputFileType = .m4a
            await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
                export.exportAsynchronously { c.resume() }
            }
            if export.status != .completed { throw Failure.export(export.error?.localizedDescription ?? "status \(export.status.rawValue)") }
        }
        return out
    }

    struct Word: Equatable {
        let text: String
        let start: Double
        let duration: Double
    }

    private static func recognize(_ audio: URL, with recognizer: SFSpeechRecognizer, onDevice: Bool) async throws -> [Word] {
        let req = SFSpeechURLRecognitionRequest(url: audio)
        req.shouldReportPartialResults = false
        req.addsPunctuation = true
        req.taskHint = .dictation
        req.requiresOnDeviceRecognition = onDevice
        final class Box: @unchecked Sendable {
            var done = false
            var task: SFSpeechRecognitionTask?
        }
        let box = Box()
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (c: CheckedContinuation<[Word], Error>) in
                box.task = recognizer.recognitionTask(with: req) { result, error in
                    guard !box.done else { return }
                    if let result, result.isFinal {
                        box.done = true
                        let words = result.bestTranscription.segments.map {
                            Word(text: $0.substring, start: $0.timestamp, duration: $0.duration)
                        }
                        c.resume(returning: words)
                    } else if let error {
                        box.done = true
                        // "No speech detected" is an answer: nothing was said.
                        let ns = error as NSError
                        if ns.domain == "kAFAssistantErrorDomain" && (ns.code == 1110 || ns.code == 203) {
                            c.resume(returning: [])
                        } else {
                            c.resume(throwing: error)
                        }
                    }
                }
            }
        } onCancel: {
            box.task?.cancel()
        }
    }

    /// SpeechAnalyzer (iOS 26+): nil when the language has no model here.
    @available(iOS 26, *)
    private static func analyze(_ audio: URL, lang: String) async throws -> [Word]? {
        let base = String(lang.lowercased().split(separator: "-").first ?? "")
        let preferred: [String: String] = ["en": "en-US", "es": "es-ES", "pt": "pt-BR", "fr": "fr-FR", "de": "de-DE", "it": "it-IT",
                                           "ja": "ja-JP", "ko": "ko-KR", "zh": "zh-CN"]
        let asked = Locale(identifier: lang.contains("-") ? lang : preferred[base] ?? lang)
        guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: asked) else { return nil }
        let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [], attributeOptions: [.audioTimeRange])
        if let install = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
            log.info("downloading the speech model for \(locale.identifier, privacy: .public)")
            try await install.downloadAndInstall()
        }
        let analyzer = SpeechAnalyzer(modules: [transcriber])
        let collect = Task { () -> [Word] in
            var words: [Word] = []
            for try await result in transcriber.results {
                let text = result.text
                for run in text.runs {
                    guard let range = run.audioTimeRange else { continue }
                    let piece = String(text[run.range].characters).trimmingCharacters(in: .whitespacesAndNewlines)
                    guard !piece.isEmpty else { continue }
                    words.append(Word(text: piece, start: range.start.seconds, duration: range.duration.seconds))
                }
            }
            return words
        }
        let file = try AVAudioFile(forReading: audio)
        do {
            if let end = try await analyzer.analyzeSequence(from: file) {
                try await analyzer.finalizeAndFinish(through: end)
            } else {
                await analyzer.cancelAndFinishNow()
            }
        } catch {
            collect.cancel()
            throw error
        }
        return try await collect.value.sorted { $0.start < $1.start }
    }

    // MARK: json3 (pure)

    static let noSpaces: Set<String> = ["ja", "zh", "th", "lo", "km", "my"]

    /// Words → json3: an event per run of words between pauses (≥ 0.6 s), sentence ends, or about
    /// eight words; each word a seg with its time from the event's start.
    static func json3(_ words: [Word], lang: String) -> String? {
        let ws = words.filter { !$0.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        guard !ws.isEmpty else { return nil }
        let base = String(lang.lowercased().split(separator: "-").first ?? "")
        let space = noSpaces.contains(base) ? "" : " "
        var groups: [[Word]] = []
        var g: [Word] = []
        for (i, w) in ws.enumerated() {
            g.append(w)
            let next = i + 1 < ws.count ? ws[i + 1] : nil
            let pause = next.map { $0.start - (w.start + w.duration) } ?? 0
            let sentenceEnd = w.text.last.map { ".!?…。？！".contains($0) } ?? false
            if next == nil || pause >= 0.6 || g.count >= 8 || (sentenceEnd && g.count >= 3) {
                groups.append(g)
                g = []
            }
        }
        let ms = { (s: Double) in Int((s * 1000).rounded()) }
        let events: [[String: Any]] = groups.map { g in
            let t0 = g[0].start
            let end = g.map { $0.start + $0.duration }.max() ?? t0
            let segs: [[String: Any]] = g.enumerated().map { i, w in
                ["utf8": w.text + (i == g.count - 1 ? "" : space), "tOffsetMs": ms(w.start - t0)]
            }
            return ["tStartMs": ms(t0), "dDurationMs": max(ms(end - t0), 200), "segs": segs]
        }
        guard let data = try? JSONSerialization.data(withJSONObject: ["events": events], options: [.sortedKeys]) else { return nil }
        return String(data: data, encoding: .utf8)
    }
}
