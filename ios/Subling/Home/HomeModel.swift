import Foundation
import Observation

/// What Home shows: activity per day, the cards to review, the videos to go on with and the words to
/// practise. The numbers come from the engine (src/bg/home.js, src/bg/cards.js), the same messages the
/// browser's home page sends; words and settings come from `AppModel`.
@MainActor
@Observable
final class HomeModel {
    /// One day's counts (the extension's `activity`), or several days added up.
    struct Counts: Equatable, Sendable {
        var watch = 0.0
        var lines = 0, lookups = 0, cards = 0, known = 0, learning = 0, reviews = 0

        var minutes: Int { Int(watch / 60) }
        /// Same rule as the streak in src/bg/home.js: anything at all counts as a day.
        var active: Bool { watch > 0 || lines + lookups + cards + known + learning + reviews > 0 }
        /// How much happened, for the shade of a day's square.
        var score: Int { Int((watch / 60).rounded()) + lookups + cards + known + reviews }

        init() {}

        init(_ v: JSONValue?) {
            func n(_ k: String) -> Int { Int(v?[k]?.int64Value ?? 0) }
            watch = max(0, v?["watch"]?.doubleValue ?? 0)
            lines = n("lines"); lookups = n("lookups"); cards = n("cards")
            known = n("known"); learning = n("learning"); reviews = n("reviews")
        }

        static func + (a: Counts, b: Counts) -> Counts {
            var c = a
            c.watch += b.watch; c.lines += b.lines; c.lookups += b.lookups; c.cards += b.cards
            c.known += b.known; c.learning += b.learning; c.reviews += b.reviews
            return c
        }
    }

    /// A video Subling was used on (storage.local recent).
    struct Recent: Identifiable, Equatable, Sendable {
        let key: String
        let url: URL
        let title: String
        let site: String
        let lang: String
        let time: Double
        let duration: Double
        /// Share of its words known when last watched, in percent.
        let known: Int?
        let thumb: String
        var id: String { key }

        init(key: String, url: URL, title: String, site: String, lang: String, time: Double, duration: Double, known: Int?, thumb: String) {
            self.key = key; self.url = url; self.title = title; self.site = site; self.lang = lang
            self.time = time; self.duration = duration; self.known = known; self.thumb = thumb
        }

        init?(_ v: JSONValue) {
            guard let key = v["key"]?.stringValue, let raw = v["url"]?.stringValue, let url = URL(string: raw),
                  ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { return nil }
            self.init(key: key, url: url, title: v["title"]?.stringValue ?? "", site: v["site"]?.stringValue ?? "", lang: v["lang"]?.stringValue ?? "",
                      time: max(0, v["time"]?.doubleValue ?? 0), duration: max(0, v["duration"]?.doubleValue ?? 0),
                      known: v["known"]?.int64Value.map { Int($0) }, thumb: v["thumb"]?.stringValue ?? "")
        }

        var siteName: String { VideoSite.name(site, url: url) }
        var progress: Double { duration > 0 ? min(1, time / duration) : 0 }

        /// "12 min left", or where it was when the length isn't known.
        var left: String? {
            if duration > 0 {
                let s = max(0, duration - time)
                if s < 60 { return String(localized: "Almost done") }
                let length = Duration.seconds((s / 60).rounded() * 60).formatted(.units(allowed: [.hours, .minutes], width: .abbreviated))
                return String(localized: "\(length) left")
            }
            return time > 0 ? String(localized: "At \(Bookmark.clock(time))") : nil
        }
    }

    struct Cards: Equatable, Sendable {
        var fresh = 0, learning = 0, review = 0, due = 0, total = 0
        var nextDue: Date?
    }

    /// A looked-up word (storage.local history).
    struct Lookup: Identifiable, Equatable, Sendable {
        let word: String
        let lang: String
        let sentence: String
        let title: String
        let date: Date
        var id: String { "\(lang)|\(word)|\(date.timeIntervalSince1970)" }
    }

    enum Phase: Equatable { case loading, ready, failed(String) }

    private(set) var phase = Phase.loading
    private(set) var days: [String: Counts] = [:]
    private(set) var streak = 0
    private(set) var best = 0
    private(set) var recents: [Recent] = []
    private(set) var cards = Cards()
    private(set) var lookups: [Lookup] = []

    @ObservationIgnored private let runtime = SublingRuntime.shared
    @ObservationIgnored private weak var app: AppModel?
    @ObservationIgnored private var started = false
    @ObservationIgnored private var reload: Task<Void, Never>?

    var today: Counts { days[Day.key(.now)] ?? Counts() }

    /// The last seven days, today included.
    var week: Counts {
        Day.last(7).reduce(Counts()) { $0 + (days[Day.key($1)] ?? Counts()) }
    }

    /// Nothing watched, looked up or made yet, in any language: Home explains how to begin.
    var untouched: Bool { phase == .ready && days.isEmpty && recents.isEmpty && cards.total == 0 }

    /// Loads, and keeps up with what Watch, Shorts and Cards write from then on.
    func start(_ app: AppModel) {
        self.app = app
        if app.isDemo {
            DemoData.fill(self)
            return
        }
        if !started {
            started = true
            runtime.store.observers.append { [weak self] area, keys in
                guard area == "local", !keys.isDisjoint(with: ["activity", "recent", "history", "deck"]) else { return }
                self?.loadSoon()
            }
        }
        loadSoon(after: .zero)
    }

