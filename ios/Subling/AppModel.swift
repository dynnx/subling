import Foundation
import Observation
import SwiftUI

/// What the native screens (Words, Bookmarks, Settings) show, read straight from the extension's
/// storage in the app (`SublingRuntime.store`) — the same storage the Watch browser and the engine
/// use, so a word marked in a video shows up here at once, and the other way round.
///
/// Reads come from the store; every change goes through the engine (the extension's background),
/// which keeps word times, bookmark tombstones and settings the way sync expects them, and syncs
/// with the gist (src/bg/sync.js) on its own schedule.
@MainActor
@Observable
final class AppModel {
    /// The words, settings and bookmarks in the sync document's shape (docs/SYNC.md).
    private(set) var doc = SyncDocument()
    private(set) var pendingCards = 0
    /// Subling cards due now in the learning language (the Cards tab badge).
    private(set) var cardsDue = 0
    /// Words met in subtitles, per language (storage.local seen:<lang>, written by bg seen.add).
    private(set) var seen: [String: [String: SeenWord]] = [:]

    struct SeenWord: Identifiable, Equatable, Sendable {
        let key: String
        let spelling: String
        let count: Int
        var example: String = ""
        var id: String { key }
    }
    @ObservationIgnored private var dueTask: Task<Void, Never>?
    private(set) var isSyncing = false
    private(set) var lastResult: String?
    private(set) var actionError: String?
    private(set) var isDemo = false

    // sync connection (storage.local syncConfig / syncState, written by src/bg/sync.js)
    private(set) var connected = false
    private(set) var account: String?
    private(set) var gistId: String?
    private(set) var gistURL: URL?
    private(set) var lastSync: Date?
    private(set) var lastError: String?
    /// GitHub no longer takes the token: only signing in again helps.
    private(set) var signinAgain = false

    @ObservationIgnored private let runtime = SublingRuntime.shared
    @ObservationIgnored private var pending: Set<String> = []
    @ObservationIgnored private var refreshTask: Task<Void, Never>?

    /// The first-day welcome (language, level, a reminder) is showing. Only on a fresh install.
    var needsFirstRun = false

    init() {
        if LaunchOptions.demo {
            loadDemo()
            needsFirstRun = LaunchOptions.args.contains("-firstRun")
            return
        }
        reloadAll()
        runtime.store.observers.append { [weak self] area, keys in self?.changed(area, keys) }
        needsFirstRun = Self.isFreshInstall(runtime.store)
    }

    /// Nothing of anyone's here yet: no settings, words, cards, videos or sync. Asked once; an
    /// existing install (or one restored from a backup) is marked as welcomed at once.
    private static func isFreshInstall(_ store: StorageStore) -> Bool {
        let key = "welcomed"
        if LaunchOptions.args.contains("-firstRun") { return true }
        guard !UserDefaults.standard.bool(forKey: key) else { return false }
        // UI tests and links that open a tab go straight there.
        if LaunchOptions.value("-tab") != nil || LaunchOptions.value("-open") != nil || store.loadPending {
            return false
        }
        let mine = ["w:", "wt:", "seen:", "deck", "activity", "recent", "history", "bookmarks", "syncConfig", "syncState"]
        let used = !store.keys("sync").isEmpty || store.keys("local").contains { k in mine.contains { k.hasPrefix($0) } }
        if used { UserDefaults.standard.set(true, forKey: key) }
        return !used
    }

    /// The welcome is done (or skipped): it doesn't come back.
    func finishFirstRun() {
        needsFirstRun = false
        if !isDemo { UserDefaults.standard.set(true, forKey: "welcomed") }
    }

    /// Fixed sample data for screenshots and previews (launch argument `-demo`).
    private func loadDemo() {
        isDemo = true
        newWordCounts = [:]
        doc = DemoData.document()
        connected = true
        account = "subling-user"
        gistId = "4f1c2a9e0b7d"
        lastSync = Date().addingTimeInterval(-120)
        pendingCards = 2
        cardsDue = DemoData.cards.due
        seen = ["es": Dictionary(uniqueKeysWithValues: [("cuchara", 3, "Pásame la cuchara, por favor."), ("gato", 9, "El gato duerme en el sofá."), ("entonces", 14, "Entonces, ¿qué hacemos ahora?"), ("bueno", 21, "Bueno, ya veremos."), ("vale", 11, "Vale, nos vemos mañana."), ("todavía", 7, "Todavía no lo sé."), ("pues", 17, "Pues no sé qué decirte."), ("hacer", 12, "¿Qué vas a hacer hoy?")].map { ($0.0, SeenWord(key: $0.0, spelling: $0.0, count: $0.1, example: $0.2)) })]
    }

