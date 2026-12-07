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
        doc = DemoData.document()
        connected = true
        account = "subling-user"
        gistId = "4f1c2a9e0b7d"
        lastSync = Date().addingTimeInterval(-120)
        lastError = nil
    }

    private func save() {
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

    // MARK: settings (shared with the extension)

    /// Settings may be edited only once they came from a browser: a fresh `_ts` on a nearly
    /// empty object would replace the browser's settings as a whole.
    var canEditSettings: Bool { doc.settingsTs > 0 }

    var targetLang: String { doc.settings["targetLang"]?.stringValue ?? "es" }
    var nativeLang: String { doc.settings["nativeLang"]?.stringValue ?? "en" }

    func setting(_ key: String) -> JSONValue? { doc.settings[key] }

    func updateSettings(_ change: (inout [String: JSONValue]) -> Void) {
        guard canEditSettings else { return }
        var s = doc.settings
        change(&s)
        s["_ts"] = .number(Double(SyncMerge.now()))
        doc.settings = s
        save()
        scheduleSync()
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
        guard connected else { return }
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
        case (0, 0): return String(localized: "Everything was already up to date.")
        case (_, 0): return String(localized: "\(pulled) words updated on this iPhone.")
        case (0, _): return String(localized: "\(pushed) words sent.")
        default: return String(localized: "\(pulled) words updated here, \(pushed) sent.")
        }
    }
}
