import AppKit

/// Words to expect in what is being listened to: the game, its terms, the people (docs/MADE-SUBTITLES.md).
///
/// Apple's dictation model takes them as they are (AnalysisContext). Its better model, SpeechTranscriber,
/// accepts them and changes nothing (the same words to the letter, with and without), so its words are
/// compared with the hints here: a word that isn't one in the language ("scalan"), or that the
/// recognizer was unsure of, becomes the hint it sounds like ("Skyline"). Everything else stays.
struct EarsHints: Equatable {
    static let most = 100

    let words: [String]
    private let keys: [(hint: String, key: [Character], parts: Int)]
    private let own: Set<String>

    init(_ list: Any?) {
        var out: [String] = []
        var seen = Set<String>()
        for case let raw as String in (list as? [Any] ?? []).prefix(400) {
            let s = raw.prefix(200).unicodeScalars.map { CharacterSet.controlCharacters.contains($0) || CharacterSet.whitespacesAndNewlines.contains($0) ? " " : String($0) }.joined()
                .split(separator: " ").joined(separator: " ")
            guard (2...40).contains(s.count), !s.contains("://"), s.contains(where: \.isLetter), s.split(separator: " ").count <= 4, seen.insert(s.lowercased()).inserted else { continue }
            out.append(s)
            if out.count == Self.most { break }
        }
        words = out
        keys = out.compactMap { h in
            let k = Self.key(h)
            return k.count >= 4 ? (h, k, h.split(separator: " ").count) : nil
        }
        own = Set(out.flatMap { $0.split(separator: " ").map { Self.plain(String($0)) } })
    }

    static func == (a: EarsHints, b: EarsHints) -> Bool { a.words == b.words }

    struct Word: Equatable {
        var text: String
        var start: Double
        var end: Double
        /// How sure the recognizer is, 0 to 1.
        var sure: Double = 1
    }

    /// known: is this a word in the language? (nil: can't tell, so only unsure words are compared)
    func fix(_ words: [Word], known: (String) -> Bool?) -> [Word] {
        guard !keys.isEmpty else { return words }
        var out: [Word] = []
        var i = 0
        while i < words.count {
            if let (n, hint) = match(words, at: i, known: known) {
                let a = words[i], b = words[i + n - 1]
                let lead = a.text.prefix { !$0.isLetter && !$0.isNumber }
                let tail = String(b.text.reversed().prefix { !$0.isLetter && !$0.isNumber }.reversed())
                out.append(Word(text: lead + hint + tail, start: a.start, end: b.end, sure: a.sure))
                i += n
            } else {
                out.append(words[i])
                i += 1
            }
        }
        return out
    }

    private func match(_ w: [Word], at i: Int, known: (String) -> Bool?) -> (Int, String)? {
        var best: (n: Int, hint: String, like: Double)?
        for n in 1...3 where i + n <= w.count {
            let run = w[i..<(i + n)]
            let plain = run.map { Self.plain($0.text) }
            // A word of a hint is right already; a sentence doesn't end inside one.
            if plain.contains(where: { $0.isEmpty || own.contains($0) }) { break }
            if n > 1, w[i + n - 2].text.contains(where: { ".,!?…;:".contains($0) }) { break }
            let odd = run.contains { known(Self.bare($0.text)) == false }
            let unsure = run.map(\.sure).min() ?? 1
            // (known words need to be doubted by the recognizer itself, and sound almost the same)
            var need = odd ? (n == 1 ? 0.66 : 0.72) : unsure < 0.6 ? 0.85 : 2
            if need > 1 { continue }
            if n > 1, plain.joined().count < 7 { need = max(need, 0.85) }
            let key = Self.key(plain.joined())
            // (two or three short words say little: "de bo" isn't "demo", "au ski" is "Oski")
            guard key.count >= (n == 1 || need > 0.75 ? 4 : 6) else { continue }
            for (hint, k, parts) in keys where n <= parts + 1 && key[0] == k[0] && abs(key.count - k.count) <= 3 {
                let like = 1 - Double(Self.distance(key, k)) / Double(max(key.count, k.count))
                if like >= need, like > (best?.like ?? 0) { best = (n, hint, like) }
            }
        }
        return best.map { ($0.n, $0.hint) }
    }