    /// A video writes every few seconds: once things are quiet is soon enough.
    private func loadSoon(after delay: Duration = .milliseconds(600)) {
        reload?.cancel()
        reload = Task { [weak self] in
            if delay > .zero { try? await Task.sleep(for: delay) }
            guard !Task.isCancelled else { return }
            await self?.load()
        }
    }

    func load() async {
        guard let app, !app.isDemo else { return }
        let lang = app.targetLang
        do {
            async let activity = runtime.send(["type": "activity.get", "days": 371])
            async let recent = runtime.send(["type": "recent.list"])
            async let queue = runtime.send(["type": "cards.queue", "lang": lang])
            let (a, r, q) = try await (activity, recent, queue)
            // Another language was picked meanwhile: its own load is on the way.
            guard !Task.isCancelled, lang == app.targetLang else { return }
            days = (a?["days"]?.objectValue ?? [:]).mapValues { Counts($0) }
            streak = Int(a?["streak"]?.int64Value ?? 0)
            best = Int(a?["best"]?.int64Value ?? 0)
            recents = (r?.arrayValue ?? []).compactMap(Recent.init)
            func n(_ k: String) -> Int { Int(q?["counts"]?[k]?.int64Value ?? 0) }
            let next = q?["nextDue"]?.doubleValue ?? 0
            cards = Cards(fresh: n("fresh"), learning: n("learning"), review: n("review"), due: n("due"), total: n("total"),
                          nextDue: next > 0 ? Date(timeIntervalSince1970: next / 1000) : nil)
            lookups = Self.readLookups(runtime.store)
            phase = .ready
        } catch {
            guard !Task.isCancelled else { return }
            // What is on screen already stays there; only a first load that fails says so.
            if phase != .ready { phase = .failed(Friendly.message(error)) }
        }
    }

    /// Today's steps (Home's card, the house's windows, the Today badge, the widget).
    func plan(_ app: AppModel) -> DayPlan {
        let lang = app.targetLang
        // Words marked Learning in a video today count as well.
        return DayPlan(newWords: max(app.newWordsToday(in: lang), today.learning), cardsDue: cards.due, cardsTotal: cards.total,
                       watched: today.watch, goalMinutes: app.goalMinutes)
    }

    /// The house's windows: one per step, none until the first load is in.
    func lights(_ app: AppModel) -> [Bool] { phase == .ready ? plan(app).lights : [] }

    /// Steps not done yet today (the Today tab's badge); 0 until loaded.
    func stepsLeft(_ app: AppModel) -> Int { phase == .ready ? plan(app).lights.filter { !$0 }.count : 0 }

    func retry() {
        phase = .loading
        loadSoon(after: .zero)
    }

    /// Sample data (`-demo`).
    func fill(days: [String: Counts], streak: Int, best: Int, recents: [Recent], cards: Cards, lookups: [Lookup]) {
        self.days = days; self.streak = streak; self.best = best
        self.recents = recents; self.cards = cards; self.lookups = lookups
        phase = .ready
    }

    // MARK: continue watching

    func remove(_ r: Recent) {
        recents.removeAll { $0.key == r.key }
        guard app?.isDemo != true else { return }
        Task { _ = try? await runtime.send(["type": "recent.remove", "key": r.key]) }
    }

    /// Plays the video in Watch from where it was (the engine keeps the time and the player seeks).
    func open(_ r: Recent) {
        guard app?.isDemo != true else { return }
        Task { _ = try? await runtime.send(["type": "recent.open", "key": r.key]) }
    }

    /// YouTube's search in the language itself, only videos with subtitles: the same one as in the browser.
    static func findVideos(in lang: String) -> URL? {
        var c = URLComponents(string: "https://m.youtube.com/results")
        let info = Language.byCode[lang]
        c?.queryItems = [URLQueryItem(name: "search_query", value: info?.native ?? info?.name ?? lang), URLQueryItem(name: "sp", value: "EgIoAQ==")]
        return c?.url
    }

    // MARK: looked-up words

    static func readLookups(_ store: StorageStore) -> [Lookup] {
        (store.value("local", "history")?.arrayValue ?? []).compactMap { v in
            guard let word = v["word"]?.stringValue, !word.isEmpty else { return nil }
            return Lookup(word: word, lang: v["lang"]?.stringValue ?? "", sentence: v["sentence"]?.stringValue ?? "", title: v["title"]?.stringValue ?? "",
                          date: Date(timeIntervalSince1970: (v["at"]?.doubleValue ?? 0) / 1000))
        }
    }

    func clearLookups() {
        lookups = []
        guard app?.isDemo != true else { return }
        runtime.setStorage("local", ["history": "[]"])
    }
}

/// Days as the engine writes them: the local calendar day, "2026-12-13".
enum Day {
    /// Always Gregorian, like JavaScript's dates, whatever calendar the iPhone uses.
    private static var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = .current
        return c
    }

    static func key(_ date: Date) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    /// The last `n` days ending today, oldest first.
    static func last(_ n: Int) -> [Date] {
        let cal = calendar
        let today = cal.startOfDay(for: .now)
        return (0..<n).reversed().compactMap { cal.date(byAdding: .day, value: -$0, to: today) }
    }
}

/// The name of the site a video or a saved line is from.
enum VideoSite {
    static func name(_ site: String, url: URL?) -> String {
        let known = ["youtube": "YouTube", "netflix": "Netflix", "disney": "Disney+", "prime": "Prime Video", "hulu": "Hulu", "max": "Max", "crunchyroll": "Crunchyroll"]
        if let n = known[site.lowercased()] { return n }
        guard let url else { return "" }
        if url.isFileURL { return String(localized: "On This iPhone") }
        let host = url.host() ?? ""
        return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }
}
