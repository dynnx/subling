import AVFoundation
import Observation
import SwiftUI

/// The Shorts tab: a feed of real YouTube Shorts in the language being learned, with every word of
/// the subtitles there to tap. What to show next, the subtitle lines and the quizzes come from the
/// engine (ios/web/feed/feed.js); words, cards and activity are the ones the rest of Subling uses.
@MainActor
@Observable
final class ShortsModel {
    struct Clip: Identifiable, Equatable {
        let id: String
        var channel = ""
        var channelName = ""
        var title = ""
        var forLearners = false
        var liked = false
        /// Opened by the person (a shared link, a saved clip): never skipped on its own.
        var picked = false
        /// Where it comes from: YouTube Shorts, Twitch clips (from the engine), TikTok (TikTokSource).
        var source: ClipSource
        /// The interest it was found for (an id of `ShortsModel.interests`), "" when not known.
        var topic = ""
        /// The TikTok video, for TikTok clips: the player needs it.
        var tiktok: TikTokItem?
        /// A picture to show before it plays, for clips that aren't YouTube's.
        var thumb: URL?

        init(id: String, channel: String = "", channelName: String = "", title: String = "", forLearners: Bool = false, liked: Bool = false,
             picked: Bool = false, source: ClipSource? = nil, topic: String = "", tiktok: TikTokItem? = nil, thumb: URL? = nil) {
            self.id = id
            self.channel = channel
            self.channelName = channelName
            self.title = title
            self.forLearners = forLearners
            self.liked = liked
            self.picked = picked
            self.source = source ?? ClipSource.of(id: id)
            self.topic = topic
            self.tiktok = tiktok
            self.thumb = thumb
        }

        init(_ t: TikTokItem) {
            self.init(id: t.id, channel: "tt:" + t.author, channelName: t.authorName.isEmpty ? "@" + t.author : t.authorName, title: t.title,
                      source: .tiktok, topic: t.topic, tiktok: t)
        }

        /// The clip's own id at its source, without "tw:" / "tt:".
        var bareID: String { source == .youtube ? id : String(id.dropFirst(3)) }

        /// The creator's name at the source ("@name" on TikTok), without "tw:" / "tt:".
        var creator: String {
            if let t = tiktok { return t.author }
            return channel.hasPrefix("tw:") || channel.hasPrefix("tt:") ? String(channel.dropFirst(3)) : ""
        }

        var url: URL {
            func path(_ s: String) -> String { s.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? s }
            switch source {
            case .youtube:
                return URL(string: "https://www.youtube.com/shorts/\(path(id))")!
            case .twitch:
                return URL(string: "https://clips.twitch.tv/\(path(bareID))") ?? URL(string: "https://www.twitch.tv/")!
            case .tiktok:
                let who = creator
                return URL(string: who.isEmpty ? "https://m.tiktok.com/v/\(path(bareID)).html" : "https://www.tiktok.com/@\(path(who))/video/\(path(bareID))")
                    ?? URL(string: "https://www.tiktok.com/")!
            }
        }
    }

    struct Word: Equatable { let text: String; let key: String; let at: Double? }

    struct Cue: Equatable {
        let start: Double
        let end: Double
        let text: String
        let words: [Word]
    }

    enum Subtitles: Equatable {
        case loading
        case ready([Cue], known: Int?)
        case none
        case failed(String)
    }

    struct Question: Identifiable, Equatable {
        let key: String
        let word: String
        let line: String
        let answer: String
        let choices: [String]
        var picked: String?
        var id: String { key }
    }

    struct Quiz: Identifiable, Equatable {
        let id: String
        var questions: [Question]
        var clips: Int
        var tapped: Int
    }

    enum Page: Identifiable, Equatable {
        case clip(Clip)
        case quiz(Quiz)
        var id: String {
            switch self {
            case .clip(let c): c.id
            case .quiz(let q): q.id
            }
        }
    }

    /// A tapped word, with its meaning once it came.
    struct Lookup: Equatable {
        struct Meaning: Equatable { let pos: String; let terms: [String] }
        let word: Word
        let cue: Int
        var loading = true
        var translation = ""
        var reading = ""
        var base = ""
        var meanings: [Meaning] = []
        var error: String?
        /// Place in the language's frequency list: 0 when it isn't in it, nil when not known.
        var rank: Int?
        /// Other sentences with the word; nil until asked for.
        var examples: [Example]?
        var card: CardState = .none
        struct Example: Equatable { let text: String; let translation: String }
        enum CardState: Equatable { case none, making, made, failed(String) }
    }

    /// Something the person can like or hide; the same ids as the engine's (feed.js INTERESTS).
    struct Interest: Identifiable, Hashable {
        let id: String
        let title: String
        let symbol: String
    }

    nonisolated static let interests: [Interest] = [
        Interest(id: "gaming", title: String(localized: "Gaming"), symbol: "gamecontroller.fill"),
        Interest(id: "valorant", title: String(localized: "Valorant"), symbol: "scope"),
        Interest(id: "cs2", title: String(localized: "CS2"), symbol: "target"),
        Interest(id: "fortnite", title: String(localized: "Fortnite"), symbol: "hammer.fill"),
        Interest(id: "minecraft", title: String(localized: "Minecraft"), symbol: "cube.fill"),
        Interest(id: "lol", title: String(localized: "League of Legends"), symbol: "shield.lefthalf.filled"),
        Interest(id: "apex", title: String(localized: "Apex Legends"), symbol: "bolt.fill"),
        Interest(id: "streamers", title: String(localized: "Streamers"), symbol: "dot.radiowaves.left.and.right"),
        Interest(id: "sports", title: String(localized: "Sports"), symbol: "sportscourt.fill"),
        Interest(id: "soccer", title: String(localized: "Soccer"), symbol: "soccerball"),
        Interest(id: "basketball", title: String(localized: "Basketball"), symbol: "basketball.fill"),
        Interest(id: "cars", title: String(localized: "Cars"), symbol: "car.fill"),
        Interest(id: "tech", title: String(localized: "Tech"), symbol: "cpu"),
        Interest(id: "anime", title: String(localized: "Anime"), symbol: "wand.and.stars"),
        Interest(id: "music", title: String(localized: "Music"), symbol: "music.note"),
        Interest(id: "comedy", title: String(localized: "Comedy"), symbol: "face.smiling"),
        Interest(id: "food", title: String(localized: "Food"), symbol: "fork.knife"),
        Interest(id: "travel", title: String(localized: "Travel"), symbol: "airplane"),
        Interest(id: "science", title: String(localized: "Science"), symbol: "atom"),
        Interest(id: "learn", title: String(localized: "For Learners"), symbol: "graduationcap"),
        Interest(id: "language", title: String(localized: "Language"), symbol: "character.book.closed"),
        Interest(id: "culture", title: String(localized: "Culture"), symbol: "theatermasks"),
        Interest(id: "news", title: String(localized: "News & Politics"), symbol: "newspaper"),
    ]
    nonisolated static func interest(_ id: String) -> Interest? { interests.first { $0.id == id } }

