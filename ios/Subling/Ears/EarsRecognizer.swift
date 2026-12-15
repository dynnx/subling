import AVFoundation
import Foundation
import Speech

/// Apple's on-device speech recognition on a stream of sound: 16 kHz mono in, words with their times
/// out (seconds of sound since the start). The iPhone's counterpart of mac/Sources/SublingHarbor/Ears.swift.
/// No UIKit here: ios/scripts/ears-tool builds the same file for the Mac to try it on real sound.
@available(iOS 26, macOS 26, *)
final class EarsRecognizer: EarsListener, @unchecked Sendable {
    static let rate = 16000.0
    private let lang: String
    private let emit: @Sendable (EarsEvent) -> Void
    private let sound: AsyncStream<[Int16]>
    private let feed: AsyncStream<[Int16]>.Continuation
    private let lock = NSLock()
    private var analyzer: SpeechAnalyzer?
    private var hints: [String]
    /// Sound given and sound answered for, in seconds.
    private var _given = 0.0
    private var _heard = 0.0
    private var forced = 0.0

    init(lang: String, hints: [String], emit: @escaping @Sendable (EarsEvent) -> Void) {
        self.lang = lang
        self.hints = hints
        self.emit = emit
        (sound, feed) = AsyncStream<[Int16]>.makeStream()
    }

    var given: Double { lock.withLock { _given } }
    var heard: Double { lock.withLock { _heard } }

    func push(_ pcm: [Int16]) {
        lock.withLock { _given += Double(pcm.count) / Self.rate }
        feed.yield(pcm)
    }

    /// No more sound: the last words come, then `run` returns.
    func finish() { feed.finish() }

    func setHints(_ h: [String]) {
        let a = lock.withLock { () -> SpeechAnalyzer? in
            guard h != hints else { return nil }
            hints = h
            return analyzer
        }
        if let a { Task { try? await a.setContext(Self.context(h)) } }
    }

    /// The video is about to say something not written yet: what was heard up to `t` is given as it is.
    func hurry(through t: Double) {
        let a = lock.withLock { () -> SpeechAnalyzer? in
            guard t > forced + 1, t > _heard + 0.5, t <= _given else { return nil }
            forced = t
            return analyzer
        }
        if let a { Task { try? await a.finalize(through: CMTime(seconds: t, preferredTimescale: 16000)) } }
    }

    private static func context(_ hints: [String]) -> AnalysisContext {
        let c = AnalysisContext()
        c.contextualStrings = [.general: Array(hints.prefix(100))]
        return c
    }

    /// The languages it knows here (empty: this iPhone can't, or runs in the simulator).
    static func languages() async -> Set<String> {
        let a = SpeechTranscriber.isAvailable ? await SpeechTranscriber.supportedLocales : []
        let b = await DictationTranscriber.supportedLocales
        return Set((a + b).map { EarsLanguage.base($0.identifier(.bcp47)) })
    }

    /// Listens until `finish` (or the task is cancelled).
    func run() async throws {
        // SpeechTranscriber first (better with conversation and noise), the dictation model for the
        // languages it lacks (Russian, Arabic, Polish, Dutch…).
        let asked = Locale(identifier: EarsLanguage.locale(lang))
        if SpeechTranscriber.isAvailable, let loc = await SpeechTranscriber.supportedLocale(equivalentTo: asked), EarsLanguage.same(loc, lang) {
            let t = SpeechTranscriber(locale: loc, transcriptionOptions: [], reportingOptions: [], attributeOptions: [.audioTimeRange])
            try await listen(t, locale: loc) { for try await r in t.results where r.isFinal { self.take(r.text, r.range) } }
        } else if let loc = await DictationTranscriber.supportedLocale(equivalentTo: asked), EarsLanguage.same(loc, lang) {
            let t = DictationTranscriber(locale: loc, contentHints: [.farField], transcriptionOptions: [.punctuation], reportingOptions: [.frequentFinalization], attributeOptions: [.audioTimeRange])
            try await listen(t, locale: loc) { for try await r in t.results where r.isFinal { self.take(r.text, r.range) } }
        } else {
            throw EarsFailure(code: "language", message: "Apple’s speech recognition doesn’t know this language.")
        }
    }