    // MARK: reading the store

    private func changed(_ area: String, _ keys: Set<String>) {
        for k in keys { pending.insert(area + "|" + k) }
        // Many keys change together (a sync, a word click writes w: and wt:): rebuild once.
        refreshTask?.cancel()
        refreshTask = Task { [weak self] in
            await Task.yield()
            guard let self, !Task.isCancelled else { return }
            let p = self.pending
            self.pending = []
            self.apply(p)
        }
    }

    private func apply(_ keys: Set<String>) {
        if keys.contains(where: { $0.hasPrefix("local|w:") || $0.hasPrefix("local|wt:") }) { reloadWords() }
        if keys.contains("local|bookmarks") { reloadBookmarks() }
        if keys.contains(where: { $0.hasPrefix("local|seen:") }) { reloadSeen() }
        if keys.contains("local|ankiQueue") { reloadCards() }
        if keys.contains("local|deck") || keys.contains("sync|settings") { reloadDue() }
        if keys.contains("local|syncConfig") || keys.contains("local|syncState") { reloadSync() }
        if keys.contains("sync|settings") { reloadSettings() }
    }

    private func reloadAll() {
        reloadWords()
        reloadBookmarks()
        reloadSettings()
        reloadCards()
        reloadSync()
        reloadDue()
        reloadSeen()
    }

    private func reloadSeen() {
        var out: [String: [String: SeenWord]] = [:]
        for k in runtime.store.keys("local") where k.hasPrefix("seen:") {
            let lang = String(k.dropFirst(5))
            var m: [String: SeenWord] = [:]
            for (w, v) in runtime.store.value("local", k)?.objectValue ?? [:] {
                guard let arr = v.arrayValue, let n = arr.first?.int64Value else { continue }
                m[w] = SeenWord(key: w, spelling: arr.count > 1 ? (arr[1].stringValue ?? w) : w, count: Int(n), example: arr.count > 2 ? (arr[2].stringValue ?? "") : "")
            }
            if !m.isEmpty { out[lang] = m }
        }
        seen = out
    }

    /// The words met most often (at least twice) that are not known or ignored yet: what to learn next.
    func learnNext(in lang: String, limit: Int = 10) -> [SeenWord] {
        let statuses = doc.words[lang] ?? [:]
        return (seen[lang] ?? [:]).values
            .filter { $0.count >= 2 && ![2, 3].contains(statuses[$0.key]?.status ?? 0) }
            .sorted { $0.count != $1.count ? $0.count > $1.count : $0.key < $1.key }
            .prefix(limit)
            .map { $0 }
    }

    /// A line the word was met in, if any.
    func example(_ word: String, in lang: String) -> String { seen[lang]?[word]?.example ?? "" }

    private func reloadWords() {
        let store = runtime.store
        var words: [String: [String: WordEntry]] = [:]
        let keys = store.keys("local")
        var langs = Set<String>()
        for k in keys {
            if k.hasPrefix("w:") { langs.insert(String(k.dropFirst(2))) } else if k.hasPrefix("wt:") { langs.insert(String(k.dropFirst(3))) }
        }
        for lang in langs {
            let status = store.value("local", "w:" + lang)?.objectValue ?? [:]
            let times = store.value("local", "wt:" + lang)?.objectValue ?? [:]
            var list: [String: WordEntry] = [:]
            for (w, t) in times { list[w] = WordEntry(status: 0, ts: t.int64Value ?? 0) }
            for (w, s) in status {
                let st = Int(s.int64Value ?? 0)
                list[w] = WordEntry(status: (0...3).contains(st) ? st : 0, ts: times[w]?.int64Value ?? 0)
            }
            if !list.isEmpty { words[lang] = list }
        }
        doc.words = words
    }

    private func reloadBookmarks() {
        doc.bookmarks = runtime.store.value("local", "bookmarks")?.objectValue ?? [:]
    }

    private func reloadSettings() {
        doc.settings = runtime.store.value("sync", "settings")?.objectValue ?? [:]
    }

    private func reloadCards() {
        pendingCards = runtime.store.value("local", "ankiQueue")?.arrayValue?.count ?? 0
    }