    /// What the feed shows: everything ("all", For You), one interest, or the person's own channels ("mine").
    struct Topic: Hashable, Identifiable {
        let rawValue: String
        init(_ id: String) { rawValue = id }
        var id: String { rawValue }
        static let all = Topic("all")
        static let mine = Topic("mine")
        static let learn = Topic("learn")
        var title: String {
            switch rawValue {
            case "all": String(localized: "For You")
            case "mine": String(localized: "My Channels")
            default: ShortsModel.interest(rawValue)?.title ?? rawValue.capitalized
            }
        }
        var symbol: String {
            switch rawValue {
            case "all": "sparkles"
            case "mine": "person.crop.rectangle.stack"
            default: ShortsModel.interest(rawValue)?.symbol ?? "number"
            }
        }
    }

    struct Channel: Identifiable, Equatable {
        let id: String
        let name: String
        let forLearners: Bool
        let topic: String
        let own: Bool
        var on: Bool
        let known: Int?
    }

    // MARK: state

    private(set) var pages: [Page] = []
    var active: String? { didSet { if active != oldValue { moved(from: oldValue) } } }
    private(set) var loading = false
    private(set) var error: String?
    /// The topics this language's channels cover, for the menu.
    private(set) var topics: [Topic] = [.all]
    /// No channels for this language yet, or all are switched off.
    private(set) var empty = false
    /// There are channels, but none of their clips have subtitles in this language.
    private(set) var noSubtitles = false
    /// The page after the last clip: it waits for more, or says why there are none.
    static let endID = "end"
    /// The feed is moving under a finger: nothing else may move it.
    @ObservationIgnored var scrolling = false
    private(set) var subtitles: [String: Subtitles] = [:]
    private(set) var translations: [String: [String]] = [:]
    /// Furigana and pinyin, by word.
    private(set) var readings: [String: String] = [:]
    /// Statuses that come from a word's family or Your Level; the person's own marks win (AppModel).
    private var implied: [String: Int] = [:]
    private(set) var cue: Int?
    private(set) var lookup: Lookup?
    private(set) var revealed: Set<Int> = []
    private(set) var streak = 0
    private(set) var secondsToday = 0.0
    private(set) var lang = ""
    var topic: Topic = .all { didSet { if topic != oldValue { restart() } } }

    // MARK: interests (feed.interests in the engine; a copy kept on this iPhone when it can't be reached)

    /// Interest ids the person likes, and the ones never to show.
    private(set) var likes: [String] = []
    private(set) var hides: [String] = []
    /// The interests were read (from the engine or this iPhone).
    private(set) var interestsKnown = false
    /// The person chose (or was asked once and closed the question).
    private(set) var interestsSet = false
    /// Shows "What do you like?".
    var askInterests = false
    @ObservationIgnored private var interestsChanged = false

    /// The clip on screen plays in `other` (Twitch, TikTok), not in YouTube's player.
    private(set) var backend: ClipSource = .youtube
    @ObservationIgnored private var otherID: String?

    /// The player of the clip on screen. (OtherClipPlayer is observable: views follow it too.)
    var playing: Bool { backend == .youtube ? player.playing : other?.playing ?? false }
    var time: Double { backend == .youtube ? player.time : other?.time ?? 0 }
    var duration: Double { backend == .youtube ? player.duration : other?.duration ?? 0 }
    /// The view of the Twitch / TikTok player, for the page on screen.
    var otherView: UIView? { other?.view }

    @ObservationIgnored let player = ShortsPlayer()
    /// Plays Twitch and TikTok clips; nil while there is no such player (their clips are left out).
    @ObservationIgnored private(set) lazy var other: OtherClipPlaying? = {
        let p = Self.makeOtherPlayer()
        p?.rate = rate
        p?.onEvent = { [weak self] e in self?.handleOther(e) }
        return p
    }()
    /// Finds TikTok videos for the person's interests; nil when there is none.
    @ObservationIgnored private lazy var tiktok: TikTokFinding? = Self.makeTikTokSource()
    /// Where the players and the TikTok finder come from (tests and builds without them change these).
    static var makeOtherPlayer: () -> OtherClipPlaying? = { OtherClipPlayer() }
    static var makeTikTokSource: () -> TikTokFinding? = { TikTokSource.shared }
    @ObservationIgnored weak var app: AppModel?
    @ObservationIgnored private let runtime = SublingRuntime.shared
    @ObservationIgnored private let speech = AVSpeechSynthesizer()

    // MARK: choices (kept on this iPhone)