    private func listen(_ module: any SpeechModule, locale: Locale, results: @escaping @Sendable () async throws -> Void) async throws {
        try await install(module, locale: locale)
        guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [module]) else {
            throw EarsFailure(code: "format", message: "Apple’s speech recognition isn’t ready. Try again in a moment.")
        }
        let converter = EarsFormat(to: format)
        let (input, cont) = AsyncStream<AnalyzerInput>.makeStream()
        let a = SpeechAnalyzer(modules: [module], options: .init(priority: .userInitiated, modelRetention: .lingering))
        let words = lock.withLock { () -> [String] in
            analyzer = a
            return hints
        }
        if !words.isEmpty { try? await a.setContext(Self.context(words)) }
        let reader = Task { try await results() }
        defer {
            cont.finish()
            reader.cancel()
            lock.withLock { analyzer = nil }
        }
        try await a.start(inputSequence: input)
        emit(.ready(locale: locale.identifier(.bcp47)))
        for await pcm in sound {
            if Task.isCancelled { break }
            if let b = converter.buffer(pcm) { cont.yield(AnalyzerInput(buffer: b)) }
        }
        cont.finish()
        if Task.isCancelled || given == 0 {
            await a.cancelAndFinishNow()
            if Task.isCancelled { throw CancellationError() }
            return
        }
        try await a.finalizeAndFinishThroughEndOfInput()
        try await reader.value
    }

    /// The language's speech files, downloaded from Apple the first time.
    private func install(_ module: any SpeechModule, locale: Locale) async throws {
        do {
            guard let request = try await AssetInventory.assetInstallationRequest(supporting: [module]) else { return }
            // An app may keep a few languages only: the ones not heard now make room.
            let kept = await AssetInventory.reservedLocales
            if kept.count >= AssetInventory.maximumReservedLocales {
                for l in kept where l.identifier(.bcp47) != locale.identifier(.bcp47) { _ = await AssetInventory.release(reservedLocale: l) }
            }
            emit(.loading(0))
            let watch = Task { [emit] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .milliseconds(700))
                    if !Task.isCancelled { emit(.loading(request.progress.fractionCompleted)) }
                }
            }
            defer { watch.cancel() }
            try await request.downloadAndInstall()
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw EarsFailure(code: "download", message: "The speech files for this language couldn’t be downloaded. Check the internet connection and the free space, then try again.", reason: error.localizedDescription)
        }
    }

    private func take(_ text: AttributedString, _ range: CMTimeRange) {
        var words: [EarsWord] = []
        for run in text.runs {
            let t = run.audioTimeRange ?? range
            let a = t.start.seconds.isFinite ? t.start.seconds : 0
            words.append(EarsWord(text: String(text[run.range].characters), start: a, end: max(a, t.end.seconds.isFinite ? t.end.seconds : a)))
        }
        let to = range.end.seconds.isFinite ? range.end.seconds : words.last?.end ?? 0
        lock.withLock { _heard = max(_heard, to) }
        emit(.words(words, to: to))
    }
}

/// 16 kHz mono 16-bit sound as the recognizer wants it.
final class EarsFormat {
    private let from = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true)!
    private let to: AVAudioFormat
    private let converter: AVAudioConverter?

    init(to: AVAudioFormat) {
        self.to = to
        converter = to == from ? nil : AVAudioConverter(from: from, to: to)
        converter?.primeMethod = .none
    }

    func buffer(_ pcm: [Int16]) -> AVAudioPCMBuffer? {
        guard !pcm.isEmpty, let b = AVAudioPCMBuffer(pcmFormat: from, frameCapacity: AVAudioFrameCount(pcm.count)) else { return nil }
        b.frameLength = AVAudioFrameCount(pcm.count)
        pcm.withUnsafeBufferPointer { b.int16ChannelData![0].update(from: $0.baseAddress!, count: pcm.count) }
        guard let converter else { return b }
        let cap = AVAudioFrameCount((Double(pcm.count) * to.sampleRate / from.sampleRate).rounded(.up)) + 32
        guard let out = AVAudioPCMBuffer(pcmFormat: to, frameCapacity: cap) else { return nil }
        var given = false
        converter.convert(to: out, error: nil) { _, status in
            status.pointee = given ? .noDataNow : .haveData
            given = true
            return b
        }
        return out.frameLength > 0 ? out : nil
    }
}

/// Subling's language codes ("es", "zh-TW", "pt-BR") and Apple's locales.
enum EarsLanguage {
    static let preferred: [String: String] = [
        "en": "en-US", "es": "es-ES", "pt": "pt-BR", "pt-br": "pt-BR", "pt-pt": "pt-PT", "fr": "fr-FR", "de": "de-DE", "it": "it-IT", "ja": "ja-JP",
        "ko": "ko-KR", "zh": "zh-CN", "zh-cn": "zh-CN", "zh-tw": "zh-TW", "yue": "yue-CN", "ru": "ru-RU", "ar": "ar-SA", "nl": "nl-NL", "tr": "tr-TR",
        "pl": "pl-PL", "sv": "sv-SE", "uk": "uk-UA", "vi": "vi-VN", "th": "th-TH", "id": "id-ID", "hi": "hi-IN", "no": "nb-NO", "nb": "nb-NO",
        "da": "da-DK", "fi": "fi-FI", "el": "el-GR", "he": "he-IL", "iw": "he-IL", "cs": "cs-CZ", "ro": "ro-RO", "hu": "hu-HU", "sk": "sk-SK",
        "hr": "hr-HR", "ca": "ca-ES", "ms": "ms-MY",
    ]
    static func locale(_ lang: String) -> String {
        let l = lang.replacingOccurrences(of: "_", with: "-")
        return preferred[l.lowercased()] ?? l
    }
    static func base(_ tag: String) -> String { String(tag.lowercased().split(separator: "-").first ?? "") }
    /// The recognizer answers with the nearest locale it has: not one of another language.
    static func same(_ loc: Locale, _ lang: String) -> Bool { base(loc.identifier(.bcp47)) == base(locale(lang)) }
}