    /// Asks the engine (bg/cards.js) how many cards are due; the schedule lives in JavaScript.
    func reloadDue() {
        guard !isDemo else { return }
        dueTask?.cancel()
        dueTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(300))
            guard let self, !Task.isCancelled else { return }
            let q = try? await self.runtime.send(["type": "cards.queue", "lang": self.targetLang])
            guard !Task.isCancelled else { return }
            self.cardsDue = Int(q?["counts"]?["due"]?.int64Value ?? 0)
        }
    }

    private func reloadSync() {
        let cfg = runtime.store.value("local", "syncConfig")
        let st = runtime.store.value("local", "syncState")
        let token = cfg?["token"]?.stringValue ?? ""
        connected = !token.isEmpty
        account = cfg?["login"]?.stringValue
        gistId = cfg?["gistId"]?.stringValue
        gistURL = (st?["gistUrl"]?.stringValue).flatMap(URL.init(string:)) ?? gistId.flatMap { URL(string: "https://gist.github.com/\($0)") }
        let last = st?["lastSync"]?.doubleValue ?? 0
        lastSync = last > 0 ? Date(timeIntervalSince1970: last / 1000) : nil
        lastError = connected ? st?["lastError"]?.stringValue : nil
        signinAgain = connected && st?["signinAgain"]?.boolValue == true
    }

    // MARK: words

    struct LanguageSummary: Identifiable, Hashable {
        let code: String
        var learning = 0, known = 0, ignored = 0, reset = 0
        var id: String { code }
        var total: Int { learning + known + ignored }
    }

    var languages: [LanguageSummary] {
        doc.words.map { lang, list in
            var s = LanguageSummary(code: lang)
            for e in list.values {
                switch e.status {
                case 1: s.learning += 1
                case 2: s.known += 1
                case 3: s.ignored += 1
                default: s.reset += 1
                }
            }
            return s
        }
        .filter { $0.total + $0.reset > 0 }
        .sorted { a, b in
            if a.code == targetLang { return true }
            if b.code == targetLang { return false }
            return a.total != b.total ? a.total > b.total : a.code < b.code
        }
    }

    func words(in lang: String) -> [String: WordEntry] { doc.words[lang] ?? [:] }

    func setStatus(_ status: WordStatus, words: [String], in lang: String) {
        guard !words.isEmpty else { return }
        // Shown at once; the engine's write (with its own times) replaces it a moment later.
        let ts = Int64(Date().timeIntervalSince1970 * 1000)
        for w in words { doc.setStatus(status.rawValue, of: w, in: lang, at: ts) }
        guard !isDemo else { return }
        perform(["type": "words.set", "lang": lang, "words": words, "status": status.rawValue])
    }

    /// Words being turned into cards right now (To Learn Next shows a spinner on them).
    private(set) var makingCards: Set<String> = []

    /// Makes a review card from a word met in videos: the word and its line, both translated, then
    /// marks it Learning. Same as Make cards on the browser's words page (src/library/library.js).
    /// False when it couldn't be saved (`actionError` says why).
    @discardableResult
    func makeCard(_ w: SeenWord, in lang: String) async -> Bool {
        await saveCard(w, in: lang) != nil
    }

    /// What `makeCard` did, so it can be undone: the card's id ("" when there is none to remove,
    /// such as a card that was already there before), or nil when it couldn't be saved.
    func saveCard(_ w: SeenWord, in lang: String) async -> String? {
        let markLearning = doc.settings["markLearningOnAdd"]?.boolValue ?? true
        guard !isDemo else {
            if markLearning { setStatus(.learning, words: [w.key], in: lang) }
            return ""
        }
        guard !makingCards.contains(w.key) else { return "" }
        let hadCard = hasCard(w.spelling, in: lang)
        makingCards.insert(w.key)
        defer { makingCards.remove(w.key) }
        let tl = nativeLang
        let wordTranslation = await translate(w.spelling, from: lang, to: tl)
        let sentenceTranslation = w.example.isEmpty ? "" : await translate(w.example, from: lang, to: tl)
        let byLang = ankiDeck(for: lang).trimmingCharacters(in: .whitespaces)
        let fallback = defaultDeck.trimmingCharacters(in: .whitespaces)
        let deck = !byLang.isEmpty ? byLang : (fallback.isEmpty ? "Subling" : fallback)
        let note: [String: Any] = [
            "word": w.spelling,
            "sentence": w.example.isEmpty ? w.spelling : w.example,
            "wordTranslation": wordTranslation,
            "sentenceTranslation": sentenceTranslation,
            "lang": lang,
            "deck": deck,
            "title": "To learn next",
        ]
        let id: String
        do {
            let r = try await runtime.send(["type": "anki.add", "note": note])
            id = hadCard ? "" : (r?["cardId"]?.stringValue ?? "")
        } catch {
            actionError = Friendly.message(error)
            return nil
        }
        if markLearning { setStatus(.learning, words: [w.key], in: lang) }
        return id
    }

    /// A card for this word is in the deck already (not one removed).
    func hasCard(_ word: String, in lang: String) -> Bool {
        guard let deck = runtime.store.value("local", "deck")?.objectValue else { return false }
        let w = word.lowercased()
        return deck.values.contains { c in
            c["deleted"]?.boolValue != true && c["lang"]?.stringValue == lang && c["word"]?.stringValue?.lowercased() == w
        }
    }

    /// Takes back a card made a moment ago and puts the word's status back (New Words' Undo).
    func undoCard(id: String, word: String, status: Int, time: Int64?, in lang: String) async {
        if !id.isEmpty { _ = try? await runtime.send(["type": "cards.remove", "id": id]) }
        restoreWord(word, status: status, time: time, in: lang)
    }

    /// Puts a word's status back as it was, time included (Undo).
    func restoreWord(_ word: String, status: Int, time: Int64?, in lang: String, undoKnown: Bool = false) {
        doc.setStatus(status, of: word, in: lang, at: time ?? 0)
        guard !isDemo else { return }
        var m: [String: Any] = ["type": "words.restore", "lang": lang, "word": word, "status": status, "undoKnown": undoKnown]
        if let time { m["time"] = time }
        perform(m)
    }

    // MARK: new words a day (Home's first step)

    /// New words gone through today on this iPhone, by language: "2026-12-15|es" → 5.
    private var newWordCounts = UserDefaults.standard.dictionary(forKey: "newWords") as? [String: Int] ?? [:]

    /// Today's new words: words marked Learning or Known today (the words' own change times, which
    /// sync, so a computer or another phone counts too), or this iPhone's own count when higher.
    func newWordsToday(in lang: String) -> Int {
        let start = Int64(Calendar.current.startOfDay(for: .now).timeIntervalSince1970 * 1000)
        let synced = words(in: lang).values.reduce(0) { n, e in
            n + ((e.status == WordStatus.learning.rawValue || e.status == WordStatus.known.rawValue) && e.ts >= start ? 1 : 0)
        }
        return max(newWordCounts["\(Day.key(.now))|\(lang)"] ?? 0, synced)
    }

    func countNewWord(in lang: String, by n: Int = 1) {
        let day = Day.key(.now)
        // Only today matters.
        newWordCounts = newWordCounts.filter { $0.key.hasPrefix(day) }
        newWordCounts["\(day)|\(lang)", default: 0] = max(0, newWordCounts["\(day)|\(lang)", default: 0] + n)
        if !isDemo { UserDefaults.standard.set(newWordCounts, forKey: "newWords") }
    }

    func translate(_ text: String, from sl: String, to tl: String) async -> String {
        guard !text.isEmpty, let r = try? await runtime.send(["type": "translate", "text": text, "sl": sl, "tl": tl]) else { return "" }
        return r["text"]?.stringValue ?? ""
    }

    /// Adds a word typed in the app. Returns the normalised form, or nil if nothing is left of it.
    @discardableResult
    func addWord(_ raw: String, lang: String, status: WordStatus) -> String? {
        let w = WordNormalizer.normalize(raw, lang: lang)
        guard !w.isEmpty else { return nil }
        setStatus(status, words: [w], in: lang)
        return w
    }

    // MARK: bookmarks

    struct VideoGroup: Identifiable, Hashable {
        let key: String
        let title: String
        let site: String
        let items: [Bookmark]
        var id: String { key }
        var newest: Int64 { items.map(\.ts).max() ?? 0 }
    }

    /// Bookmarks grouped by video, the video saved to most recently first; lines in play order.
    var bookmarkGroups: [VideoGroup] {
        Dictionary(grouping: doc.liveBookmarks, by: \.key).map { key, list in
            let items = list.sorted { $0.time != $1.time ? $0.time < $1.time : $0.id < $1.id }
            let named = list.filter { !$0.title.isEmpty }.max { $0.ts < $1.ts }
            return VideoGroup(key: key, title: named?.title ?? "", site: list.first?.site ?? "", items: items)
        }
        .sorted { $0.newest != $1.newest ? $0.newest > $1.newest : $0.key < $1.key }
    }

    var bookmarkCount: Int { doc.liveBookmarks.count }

    func removeBookmarks(_ ids: [String]) {
        let ts = Int64(Date().timeIntervalSince1970 * 1000)
        for id in ids { doc.removeBookmark(id, at: ts) }
        guard !isDemo else { return }
        for id in ids { perform(["type": "bookmarks.remove", "id": id]) }
    }

    /// Plays the video from the saved line in Watch (the extension seeks there once the player is ready).
    func open(_ b: Bookmark) {
        guard !isDemo else { return }
        perform(["type": "bookmarks.open", "id": b.id])
    }

    // MARK: settings (the extension's own; synced to the browsers when sync is on)

    var targetLang: String { doc.settings["targetLang"]?.stringValue ?? "es" }
    var nativeLang: String { doc.settings["nativeLang"]?.stringValue ?? Self.deviceLanguage }

    /// Like `guessNative()` in src/shared/settings.js.
    static var deviceLanguage: String {
        let code = Locale.current.language.languageCode?.identifier ?? "en"
        return code == "es" ? "en" : code
    }

    func setting(_ key: String) -> JSONValue? { doc.settings[key] }

    /// Minutes of watching a day to aim for, 0 for none (settings.goalMinutes).
    var goalMinutes: Int { max(0, Int(doc.settings["goalMinutes"]?.doubleValue ?? 15)) }

    /// The goals to pick from; one set elsewhere to another number stays in the list.
    static func goals(with current: Int) -> [Int] { Set([0, 5, 10, 15, 20, 30, 45, 60, 90, 120, current]).sorted() }

    func string(_ key: String, default def: String) -> String { doc.settings[key]?.stringValue ?? def }

    func setTargetLang(_ code: String) async {
        guard code != targetLang || doc.settings["targetLang"] == nil else { return }
        await updateSettings { $0["targetLang"] = .string(code) }
    }

    func setNativeLang(_ code: String) async {
        guard code != nativeLang || doc.settings["nativeLang"] == nil else { return }
        await updateSettings { $0["nativeLang"] = .string(code) }
    }

    func set(_ key: String, _ value: JSONValue) async {
        await updateSettings { $0[key] = value }
    }

    /// Changes settings through the engine (`SL.setSettings`), which also tells open videos and pages.
    func updateSettings(_ change: @escaping (inout [String: JSONValue]) -> Void) async {
        var s = doc.settings
        change(&s)
        var patch: [String: Any] = [:]
        for (k, v) in s where doc.settings[k] != v {
            if let d = try? v.data(), let any = try? JSONSerialization.jsonObject(with: d, options: [.fragmentsAllowed]) { patch[k] = any }
        }
        guard !patch.isEmpty else { return }
        doc.settings = s
        guard !isDemo else { return }
        await performNow(["type": "app.settings.set", "patch": patch])
    }

    /// Languages that have words, for the stars in the language picker.
    var languagesWithWords: Set<String> {
        Set(doc.words.compactMap { lang, list in list.values.contains { $0.status != 0 } ? lang : nil })
    }

    // MARK: word level (settings.knownLevel, src/shared/settings.js)

    /// How many of a language's most common words count as known at each level (0 = none):
    /// `SL.WORD_LEVELS`.
    static let wordLevels = [0, 250, 1000, 2500, 5000, 10000]

    /// The word level picked for a language, 0 (off) to 5.
    func knownLevel(_ lang: String) -> Int {
        let v = doc.settings["knownLevel"]?[lang]?.doubleValue ?? 0
        return max(0, min(Self.wordLevels.count - 1, Int(v.rounded())))
    }

    /// Picks the word level: its most common words count as known, nothing is marked. Same as the
    /// browser's Words page and the popup's My level.
    func setKnownLevel(_ level: Int, for lang: String) async {
        await updateSettings { s in
            var map = s["knownLevel"]?.objectValue ?? [:]
            if level > 0 { map[lang] = .number(Double(level)) } else { map.removeValue(forKey: lang) }
            s["knownLevel"] = .object(map)
        }
    }

    func ankiDeck(for lang: String) -> String {
        doc.settings["ankiDeckByLang"]?[lang]?.stringValue ?? ""
    }

    var defaultDeck: String { doc.settings["ankiDeck"]?.stringValue ?? "Subling" }

    // MARK: sync (src/bg/sync.js in the engine; docs/SYNC.md)

    func connect(token raw: String) async {
        let token = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty, !isDemo else { return }
        isSyncing = true
        defer { isSyncing = false }
        do {
            let r = try await runtime.send(["type": "sync.config.set", "token": token])
            actionError = nil
            lastResult = Self.describe(r)
        } catch {
            actionError = Friendly.message(error)
        }
        reloadSync()
    }

    // MARK: Sign in with GitHub (GitHub's device flow, run by sync.js in the engine)

    struct GitHubSignin: Equatable {
        let id: String
        let code: String
        let url: URL
        var interval: Double
    }

    /// The code on screen while GitHub waits for the person to approve Subling, or nil.
    private(set) var signin: GitHubSignin?
    private var signinTask: Task<Void, Never>?

    func startGitHubSignin() async {
        guard !isDemo else { return }
        cancelGitHubSignin()
        do {
            let r = try await runtime.send(["type": "sync.signin.start"])
            guard let id = r?["id"]?.stringValue, let code = r?["code"]?.stringValue,
                  let url = URL(string: r?["url"]?.stringValue ?? ""), url.scheme == "https", url.host == "github.com"
            else { throw SublingRuntime.RuntimeError.noAnswer }
            actionError = nil
            signin = GitHubSignin(id: id, code: code, url: url, interval: max(5, r?["interval"]?.doubleValue ?? 5))
            signinTask = Task { await pollSignin(id) }
        } catch {
            actionError = Friendly.message(error)
        }
    }

    func cancelGitHubSignin() {
        signinTask?.cancel()
        signinTask = nil
        if let s = signin { perform(["type": "sync.signin.cancel", "id": s.id]) }
        signin = nil
    }

    /// Asks the engine every few seconds (as GitHub allows) until the code is approved, refused or expired.
    private func pollSignin(_ id: String) async {
        while let s = signin, s.id == id {
            try? await Task.sleep(for: .seconds(s.interval))
            guard !Task.isCancelled, signin?.id == id else { return }
            do {
                let r = try await runtime.send(["type": "sync.signin.poll", "id": id])
                guard signin?.id == id else { return }
                if r?["done"]?.boolValue == true {
                    signin = nil
                    actionError = nil
                    lastResult = Self.describe(r)
                    reloadSync()
                    return
                }
                if let i = r?["interval"]?.doubleValue { signin?.interval = max(5, i) }
            } catch {
                guard signin?.id == id else { return }
                signin = nil
                actionError = Friendly.message(error)
                reloadSync()
                return
            }
        }
    }

    func disconnect() {
        guard !isDemo else { return }
        perform(["type": "sync.disconnect"])
        lastResult = nil
    }

    func sync() async {
        if isDemo {
            isSyncing = true
            try? await Task.sleep(for: .seconds(0.8))
            isSyncing = false
            lastSync = Date()
            return
        }
        guard connected, !isSyncing else { return }
        isSyncing = true
        defer { isSyncing = false }
        do {
            let r = try await runtime.send(["type": "sync.now"])
            actionError = nil
            lastResult = Self.describe(r)
        } catch {
            actionError = nil // sync.js keeps the error in syncState (shown as lastError)
        }
        reloadSync()
    }

    /// Back in the app after a while: pull what the browsers changed.
    func syncIfStale() {
        guard connected, !isDemo, !isSyncing else { return }
        if let last = lastSync, Date().timeIntervalSince(last) < 120 { return }
        Task { await sync() }
    }

    private static func describe(_ r: JSONValue?) -> String {
        let words = Int(r?["pulled"]?.int64Value ?? 0)
        let sent = Int(r?["pushed"]?.int64Value ?? 0)
        switch (words, sent) {
        case (0, 0): return String(localized: "Everything is up to date.")
        case (_, 0): return String(localized: "\(words) words updated on this iPhone.")
        case (0, _): return String(localized: "\(sent) words sent.")
        default: return String(localized: "\(words) words updated here, \(sent) sent.")
        }
    }

    // MARK: engine calls

    /// Writes go to the engine one after another, in the order they were made (Undo right after
    /// an answer must not overtake it).
    @ObservationIgnored private var writes: Task<Void, Never>?

    private func perform(_ message: [String: Any]) {
        let before = writes
        writes = Task {
            await before?.value
            await performNow(message)
        }
    }

    private func performNow(_ message: [String: Any]) async {
        do {
            try await runtime.send(message)
        } catch {
            actionError = Friendly.message(error)
        }
    }

    func clearActionError() { actionError = nil }
}