    private static let defaults = UserDefaults.standard
    private static func flag(_ key: String, _ def: Bool) -> Bool { defaults.object(forKey: key) as? Bool ?? def }
    var showTranslation = flag("shorts.translation", true) { didSet { Self.defaults.set(showTranslation, forKey: "shorts.translation") } }
    var stopAfterLines = flag("shorts.stop", false) { didSet { Self.defaults.set(stopAfterLines, forKey: "shorts.stop") } }
    var tapMarksLearning = flag("shorts.tapLearning", true) { didSet { Self.defaults.set(tapMarksLearning, forKey: "shorts.tapLearning") } }
    var quizzes = flag("shorts.quiz", true) { didSet { Self.defaults.set(quizzes, forKey: "shorts.quiz") } }
    var autoNext = flag("shorts.autoNext", false) { didSet { Self.defaults.set(autoNext, forKey: "shorts.autoNext") } }
    var rate = defaults.object(forKey: "shorts.rate") as? Double ?? 1 {
        didSet { Self.defaults.set(rate, forKey: "shorts.rate"); player.rate = rate; other?.rate = rate }
    }
    /// Furigana and pinyin above the words.
    var showReadings = flag("shorts.readings", true) { didSet { Self.defaults.set(showReadings, forKey: "shorts.readings") } }
    /// Size of the subtitles: 0 small, 1 medium, 2 large.
    var textSize = defaults.object(forKey: "shorts.size") as? Int ?? 1 { didSet { Self.defaults.set(textSize, forKey: "shorts.size") } }
    /// Minutes of watching a day to aim for, 0 for none: the goal Home shows (settings.goalMinutes).
    var goal: Int {
        get { Int(app?.setting("goalMinutes")?.doubleValue ?? 15) }
        set { Task { await app?.updateSettings { $0["goalMinutes"] = .number(Double(newValue)) } } }
    }
    static let goals = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120]
    /// Languages whose script doesn't say how a word sounds.
    var hasReadings: Bool { ["ja", "zh", "yue"].contains(Self.base(lang)) }
    static let rates = [0.5, 0.75, 1, 1.25, 1.5]

    // MARK: bookkeeping

    @ObservationIgnored private var visible = false
    /// The person (or a card) paused: coming back to the tab doesn't start it again.
    @ObservationIgnored private var held = false
    @ObservationIgnored private var resumeAfterLookup = false
    @ObservationIgnored private var stoppedAt: Int?
    @ObservationIgnored private var watched = 0.0
    @ObservationIgnored private var lastTick: Double?
    @ObservationIgnored private var furthest = 0.0
    @ObservationIgnored private var reached: Set<Int> = []
    @ObservationIgnored private var finished = false
    @ObservationIgnored private var sinceQuiz = 0
    @ObservationIgnored private var tappedWords: [String: (Word, String, String)] = [:]
    @ObservationIgnored private var metWords: [String: (Word, String)] = [:]
    @ObservationIgnored private var fetchTask: Task<Void, Never>?
    @ObservationIgnored private var noneTask: Task<Void, Never>?
    @ObservationIgnored private var waitTask: Task<Void, Never>?
    @ObservationIgnored private var lookupTask: Task<Void, Never>?
    /// TikTok videos found and not in the feed yet; ids already watched there (feed.seenIds).
    @ObservationIgnored private var tiktokQueue: [TikTokItem] = []
    @ObservationIgnored private var tiktokSeen: Set<String> = []
    @ObservationIgnored private var tiktokTask: Task<Void, Never>?
    @ObservationIgnored private var tiktokRestUntil = Date.distantPast

    init() {
        player.rate = rate
        player.onEvent = { [weak self] e in self?.handle(e) }
    }

    var activeClip: Clip? {
        guard let active, case .clip(let c)? = pages.first(where: { $0.id == active }) else { return nil }
        return c
    }

    func cues(_ id: String) -> [Cue] {
        if case .ready(let c, _)? = subtitles[id] { return c }
        return []
    }

    var line: Cue? {
        guard let cue, let c = activeClip else { return nil }
        let all = cues(c.id)
        return all.indices.contains(cue) ? all[cue] : nil
    }

    // MARK: the tab comes and goes

    func appear(_ app: AppModel) {
        self.app = app
        visible = true
        if !interestsKnown {
            // What the person likes first: the feed is made of it.
            Task {
                await loadInterests()
                guard visible else { return }
                if !interestsSet, !app.isDemo, activeClip?.picked != true {
                    askInterests = true
                } else {
                    appear(app)
                }
            }
            return
        }
        if askInterests { return }
        if interestsChanged, !lang.isEmpty, lang == app.targetLang {
            interestsChanged = false
            restart()
        } else if lang.isEmpty, let c = activeClip, c.picked {
            // Opened by a shared Short: that one first, the feed after it.
            lang = app.targetLang
            start(c)
            more()
            Task { await reloadTopics() }
        } else if lang != app.targetLang { lang = app.targetLang; interestsChanged = false; topic = .all; restart() } else if pages.isEmpty { restart() } else { resume() }
        Task { await reloadActivity() }
    }

    func disappear() {
        visible = false
        pausePlayback()
        saveProgress()
    }

    /// A sheet over the feed: nothing plays under it.
    func pauseForSheet() { pausePlayback() }

    private func resume() {
        guard visible, !held, lookup == nil, let c = activeClip else { return }
        if c.source == .youtube ? player.videoId == c.id : otherID == c.id { play() } else { start(c) }
    }

    func restart() {
        guard visible else { pages = []; return }
        fetchTask?.cancel()
        fetchTask = nil
        tiktokTask?.cancel()
        tiktokTask = nil
        tiktokQueue = []
        player.stop()
        stopOther()
        pages = []
        active = nil
        error = nil
        empty = false
        noSubtitles = false
        loading = false
        more()
        Task { await reloadTopics() }
        Task { await reloadTikTokSeen() }
    }

    /// For You, the interests liked, then the others that have clips in this language; For Learners and
    /// My Channels when there are some. Hidden interests never.
    func reloadTopics() async {
        var has: Set<String> = []
        var mine = false
        if let r = try? await runtime.send(["type": "feed.topics", "lang": lang]), let ids = r.arrayValue {
            has = Set(ids.compactMap(\.stringValue))
            mine = has.contains("mine")
        } else {
            let on = await channels().filter(\.on)
            has = Set(on.map(\.topic))
            if on.contains(where: \.forLearners) { has.insert("learn") }
            mine = on.contains(where: \.own)
        }
        // TikTok finds clips for anything liked.
        let liked = likes.filter { has.contains($0) || tiktokOn }
        let rest = Self.interests.map(\.id).filter { has.contains($0) && !likes.contains($0) && $0 != "learn" }
        var ids = ["all"] + liked + rest
        if !liked.contains("learn"), has.contains("learn") { ids.append("learn") }
        if mine { ids.append("mine") }
        topics = ids.filter { !hides.contains($0) }.map(Topic.init)
        if !topics.contains(topic), topic != .all, !has.isEmpty { topic = .all }
    }

    private func more() {
        guard fetchTask == nil, let app, !app.isDemo else { return }
        loading = true
        error = nil
        let lang = lang
        let topic = topic
        fetchTask = Task { [weak self] in
            guard let self else { return }
            var got = false
            defer {
                if !Task.isCancelled {
                    self.fetchTask = nil
                    self.loading = false
                    if got, self.ahead <= 4 { self.more() }
                }
            }
            let clips = self.pages.compactMap { p -> Clip? in if case .clip(let c) = p { c } else { nil } }
            self.findTikTok()
            do {
                var new: [Clip] = []
                var channels: Int64 = 0
                // Clips without subtitles are left out on the way: a round can come back empty with more to look at.
                for _ in 0..<5 {
                    // The first ones quickly, then the rest.
                    let r = try await self.runtime.send(["type": "feed.next", "lang": lang, "topic": topic.rawValue, "count": clips.isEmpty ? 2 : 8,
                                                         "exclude": clips.map(\.id), "recent": clips.suffix(2).map(\.channel)])
                    guard !Task.isCancelled else { return }
                    // A source without a player here is left out.
                    new = (r?["items"]?.arrayValue ?? []).compactMap(Self.clip).filter { $0.source == .youtube || self.other != nil }
                    channels = r?["channels"]?.int64Value ?? 0
                    if !new.isEmpty || r?["more"]?.boolValue != true { break }
                }
                new = self.mixTikTok(into: new)
                self.empty = self.pages.isEmpty && new.isEmpty && channels == 0
                self.noSubtitles = new.isEmpty && self.pages.isEmpty && !self.empty
                let have = Set(self.pages.map(\.id))
                new.removeAll { have.contains($0.id) }
                got = !new.isEmpty
                self.add(new)
            } catch {
                guard !Task.isCancelled else { return }
                // TikTok's clips still make a feed when the engine's can't be had.
                let tt = self.mixTikTok(into: [])
                if tt.isEmpty { self.error = error.localizedDescription } else { got = true; self.add(tt) }
            }
        }
    }

    private func add(_ new: [Clip]) {
        pages += new.map(Page.clip)
        if active == nil || (active == Self.endID && !scrolling), let first = new.first { active = first.id }
    }

    /// Pages still to come after the one on screen.
    private var ahead: Int { pages.firstIndex { $0.id == active }.map { pages.count - $0 - 1 } ?? 0 }

    func retry() { more() }

    private static func clip(_ v: JSONValue) -> Clip? {
        guard let id = v["id"]?.stringValue else { return nil }
        let source = v["source"]?.stringValue.flatMap(ClipSource.init(rawValue:)) ?? ClipSource.of(id: id)
        let channel = v["channel"]?.stringValue ?? ""
        var c = Clip(id: id, channel: channel, channelName: v["channelName"]?.stringValue ?? "", title: v["title"]?.stringValue ?? "",
                     forLearners: v["kind"]?.stringValue == "learn", liked: v["liked"]?.boolValue ?? false, source: source,
                     topic: v["topic"]?.stringValue ?? "", thumb: (v["thumb"]?.stringValue ?? v["thumbnail"]?.stringValue).flatMap(URL.init(string:)))
        if source == .tiktok {
            // A saved TikTok clip: what the player needs to find it again.
            let author = channel.hasPrefix("tt:") ? String(channel.dropFirst(3)) : ""
            let at = v["at"]?.doubleValue ?? 0
            c.tiktok = TikTokItem(id: id, author: author, authorName: c.channelName, title: c.title, at: at > 1e11 ? at / 1000 : at,
                                  topic: c.topic, captions: [:], playURL: nil)
        }
        return c
    }

    /// A Short the person chose (shared from YouTube, or a saved one): plays now, the feed goes on after it.
    func open(_ clip: Clip) {
        var c = clip
        c.picked = true
        if c.id == active { resume(); return }
        pages.removeAll { $0.id == c.id }
        let i = pages.firstIndex { $0.id == active }.map { $0 + 1 } ?? (active == Self.endID ? pages.count : 0)
        pages.insert(.clip(c), at: i)
        active = c.id
    }

    /// The id in a YouTube Shorts link, for links shared to Subling.
    static func shortID(_ url: URL) -> String? {
        guard let h = url.host()?.lowercased(), h == "youtube.com" || h.hasSuffix(".youtube.com") else { return nil }
        let p = url.path.split(separator: "/")
        guard p.count >= 2, p[0] == "shorts", p[1].range(of: #"^[\w-]{11}$"#, options: .regularExpression) != nil else { return nil }
        return String(p[1])
    }

    // MARK: TikTok

    /// TikTok clips can be found and played here.
    private var tiktokOn: Bool { tiktok != nil && other != nil && app?.isDemo != true }

    /// The interests to look for on TikTok in the feed on screen; none for My Channels.
    private var tiktokInterests: [String] {
        switch topic {
        case .mine: return []
        case .all:
            let liked = likes.filter { !hides.contains($0) }
            if !liked.isEmpty { return liked }
            return ["comedy", "gaming", "music", "sports", "food", "streamers"].filter { !hides.contains($0) }
        default: return [topic.rawValue]
        }
    }

    /// One TikTok clip for every two others when the person said what they like, one in five otherwise.
    private var tiktokEvery: Int { likes.isEmpty ? 4 : 2 }

    /// Puts found TikTok clips between the engine's; with none of those, the TikTok ones alone.
    private func mixTikTok(into new: [Clip]) -> [Clip] {
        guard tiktokOn, !tiktokQueue.isEmpty else { return new }
        let have = Set(pages.map(\.id)).union(new.map(\.id))
        tiktokQueue.removeAll { have.contains($0.id) || tiktokSeen.contains($0.id) || hides.contains($0.topic) }
        var out: [Clip] = []
        if new.isEmpty {
            out = tiktokQueue.prefix(4).map(Clip.init)
            tiktokQueue.removeFirst(out.count)
        } else {
            var n = 0
            for c in new {
                out.append(c)
                n += 1
                if n % tiktokEvery == 0, !tiktokQueue.isEmpty { out.append(Clip(tiktokQueue.removeFirst())) }
            }
        }
        findTikTok()
        return out
    }

    /// Fills the queue of TikTok clips in the background; with nothing else to show they go straight in.
    private func findTikTok() {
        guard tiktokOn, tiktokTask == nil, tiktokQueue.count < 4, Date() >= tiktokRestUntil, let source = tiktok else { return }
        let interests = tiktokInterests
        guard !interests.isEmpty else { return }
        let lang = lang
        let exclude = tiktokSeen.union(pages.map(\.id)).union(tiktokQueue.map(\.id))
        tiktokTask = Task { [weak self] in
            do {
                let found = try await source.find(interests: interests, lang: lang, count: 8, exclude: exclude)
                guard let self, !Task.isCancelled else { return }
                self.tiktokTask = nil
                let have = Set(self.pages.map(\.id)).union(self.tiktokQueue.map(\.id))
                self.tiktokQueue += found.filter { !have.contains($0.id) && !self.tiktokSeen.contains($0.id) && !self.hides.contains($0.topic) }
                if found.isEmpty { self.tiktokRestUntil = Date().addingTimeInterval(120) }
                // Waiting at the end, or no feed at all: these are the next ones.
                if self.fetchTask == nil, self.active == nil || self.active == Self.endID || self.ahead < 2, !self.tiktokQueue.isEmpty {
                    let tt = self.mixTikTok(into: [])
                    if !tt.isEmpty {
                        self.empty = false
                        self.noSubtitles = false
                        self.error = nil
                        self.add(tt)
                    }
                }
            } catch {
                guard let self, !Task.isCancelled else { return }
                self.tiktokTask = nil
                // TikTok can't be reached: not again for a while.
                self.tiktokRestUntil = Date().addingTimeInterval(90)
            }
        }
    }

    private func reloadTikTokSeen() async {
        guard tiktokOn, let r = try? await runtime.send(["type": "feed.seenIds", "lang": lang, "prefix": "tt:"]) else { return }
        tiktokSeen = Set((r.arrayValue ?? []).compactMap(\.stringValue))
    }

    // MARK: interests

    private static let localInterests = "shorts.interests"

    /// The interests from the engine; the copy on this iPhone when it doesn't know them (yet).
    func loadInterests() async {
        let local = Self.defaults.dictionary(forKey: Self.localInterests)
        let localSet = local?["set"] as? Bool ?? false
        var engineSet = false
        if app?.isDemo != true, let r = try? await runtime.send(["type": "feed.interests"]), r["set"] != nil || r["likes"] != nil {
            engineSet = r["set"]?.boolValue ?? false
            if engineSet || !localSet {
                likes = (r["likes"]?.arrayValue ?? []).compactMap(\.stringValue)
                hides = (r["hides"]?.arrayValue ?? []).compactMap(\.stringValue)
                interestsSet = engineSet
            }
        }
        if !engineSet, localSet {
            likes = local?["likes"] as? [String] ?? []
            hides = local?["hides"] as? [String] ?? []
            interestsSet = true
            // Chosen while the engine couldn't keep them: it can now.
            if app?.isDemo != true { tell(["type": "feed.interests.set", "likes": likes, "hides": hides]) }
        }
        if !interestsSet, Self.defaults.bool(forKey: "shorts.interests.asked") { interestsSet = true }
        interestsKnown = true
    }

    /// New likes and hides; the feed starts over with them when it's next on screen (or now, `now`).
    func setInterests(likes: [String], hides: [String], now: Bool = false) {
        let order = Self.interests.map(\.id)
        let l = order.filter { likes.contains($0) && !hides.contains($0) }
        let h = order.filter { hides.contains($0) }
        Self.defaults.set(true, forKey: "shorts.interests.asked")
        interestsSet = true
        interestsKnown = true
        guard l != self.likes || h != self.hides else { return }
        self.likes = l
        self.hides = h
        Self.defaults.set(["likes": l, "hides": h, "set": true], forKey: Self.localInterests)
        tell(["type": "feed.interests.set", "likes": l, "hides": h])
        tiktokQueue = []
        tiktokRestUntil = .distantPast
        if hides.contains(topic.rawValue) { topic = .all }
        if now { restart() } else { interestsChanged = true }
    }

    /// The interests sheet was closed without a choice: it isn't asked again.
    func skipInterests() {
        Self.defaults.set(true, forKey: "shorts.interests.asked")
        interestsSet = true
    }

    /// "Not interested": the clip's topic is never shown again; its clips waiting in the feed go.
    func hideTopic(_ c: Clip) {
        guard !c.topic.isEmpty else { return }
        tell(signal(c, "less"))
        let t = c.topic
        let l = likes.filter { $0 != t }
        let h = hides.contains(t) ? hides : hides + [t]
        let order = Self.interests.map(\.id)
        likes = order.filter { l.contains($0) }
        hides = order.filter { h.contains($0) }
        Self.defaults.set(["likes": likes, "hides": hides, "set": true], forKey: Self.localInterests)
        Self.defaults.set(true, forKey: "shorts.interests.asked")
        tell(["type": "feed.interests.set", "likes": likes, "hides": hides])
        tiktokQueue.removeAll { $0.topic == t }
        topics.removeAll { $0.rawValue == t }
        if topic.rawValue == t { topic = .all; return }
        guard let i = pages.firstIndex(where: { $0.id == c.id }) else { return }
        let after = pages[(i + 1)...].filter { if case .clip(let x) = $0 { x.topic != t } else { true } }
        pages = Array(pages[...i]) + after
        if after.isEmpty { more() } else { next() }
    }

    // MARK: from clip to clip

    private func moved(from old: String?) {
        noneTask?.cancel()
        waitTask?.cancel()
        if let old, case .clip(let c)? = pages.first(where: { $0.id == old }) { leave(c) }
        lookupTask?.cancel()
        lookup = nil
        cue = nil
        revealed = []
        stoppedAt = nil
        held = false
        guard let active, let i = pages.firstIndex(where: { $0.id == active }) else {
            pausePlayback()
            if active == Self.endID { more() }
            return
        }
        if pages.count - i <= 5 { more() }
        switch pages[i] {
        case .quiz: pausePlayback()
        case .clip(let c): if visible { start(c) }
        }
    }

    private func start(_ c: Clip) {
        watched = 0
        lastTick = nil
        furthest = 0
        reached = []
        finished = false
        if cues(c.id).isEmpty { subtitles[c.id] = .loading }
        if c.source == .youtube {
            stopOther()
            backend = .youtube
            player.load(c.id, language: lang)
        } else {
            guard let other else {
                // No player for this source here: on to the next one.
                subtitles[c.id] = .failed(String(localized: "This video can't be played here. Swipe for the next one."))
                if !c.picked { Task { [weak self] in if self?.active == c.id, self?.scrolling == false { self?.skip(c) } } }
                return
            }
            if player.videoId != nil { player.stop() }
            backend = c.source
            otherID = c.id
            other.load(c.id, tiktok: c.tiktok, start: 0, language: lang)
            // YouTube's player starts by itself; this one is told to (it plays once the clip is there).
            other.play()
        }
        // Subtitles that never come (YouTube changed something, a slow connection): say so. Speech made
        // into subtitles on the iPhone takes longer.
        waitTask?.cancel()
        let wait = c.source == .youtube ? 14.0 : 45.0
        waitTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(wait))
            guard let self, !Task.isCancelled, self.active == c.id, self.subtitles[c.id] == .loading else { return }
            self.subtitles[c.id] = .failed(String(localized: "The subtitles didn't load."))
        }
    }

    /// What was watched counts for the day, the words met and the feed's taste.
    private func leave(_ c: Clip) {
        // Flung past on the way to another clip: not watched, not skipped.
        guard watched >= 0.4 else { return }
        let all = cues(c.id)
        var m = signal(c, finished ? "done" : watched < 3 ? "skip" : "seen")
        if case .ready(_, let known?)? = subtitles[c.id] { m["pct"] = known }
        // A clip without subtitles was already put aside: leaving it says nothing about taste.
        if subtitles[c.id] != Subtitles.none { tell(m) }
        saveProgress()
        guard !reached.isEmpty else { return }
        var met: [String: (Word, Int, String)] = [:]
        for i in reached where all.indices.contains(i) {
            for w in all[i].words where !w.key.isEmpty {
                met[w.key] = (met[w.key]?.0 ?? w, (met[w.key]?.1 ?? 0) + 1, all[i].text)
                if tappedWords[w.key] == nil { metWords[w.key] = (w, all[i].text) }
            }
        }
        tell(["type": "seen.add", "lang": lang, "words": met.map { [$0.key, $0.value.0.text, $0.value.1, $0.value.2] as [Any] }])
        tell(["type": "activity.add", "lang": lang, "lines": reached.count])
        reached = []
        if watched >= 3 { sinceQuiz += 1 }
        watched = 0
        if quizzes, sinceQuiz >= 5 { Task { await addQuiz() } }
    }

    private func saveProgress() {
        guard unsaved >= 1 else { return }
        let s = unsaved
        unsaved = 0
        tell(["type": "activity.add", "lang": lang, "watch": s])
    }
    @ObservationIgnored private var unsaved = 0.0

    private func tell(_ m: [String: Any]) {
        guard app?.isDemo != true else { return }
        Task { _ = try? await runtime.send(m) }
    }

    private func reloadActivity() async {
        guard app?.isDemo != true, let r = try? await runtime.send(["type": "activity.get", "days": 2]) else { return }
        streak = Int(r["streak"]?.int64Value ?? 0)
        secondsToday = r["today"]?["watch"]?.doubleValue ?? 0
    }

    func next() {
        guard let active, let i = pages.firstIndex(where: { $0.id == active }), i + 1 < pages.count else { return }
        withAnimation(.snappy(duration: 0.35)) { self.active = pages[i + 1].id }
    }

    // MARK: the player

    private func handle(_ e: ShortsPlayer.Event) {
        guard let c = activeClip, c.source == .youtube else { return }
        switch e {
        case .info(let id, let tracks):
            guard id == c.id else { return }
            guard let t = Self.bestTrack(tracks, lang: lang) else {
                // (the list can come a moment after the video)
                noneTask?.cancel()
                noneTask = Task { [weak self] in
                    try? await Task.sleep(for: .seconds(1.2))
                    guard let self, !Task.isCancelled, self.active == c.id, self.subtitles[c.id] == .loading else { return }
                    self.noSubtitles(c)
                }
                return
            }
            if cues(c.id).isEmpty { player.showSubtitles(t) }
        case .subtitles(let id, let l, let text):
            guard id == c.id, Self.base(l) == Self.base(lang), cues(id).isEmpty else { return }
            Task { await read(text, for: c) }
        case .time(let t):
            tick(t, c)
            // Round again just before the end: at the end itself YouTube puts its title and buttons up.
            if !autoNext, !stopAfterLines, lookup == nil, player.playing, player.duration > 3, t > player.duration - 0.3 {
                finished = true
                player.seek(0)
            }
        case .ended:
            finished = true
            if autoNext, lookup == nil, !scrolling { next() } else { stoppedAt = nil; player.seek(0); player.play() }
        case .failed(let id, _):
            guard id == c.id else { return }
            failed(c)
        }
    }

    /// Events of the Twitch / TikTok player: the same paths as YouTube's.
    private func handleOther(_ e: OtherClipPlaying.Event) {
        guard let c = activeClip, c.source != .youtube, c.id == otherID else { return }
        switch e {
        case .time(let t):
            tick(t, c)
        case .ended:
            finished = true
            if autoNext, lookup == nil, !scrolling { next() } else { stoppedAt = nil; seek(0); play() }
        case .failed(let id, _):
            guard id == c.id else { return }
            failed(c)
        case .subtitles(let id, let text):
            guard id == c.id, cues(id).isEmpty else { return }
            Task { await read(text, for: c) }
        case .noSubtitles(let id):
            guard id == c.id, cues(id).isEmpty else { return }
            noSubtitles(c)
        }
    }

    private func failed(_ c: Clip) {
        subtitles[c.id] = .failed(String(localized: "This video can't be played here. Swipe for the next one."))
        guard !c.picked else { return }
        tell(signal(c, "bad"))
    }

    /// A clip that can't play here at all goes, and the next one plays.
    private func skip(_ c: Clip) {
        guard let i = pages.firstIndex(where: { $0.id == c.id }) else { return }
        let nextID = pages.indices.contains(i + 1) ? pages[i + 1].id : Self.endID
        pages.remove(at: i)
        active = nextID
    }

    /// A feed.signal message about a clip, with its source and topic.
    private func signal(_ c: Clip, _ what: String) -> [String: Any] {
        var m: [String: Any] = ["type": "feed.signal", "lang": lang, "id": c.id, "channel": c.channel, "what": what, "source": c.source.rawValue]
        if !c.topic.isEmpty { m["topic"] = c.topic }
        return m
    }

    // MARK: whichever player plays the clip on screen

    private func play() {
        if backend == .youtube { player.play() } else { other?.play() }
    }

    private func pausePlayback() {
        player.pause()
        other?.pause()
    }

    private func seek(_ t: Double) {
        if backend == .youtube { player.seek(t) } else { other?.seek(t) }
    }

    private func stopOther() {
        guard otherID != nil else { return }
        other?.stop()
        otherID = nil
    }

    static func base(_ code: String) -> String { String(code.lowercased().split(separator: "-").first ?? "") }

    /// Subtitles written by people first, then YouTube's automatic ones; the exact variant before another.
    static func bestTrack(_ tracks: [ShortsPlayer.Track], lang: String) -> ShortsPlayer.Track? {
        let mine = tracks.filter { base($0.lang) == base(lang) }
        func exact(_ t: ShortsPlayer.Track) -> Bool { t.lang.caseInsensitiveCompare(lang) == .orderedSame }
        return mine.first { !$0.auto && exact($0) } ?? mine.first { !$0.auto } ?? mine.first(where: exact) ?? mine.first
    }

    private func noSubtitles(_ c: Clip) {
        subtitles[c.id] = Subtitles.none
        guard !c.picked else { return }
        tell(signal(c, "bad"))
        // The feed leaves these out before they come (feed.js); one that slips through says so and waits:
        // the feed never moves by itself.
    }

    private func read(_ text: String, for c: Clip) async {
        do {
            let r = try await runtime.send(["type": "feed.captions", "lang": lang, "text": text])
            let cues = (r?["cues"]?.arrayValue ?? []).map { v in
                Cue(start: v["s"]?.doubleValue ?? 0, end: v["e"]?.doubleValue ?? 0, text: v["text"]?.stringValue ?? "",
                    words: (v["words"]?.arrayValue ?? []).map { Word(text: $0["t"]?.stringValue ?? "", key: $0["k"]?.stringValue ?? "", at: $0["at"]?.doubleValue) })
            }
            guard !cues.isEmpty else { if activeClip?.id == c.id { noSubtitles(c) }; return }
            for (k, v) in r?["status"]?.objectValue ?? [:] { implied[k] = Int(v.int64Value ?? 0) }
            subtitles[c.id] = .ready(cues, known: r?["pct"]?.int64Value.map(Int.init))
            if activeClip?.id == c.id { tick(time, c) }
            Task { await readReadings(cues) }
            guard let app else { return }
            // A few lines first: they are needed now, the rest can take its time (and the line on
            // screen asks for its own, translateLine).
            if translations[c.id] == nil { translations[c.id] = Array(repeating: "", count: cues.count) }
            var at = 0
            var n = 6
            while at < cues.count {
                let part = at..<min(cues.count, at + n)
                let t = try? await runtime.send(["type": "translateBatch", "lines": cues[part].map(\.text), "sl": lang, "tl": app.nativeLang])
                for (i, v) in zip(part, t?.arrayValue ?? []) { setTranslation(c.id, i, v.stringValue) }
                at += n
                n = 40
            }
        } catch {
            if subtitles[c.id] == .loading { subtitles[c.id] = .failed(error.localizedDescription) }
        }
    }

    private func setTranslation(_ clip: String, _ i: Int, _ text: String?) {
        guard let text, !text.isEmpty, translations[clip]?.indices.contains(i) == true, translations[clip]?[i].isEmpty == true else { return }
        translations[clip]?[i] = text
    }

    /// The line on screen doesn't wait for its batch, which can take long when the services are busy.
    private func translateLine(_ i: Int, _ c: Clip) {
        guard let app, translations[c.id]?.indices.contains(i) == true, translations[c.id]?[i].isEmpty == true, asked.insert("\(c.id) \(i)").inserted else { return }
        let line = cues(c.id)[i].text
        let lang = lang
        Task {
            let r = try? await runtime.send(["type": "translate", "text": line, "sl": lang, "tl": app.nativeLang])
            let t = r?["text"]?.stringValue ?? ""
            if t.isEmpty { asked.remove("\(c.id) \(i)") } else { setTranslation(c.id, i, t) }
        }
    }
    @ObservationIgnored private var asked: Set<String> = []

    private func readReadings(_ cues: [Cue]) async {
        guard hasReadings else { return }
        func han(_ t: String) -> Bool { t.unicodeScalars.contains { (0x3400...0x9FFF).contains($0.value) || (0xF900...0xFAFF).contains($0.value) || $0 == "々" } }
        let ja = Self.base(lang) == "ja"
        // In the order they are said, a few at a time: the first lines have theirs first.
        var had = Set<String>()
        var words = cues.flatMap(\.words).filter { !$0.key.isEmpty && readings[$0.text] == nil && han($0.text) }.map(\.text).filter { had.insert($0).inserted }
        while !words.isEmpty {
            let part = Array(words.prefix(8))
            words.removeFirst(part.count)
            guard let r = try? await runtime.send(["type": "readings", "words": part, "lang": lang])?.arrayValue else { return }
            for (w, v) in zip(part, r) {
                let t = v.stringValue ?? ""
                // Japanese is read in kana; romaji over kanji would teach nothing.
                if ja, t.contains(#/[A-Za-z]/#) { continue }
                readings[w] = ja ? t : t.lowercased()
            }
        }
    }

    private func tick(_ t: Double, _ c: Clip) {
        if let l = lastTick, t > l, t - l < 1 {
            watched += t - l
            unsaved += t - l
            secondsToday += t - l
            if unsaved >= 15 { saveProgress() }
        }
        lastTick = t
        furthest = max(furthest, t)
        if duration > 0, t >= duration * 0.9 { finished = true }
        let all = cues(c.id)
        guard !all.isEmpty else { return }
        let i = all.lastIndex { $0.start <= t + 0.06 }
        // Stop after each line: just before the next one starts (or where this one ends).
        if stopAfterLines, lookup == nil, playing, let now = cue, all.indices.contains(now), stoppedAt != now {
            let end = min(all[now].end, all.indices.contains(now + 1) ? all[now + 1].start : .infinity)
            if t >= end - 0.1, t < end + 0.6 {
                stoppedAt = now
                held = true
                pausePlayback()
                return
            }
        }
        if i != cue, lookup == nil {
            cue = i
            if let i, stoppedAt != i { stoppedAt = nil }
        }
        if let cue { translateLine(cue, c) }
        if let i { reached.insert(i) }
    }

    func togglePlay() {
        if playing { held = true; pausePlayback() } else { held = false; closeLookup(resume: false); play() }
    }

    func replayLine() {
        guard let line else { seek(0); play(); return }
        closeLookup(resume: false)
        held = false
        stoppedAt = nil
        seek(max(0, line.start - 0.05))
        play()
    }

    /// The line before (-1) or after (1).
    func step(_ d: Int) {
        guard let c = activeClip else { return }
        let all = cues(c.id)
        guard !all.isEmpty else { return }
        let i = max(0, min(all.count - 1, (cue ?? (d > 0 ? -1 : 0)) + d))
        closeLookup(resume: false)
        held = false
        stoppedAt = nil
        cue = i
        seek(max(0, all[i].start - 0.02))
        play()
    }

    func jump(to i: Int) { if let cue { step(i - cue) } else { step(i + 1) } }

    func reveal() { if let cue { revealed.insert(cue) } }

    /// The active line's translation, when it came.
    var translation: String? {
        guard let cue, let c = activeClip, let t = translations[c.id], t.indices.contains(cue), !t[cue].isEmpty else { return nil }
        return t[cue]
    }

    // MARK: words

    func status(_ key: String) -> WordStatus {
        guard !key.isEmpty else { return .known }
        if let e = app?.words(in: lang)[key] { return WordStatus(rawValue: e.status) ?? .new }
        return WordStatus(rawValue: implied[key] ?? 0) ?? .new
    }

    func tap(_ w: Word) {
        guard !w.key.isEmpty, let cue, let c = activeClip, let line, let app else { return }
        if lookup?.word == w { closeLookup(); return }
        if lookup == nil { resumeAfterLookup = playing }
        pausePlayback()
        lookupTask?.cancel()
        lookup = Lookup(word: w, cue: cue)
        tappedWords[w.key] = (w, line.text, "")
        metWords[w.key] = nil
        tell(["type": "history.add", "entry": ["word": w.text, "lang": lang, "sentence": line.text, "title": c.title, "url": c.url.absoluteString]])
        if tapMarksLearning, status(w.key) == .new { app.setStatus(.learning, words: [w.key], in: lang) }
        let lang = lang
        let native = app.nativeLang
        Task { [weak self] in
            guard let r = try? await self?.runtime.send(["type": "freq", "lang": lang, "words": [w.key]]), let ranks = r["ranks"]?.objectValue, self?.lookup?.word == w else { return }
            self?.lookup?.rank = ranks[w.key]?.int64Value.map { Int($0) } // not in the list (これ): unknown, not rare
        }
        lookupTask = Task { [weak self] in
            guard let self else { return }
            do {
                let r = try await self.runtime.send(["type": "lookup.google", "word": w.text, "sl": lang, "tl": native])
                guard !Task.isCancelled, self.lookup?.word == w else { return }
                let t = r?["translation"]?.stringValue ?? ""
                self.lookup?.loading = false
                self.lookup?.translation = t
                self.lookup?.reading = r?["translit"]?.stringValue ?? ""
                self.lookup?.base = r?["base"]?.stringValue ?? ""
                self.lookup?.meanings = (r?["dict"]?.arrayValue ?? []).prefix(3).map {
                    Lookup.Meaning(pos: $0["pos"]?.stringValue ?? "", terms: ($0["terms"]?.arrayValue ?? []).compactMap(\.stringValue).prefix(5).map { $0 })
                }
                self.tappedWords[w.key]?.2 = t
            } catch {
                guard !Task.isCancelled, self.lookup?.word == w else { return }
                self.lookup?.loading = false
                self.lookup?.error = error.localizedDescription
            }
        }
    }

    /// Sentences with the word, for the card's Usage side.
    func loadExamples() async {
        guard let l = lookup, l.examples == nil, let app else { return }
        // Sentences with the very word; its dictionary form when there are none.
        var r: JSONValue?
        for word in [l.word.key, l.base] where !word.isEmpty && (r?.arrayValue ?? []).isEmpty {
            r = try? await runtime.send(["type": "examples.tatoeba", "word": word, "lang": lang, "native": app.nativeLang])
        }
        guard lookup?.word == l.word else { return }
        lookup?.examples = (r?.arrayValue ?? []).compactMap {
            guard let t = $0["text"]?.stringValue, !t.isEmpty, t != self.line?.text else { return nil }
            return Lookup.Example(text: t, translation: $0["translation"]?.stringValue ?? "")
        }.prefix(4).map { $0 }
    }

    /// "I know this": the card has done its work, the video goes on.
    func know() {
        mark(.known)
        closeLookup()
    }

    func closeLookup(resume: Bool = true) {
        guard lookup != nil else { return }
        lookupTask?.cancel()
        lookup = nil
        if resume, resumeAfterLookup, visible { held = false; play() }
    }

    func mark(_ s: WordStatus) {
        guard let k = lookup?.word.key else { return }
        app?.setStatus(s, words: [k], in: lang)
    }

    func mark(_ key: String, _ s: WordStatus) { app?.setStatus(s, words: [key], in: lang) }

    func speak(_ text: String) {
        guard !Silence.on else { return }
        speech.stopSpeaking(at: .immediate)
        voice?.stop()
        sayTask?.cancel()
        let lang = lang
        sayTask = Task {
            // Google's voice, as in the browser; the iPhone's own when it can't be had.
            let r = try? await runtime.send(["type": "feed.say", "text": text, "lang": lang])
            guard !Task.isCancelled else { return }
            if let d = r?["data"]?.stringValue.flatMap({ Data(base64Encoded: $0) }), let p = try? AVAudioPlayer(data: d), p.play() {
                voice = p
                return
            }
            let u = AVSpeechUtterance(string: text)
            u.voice = Self.bestVoice(lang)
            u.rate = AVSpeechUtteranceDefaultSpeechRate * 0.9
            speech.speak(u)
        }
    }
    @ObservationIgnored private var voice: AVAudioPlayer?
    @ObservationIgnored private var sayTask: Task<Void, Never>?

    /// The best voice on this iPhone: a Premium or Enhanced one from Settings before the basic one.
    private static func bestVoice(_ lang: String) -> AVSpeechSynthesisVoice? {
        let usual = AVSpeechSynthesisVoice(language: lang)
        let all = AVSpeechSynthesisVoice.speechVoices().filter { base($0.language) == base(lang) && !$0.voiceTraits.contains(.isNoveltyVoice) }
        guard let best = all.max(by: { $0.quality.rawValue < $1.quality.rawValue }), best.quality.rawValue > (usual?.quality.rawValue ?? 0) else { return usual }
        return best
    }

    /// A review card from the tapped word, its line and both translations; it plays this moment again.
    func makeCard() async {
        guard let l = lookup, let c = activeClip, let app, l.card == .none || { if case .failed = l.card { true } else { false } }() else { return }
        let all = cues(c.id)
        guard all.indices.contains(l.cue) else { return }
        let line = all[l.cue]
        lookup?.card = .making
        let byLang = app.ankiDeck(for: lang).trimmingCharacters(in: .whitespaces)
        let deck = !byLang.isEmpty ? byLang : app.defaultDeck.isEmpty ? "Subling" : app.defaultDeck
        let t = translations[c.id]
        let note: [String: Any] = [
            "word": l.word.text, "reading": l.reading, "wordTranslation": l.translation,
            "sentence": line.text, "sentenceTranslation": t?.indices.contains(l.cue) == true ? t![l.cue] : "",
            "lang": lang, "deck": deck, "title": c.title.isEmpty ? c.channelName : c.title,
            "url": c.source == .youtube ? "https://www.youtube.com/watch?v=\(c.id)&t=\(Int(line.start))s" : c.url.absoluteString, "time": line.start,
        ]
        do {
            _ = try await runtime.send(["type": "anki.add", "note": note])
            if app.setting("markLearningOnAdd")?.boolValue ?? true, status(l.word.key) != .known { app.setStatus(.learning, words: [l.word.key], in: lang) }
            if lookup?.word == l.word { lookup?.card = .made }
        } catch {
            if lookup?.word == l.word { lookup?.card = .failed(error.localizedDescription) }
        }
    }

    // MARK: liking and tuning

    func toggleLike(_ c: Clip) {
        update(c.id) { $0.liked.toggle() }
        var m = signal(c, c.liked ? "unlike" : "like")
        m["channelName"] = c.channelName
        m["title"] = c.title
        tell(m)
    }

    /// Fewer from this channel: its clips still waiting in the feed go, and the next one plays.
    func less(_ c: Clip) {
        tell(signal(c, "less"))
        guard let i = pages.firstIndex(where: { $0.id == c.id }) else { return }
        let after = pages[(i + 1)...].filter { if case .clip(let x) = $0 { x.channel != c.channel } else { true } }
        pages = Array(pages[...i]) + after
        if after.isEmpty { more() } else { next() }
    }

    private func update(_ id: String, _ change: (inout Clip) -> Void) {
        guard let i = pages.firstIndex(where: { $0.id == id }), case .clip(var c) = pages[i] else { return }
        change(&c)
        pages[i] = .clip(c)
    }

    // MARK: quizzes

    /// After five clips: up to three questions on the words just tapped, then other words met.
    private func addQuiz() async {
        guard let app else { return }
        let clips = sinceQuiz
        sinceQuiz = 0
        let tapped = tappedWords
        let met = metWords
        tappedWords = [:]
        metWords = [:]
        var words = tapped.map { ["k": $0.key, "t": $0.value.0.text, "line": $0.value.1, "gloss": $0.value.2] }
        // Words being learned that came by, then new ones: what the person let pass without a tap.
        let others = met.filter { $0.key.count > 2 && [.learning, .new].contains(status($0.key)) }
            .sorted { (status($0.key) == .learning ? 0 : 1, $0.key) < (status($1.key) == .learning ? 0 : 1, $1.key) }
        words += others.prefix(max(0, 8 - words.count)).map { ["k": $0.key, "t": $0.value.0.text, "line": $0.value.1, "gloss": ""] }
        guard let r = try? await runtime.send(["type": "feed.quiz", "lang": lang, "native": app.nativeLang, "words": words]) else { return }
        let qs = (r.arrayValue ?? []).map {
            Question(key: $0["k"]?.stringValue ?? "", word: $0["t"]?.stringValue ?? "", line: $0["line"]?.stringValue ?? "", answer: $0["answer"]?.stringValue ?? "",
                     choices: ($0["choices"]?.arrayValue ?? []).compactMap(\.stringValue))
        }
        // Not under a finger: the page being swiped to would turn into another one.
        while scrolling { try? await Task.sleep(for: .milliseconds(100)) }
        guard !qs.isEmpty, let i = pages.firstIndex(where: { $0.id == active }) else { return }
        pages.insert(.quiz(Quiz(id: "quiz-" + UUID().uuidString, questions: qs, clips: clips, tapped: tapped.count)), at: i + 1)
    }

    func answer(_ quiz: String, _ key: String, _ choice: String) {
        guard let i = pages.firstIndex(where: { $0.id == quiz }), case .quiz(var q) = pages[i],
              let j = q.questions.firstIndex(where: { $0.key == key }), q.questions[j].picked == nil else { return }
        q.questions[j].picked = choice
        pages[i] = .quiz(q)
        let right = choice == q.questions[j].answer
        UINotificationFeedbackGenerator().notificationOccurred(right ? .success : .error)
        // A miss is a word to learn, whatever it was before.
        if !right, status(key) != .learning { mark(key, .learning) }
    }

    // MARK: channels and saved clips

    func channels() async -> [Channel] {
        let r = try? await runtime.send(["type": "feed.channels", "lang": lang])
        return (r?.arrayValue ?? []).compactMap { v in
            guard let id = v["id"]?.stringValue else { return nil }
            return Channel(id: id, name: v["name"]?.stringValue ?? id, forLearners: v["kind"]?.stringValue == "learn", topic: v["topic"]?.stringValue ?? "",
                           own: v["own"]?.boolValue ?? false, on: !(v["off"]?.boolValue ?? false), known: v["pct"]?.int64Value.map(Int.init))
        }
    }

    func setChannel(_ id: String, on: Bool) async { _ = try? await runtime.send(["type": "feed.channel.set", "lang": lang, "id": id, "off": !on]) }
    func removeChannel(_ id: String) async { _ = try? await runtime.send(["type": "feed.channel.remove", "lang": lang, "id": id]) }

    /// Adds a channel by link or @name; returns its name.
    func addChannel(_ link: String) async throws -> String {
        try await runtime.send(["type": "feed.channel.add", "lang": lang, "link": link])?["name"]?.stringValue ?? link
    }

    func saved() async -> [Clip] {
        let r = try? await runtime.send(["type": "feed.saved", "lang": lang])
        return (r?.arrayValue ?? []).compactMap(Self.clip).map { var c = $0; c.liked = true; return c }
    }
}