    /// "Démoli," → "démoli": as a spelling checker wants it
    static func bare(_ s: String) -> String { s.trimmingCharacters(in: .alphanumerics.inverted).lowercased() }

    /// "L'Étoile," → "letoile"
    static func plain(_ s: String) -> String {
        String(s.folding(options: [.diacriticInsensitive, .caseInsensitive, .widthInsensitive], locale: nil).lowercased().filter { $0.isLetter || $0.isNumber })
    }

    /// Roughly how it sounds, so that spellings of one sound look alike. Latin letters only.
    static func key(_ s: String) -> [Character] {
        var t = plain(s)
        guard t.allSatisfy(\.isASCII) else { return [] }
        for (a, b) in [("eau", "o"), ("au", "o"), ("oo", "u"), ("ou", "u"), ("ph", "f"), ("qu", "k"), ("ck", "k"), ("ce", "se"), ("ci", "si"), ("cy", "si"), ("c", "k"), ("q", "k"), ("x", "ks"), ("z", "s"), ("y", "i"), ("w", "v")] {
            t = t.replacingOccurrences(of: a, with: b)
        }
        var out: [Character] = []
        for (n, c) in t.enumerated() where c != out.last && !(c == "h" && n > 0) { out.append(c) }
        if out.count > 3, out.last == "e" { out.removeLast() }
        return out
    }

    static func distance(_ a: [Character], _ b: [Character]) -> Int {
        var d = Array(0...b.count)
        for i in a.indices {
            var last = d[0]
            d[0] = i + 1
            for j in b.indices {
                let was = d[j + 1]
                d[j + 1] = min(was + 1, d[j] + 1, last + (a[i] == b[j] ? 0 : 1))
                last = was
            }
        }
        return d[b.count]
    }
}

/// Is this a word? macOS's spelling checker, which belongs to the main thread: asked there, remembered
/// here, and not waited for when the main thread is busy (a dialog is open, say).
final class EarsSpelling: @unchecked Sendable {
    private let lang: String
    private let lock = NSLock()
    private var answers: [String: Bool] = [:]

    init(_ lang: String) { self.lang = EarsLang.base(EarsLang.locale(lang)) }

    /// nil: it doesn't know the language, or hasn't answered yet.
    func knows(_ word: String) -> Bool? { lock.withLock { answers[word] } }

    func look(up words: [String]) async {
        let new = lock.withLock { Set(words).filter { !$0.isEmpty && answers[$0] == nil } }
        guard !new.isEmpty else { return }
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            let once = Once { done.resume() }
            DispatchQueue.main.async {
                MainActor.assumeIsolated { self.check(new) }
                once.run()
            }
            DispatchQueue.global().asyncAfter(deadline: .now() + 0.2) { once.run() }
        }
    }

    @MainActor private func check(_ words: Set<String>) {
        let c = NSSpellChecker.shared
        guard let l = c.availableLanguages.first(where: { EarsLang.base($0.replacingOccurrences(of: "_", with: "-")) == lang }) else { return }
        for w in words {
            let ok = c.checkSpelling(of: w, startingAt: 0, language: l, wrap: false, inSpellDocumentWithTag: 0, wordCount: nil).location == NSNotFound
            lock.withLock {
                if answers.count > 8000 { answers.removeAll() } // (hours of live video)
                answers[w] = ok
            }
        }
    }

    private final class Once: @unchecked Sendable {
        private let lock = NSLock()
        private var work: (() -> Void)?
        init(_ w: @escaping () -> Void) { work = w }
        func run() {
            let w = lock.withLock {
                defer { work = nil }
                return work
            }
            w?()
        }
    }
}
