import Foundation
import Observation
import SwiftUI

/// The app's state: its copy of the sync document, the sync connection, and sync itself.
@MainActor
@Observable
final class AppModel {
    private(set) var doc = SyncDocument()
    private(set) var isSyncing = false
    private(set) var lastSync: Date?
    private(set) var lastError: String?
    private(set) var lastResult: String?
    private(set) var account: String?
    private(set) var connected = false
    private(set) var gistId: String?

    private(set) var isDemo = false
    private var pendingSync: Task<Void, Never>?
    private var resyncNeeded = false
    private let fileURL = SharedConfig.containerURL.appendingPathComponent("subling-sync.json")
    private let defaults = SharedConfig.defaults

    init() {
        if let data = try? Data(contentsOf: fileURL), let d = try? SyncDocument(data: data) { doc = d }
        connected = SharedConfig.token() != nil
        gistId = SharedConfig.gistId
        account = defaults.string(forKey: "account")
        lastSync = defaults.object(forKey: "lastSync") as? Date
        lastError = defaults.string(forKey: "lastError")
    }

    /// Fixed sample data for screenshots and previews (launch argument `-demo`).
    func loadDemo() {
        isDemo = true
        doc = DemoData.document()
        connected = true
        account = "subling-user"
        gistId = "4f1c2a9e0b7d"
        lastSync = Date().addingTimeInterval(-120)
        lastError = nil
    }

    private func save() {
        guard !isDemo else { return }
        do { try doc.data().write(to: fileURL, options: .atomic) } catch { }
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
        let ts = SyncMerge.now()
        for w in words { doc.setStatus(status.rawValue, of: w, in: lang, at: ts) }
        doc.updated = ts
        save()
        scheduleSync()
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
        let ts = SyncMerge.now()
        for id in ids { doc.removeBookmark(id, at: ts) }
        doc.updated = ts
        save()
        scheduleSync()
    }

    /// Opens the video at the bookmarked line in Safari, and tells the Safari extension where to
    /// jump once the player is ready (for sites that ignore `t=`), for two minutes.
    func open(_ b: Bookmark, with openURL: OpenURLAction) {
        SharedConfig.pendingJump = .init(key: b.key, time: b.time, at: Date())
        openURL(b.openURL)
    }

    // MARK: settings (shared with the extension)

    /// The app never writes settings on its own (that would replace the browsers' settings): only
    /// when the person picks a language or a deck here, with a fresh `_ts`. When sync is on but no
    /// settings came from a browser yet, it syncs first so the change lands on top of theirs.
    var targetLang: String { doc.settings["targetLang"]?.stringValue ?? "es" }
    var nativeLang: String { doc.settings["nativeLang"]?.stringValue ?? "en" }

    func setting(_ key: String) -> JSONValue? { doc.settings[key] }

    func setTargetLang(_ code: String) async {
        guard code != targetLang || doc.settings["targetLang"] == nil else { return }
        await updateSettings { $0["targetLang"] = .string(code) }
    }

    func setNativeLang(_ code: String) async {
        guard code != nativeLang || doc.settings["nativeLang"] == nil else { return }
        await updateSettings { $0["nativeLang"] = .string(code) }
    }

    func updateSettings(_ change: @escaping (inout [String: JSONValue]) -> Void) async {
        if doc.settings.isEmpty && connected && lastSync == nil { await sync() }
        var s = doc.settings
        change(&s)
        s["_ts"] = .number(Double(max(SyncMerge.now(), doc.settingsTs + 1)))
        doc.settings = s
        doc.updated = SyncMerge.now()
        save()
        scheduleSync(after: 1)
    }

    /// Languages that have words, for the stars in the language picker.
    var languagesWithWords: Set<String> {
        Set(doc.words.compactMap { lang, list in list.values.contains { $0.status != 0 } ? lang : nil })
    }

    func ankiDeck(for lang: String) -> String {
        doc.settings["ankiDeckByLang"]?[lang]?.stringValue ?? ""
    }

    var defaultDeck: String { doc.settings["ankiDeck"]?.stringValue ?? "Subling" }

    // MARK: connection

    func connect(token raw: String) async {
        let token = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else { return }
        isSyncing = true
        defer { isSyncing = false }
        do {
            let client = GistClient(token: token)
            let acct = try await client.account()
            // Also proves the token may use gists, and finds the gist another device made.
            let found = try await client.findGist()
            if let found { SharedConfig.gistId = found; gistId = found }
            SharedConfig.setToken(token)
            account = acct.login
            defaults.set(acct.login, forKey: "account")
            connected = true
            lastError = nil
        } catch {
            setError(error)
            return
        }
        isSyncing = false
        await sync()
    }

    func disconnect() {
        pendingSync?.cancel()
        SharedConfig.setToken(nil)
        SharedConfig.gistId = nil
        for k in ["account", "lastSync", "lastError"] { defaults.removeObject(forKey: k) }
        connected = false
        account = nil
        gistId = nil
        lastSync = nil
        lastError = nil
        lastResult = nil
    }

    private func setError(_ error: Error) {
        lastError = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
        defaults.set(lastError, forKey: "lastError")
    }

    func scheduleSync(after seconds: Double = 3) {
        guard connected, !isDemo else { return }
        pendingSync?.cancel()
        pendingSync = Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled, let self else { return }
            // A separate task, so a later debounce can't cancel a request already on its way.
            Task { await self.sync() }
        }
    }

    /// read → merge → write (docs/SYNC.md).
    func sync() async {
        if isDemo {
            // Screenshots: show the spinner briefly, change nothing.
            isSyncing = true
            try? await Task.sleep(for: .seconds(0.8))
            isSyncing = false
            lastSync = Date()
            return
        }
        guard !isSyncing else {
            resyncNeeded = true
            return
        }
        guard let token = SharedConfig.token() else {
            connected = false
            return
        }
        isSyncing = true
        defer {
            isSyncing = false
            if resyncNeeded {
                resyncNeeded = false
                scheduleSync(after: 1)
            }
        }
        let client = GistClient(token: token)
        do {
            let r = try await SyncEngine.run(local: doc, gistId: SharedConfig.gistId, client: client)
            SharedConfig.gistId = r.gistId
            gistId = r.gistId
            // Words changed here while the request was out are kept: merge them over the result.
            doc = SyncMerge.merge(local: doc, remote: r.doc)
            save()
            lastSync = Date()
            defaults.set(lastSync, forKey: "lastSync")
            lastError = nil
            defaults.removeObject(forKey: "lastError")
            lastResult = Self.describe(pulled: r.pulled, pushed: r.pushed)
            if !doc.sameContent(as: r.doc) { resyncNeeded = true }
        } catch is CancellationError {
        } catch {
            setError(error)
        }
    }

    private static func describe(pulled: Int, pushed: Int) -> String {
        switch (pulled, pushed) {
        case (0, 0): return String(localized: "Everything is up to date.")
        case (_, 0): return String(localized: "\(pulled) words updated on this iPhone.")
        case (0, _): return String(localized: "\(pushed) words sent.")
        default: return String(localized: "\(pulled) words updated here, \(pushed) sent.")
        }
    }
}
