import Foundation
import OSLog
import WebKit

/// Finds TikTok videos. TikTok has no open API and its pages arrive empty to a plain download (the
/// list is filled in by the page's own script), so a hidden web view opens TikTok's own page (a tag
/// or a creator, as an iPhone sees it) and a script in it passes on the page's API answers as they
/// come. Its search page shows the For You feed to an iPhone and asks a computer to sign in.
/// Nothing is shown and nothing is tapped; when TikTok asks for a login or a puzzle, the page is left.
@MainActor
final class TikTokSource: NSObject, TikTokFinding {
    enum Failure: LocalizedError {
        case timedOut, blocked, nothing
        var errorDescription: String? {
            switch self {
            case .timedOut: String(localized: "TikTok didn't answer in time.")
            case .blocked: String(localized: "TikTok asked to sign in or solve a puzzle, so Subling left it.")
            case .nothing: String(localized: "TikTok had no videos for these interests.")
            }
        }
    }

    static let log = Logger(subsystem: "io.github.dynnx.subling", category: "tiktok")
    /// One web view, one page at a time.
    static let shared = TikTokSource()

    /// Seconds to wait for a page's first videos.
    var timeout: TimeInterval = 15
    /// TikTok's cookies live here (and the direct video addresses need them).
    let dataStore: WKWebsiteDataStore

    private var webView: WKWebView?
    private var captured: [[String: Any]] = []
    private var blocked = false

    override init() {
        dataStore = WKWebsiteDataStore(forIdentifier: UUID(uuidString: "5B1D7C2E-7A11-4C1B-9F1E-71C70C0FFEE1")!)
        super.init()
    }

    // MARK: TikTokFinding

    func find(interests: [String], lang: String, count: Int, exclude: Set<String>) async throws -> [TikTokItem] {
        let base = Self.base(lang)
        let picks = (interests.isEmpty ? ["gaming"] : interests).shuffled()
        let perTopic = max(2, Int((Double(count) / Double(picks.count)).rounded(.up)))
        var found: [(item: TikTokItem, rank: Int)] = []
        var leftovers: [(item: TikTokItem, rank: Int)] = []
        var lastError: Error = Failure.nothing
        var opened = 0
        for topic in picks where found.count < count {
            var mine = 0
            for page in Self.pages(for: topic, lang: base) where mine < perTopic && found.count < count {
                let raw: [[String: Any]]
                if let hit = cache[page], Date().timeIntervalSince(hit.at) < 15 * 60 {
                    raw = hit.items
                } else {
                    // At most three pages a call: each takes a few seconds.
                    guard opened < 3 else { break }
                    opened += 1
                    do {
                        raw = try await capture(page)
                        cache[page] = (Date(), raw)
                    } catch {
                        Self.log.error("\(page.absoluteString, privacy: .public): \(error.localizedDescription, privacy: .public)")
                        lastError = error
                        continue
                    }
                }
                let have = Set(found.map(\.item.id))
                let fresh = raw.compactMap { r -> (item: TikTokItem, rank: Int)? in
                    guard let item = Self.item(r, topic: topic), !exclude.contains(item.id), !have.contains(item.id),
                          let rank = Self.rank(r, item: item, lang: base) else { return nil }
                    return (item, rank)
                }
                // TikTok's order within a rank, which keeps the popular ones first.
                let best = fresh.enumerated().sorted { ($0.element.rank, $0.offset) < ($1.element.rank, $1.offset) }.map(\.element)
                let take = Array(best.prefix(perTopic - mine))
                leftovers += best.dropFirst(take.count)
                Self.log.info("\(page.absoluteString, privacy: .public): \(raw.count) videos, \(fresh.count) in the language and new, took \(take.count)")
                found += take
                mine += take.count
            }
        }
        // Short (a topic found nothing new): more of what the others found.
        for extra in leftovers where found.count < count && !found.contains(where: { $0.item.id == extra.item.id }) { found.append(extra) }
        if found.isEmpty { throw lastError }
        // Videos with TikTok's own captions in the language first.
        return found.enumerated().sorted { ($0.element.rank, $0.offset) < ($1.element.rank, $1.offset) }.prefix(count).map(\.element.item)
    }

    /// One video, found again on its own page ("tt:<id>"): a fresh address for it, its captions.
    func item(id: String, author: String?) async throws -> TikTokItem {
        let numeric = (id.hasPrefix("tt:") ? String(id.dropFirst(3)) : id).filter(\.isNumber)
        let who = (author ?? "").filter { $0.isLetter || $0.isNumber || $0 == "." || $0 == "_" }
        guard !numeric.isEmpty, let page = URL(string: "https://www.tiktok.com/@\(who)/video/\(numeric)") else { throw Failure.nothing }
        let raw = try await capture(page)
        guard let found = raw.first(where: { Self.string($0["id"]) == numeric }), let item = Self.item(found, topic: "") else { throw Failure.nothing }
        return item
    }

    /// A creator's latest videos (for channels the person follows: "tt:<uniqueId>").
    func videos(of creator: String, lang: String, count: Int, exclude: Set<String>) async throws -> [TikTokItem] {
        let name = creator.hasPrefix("tt:") ? String(creator.dropFirst(3)) : creator
        let clean = name.trimmingCharacters(in: CharacterSet(charactersIn: "@")).filter { $0.isLetter || $0.isNumber || $0 == "." || $0 == "_" }
        guard !clean.isEmpty, let page = URL(string: "https://www.tiktok.com/@\(clean)") else { throw Failure.nothing }
        let raw: [[String: Any]]
        if let hit = cache[page], Date().timeIntervalSince(hit.at) < 15 * 60 { raw = hit.items } else {
            raw = try await capture(page)
            cache[page] = (Date(), raw)
        }
        let items = raw.compactMap { Self.item($0, topic: "") }.filter { !exclude.contains($0.id) }
        if items.isEmpty { throw Failure.nothing }
        return Array(items.prefix(count))
    }

    /// The pages seen lately (a page is asked again only after a while).
    private var cache: [URL: (at: Date, items: [[String: Any]])] = [:]

    static func base(_ lang: String) -> String {
        String(lang.lowercased().replacingOccurrences(of: "_", with: "-").split(separator: "-").first ?? "")
    }

    /// How well a video fits the language: 0 TikTok has captions of its speech in it, 1 its text is
    /// in it, 2 nothing says; nil when it's in another language.
    static func rank(_ raw: [String: Any], item: TikTokItem, lang: String) -> Int? {
        if item.captions[lang] != nil { return 0 }
        // Captions of the speech (not translations) in other languages only: spoken in another one.
        if !item.captions.isEmpty { return nil }
        let text = (raw["textLanguage"] as? String)?.lowercased() ?? ""
        if text == lang { return 1 }
        if text.isEmpty || text == "un" { return 2 }
        return nil
    }

    func captions(for item: TikTokItem, lang: String) async -> String? {
        guard let url = item.captions[lang.lowercased()] else { return nil }
        var req = URLRequest(url: url, timeoutInterval: 15)
        req.setValue("https://www.tiktok.com/", forHTTPHeaderField: "Referer")
        req.setValue(Self.userAgent, forHTTPHeaderField: "User-Agent")
        guard let (data, resp) = try? await URLSession.shared.data(for: req),
              (resp as? HTTPURLResponse)?.statusCode == 200,
              let text = String(data: data, encoding: .utf8), text.contains("-->") else { return nil }
        return text
    }

    /// TikTok's cookies for a direct video address (playAddr only plays with them).
    func cookieHeader(for url: URL) async -> String? {
        let all = await dataStore.httpCookieStore.allCookies()
        let host = url.host ?? ""
        let matching = all.filter { c in
            let d = c.domain.hasPrefix(".") ? String(c.domain.dropFirst()) : c.domain
            return host == d || host.hasSuffix("." + d) || d.hasSuffix("tiktok.com")
        }
        guard !matching.isEmpty else { return nil }
        return HTTPCookie.requestHeaderFields(with: matching)["Cookie"]
    }

    // MARK: pages

    /// Mobile Safari's own name; TikTok's mobile pages load their lists with it.
    static let userAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1"

    /// TikTok's tag pages for an interest in a language (its search page wants a login; its creator
    /// pages work too but would need a list of creators per language).
    static func pages(for topic: String, lang: String) -> [URL] {
        tagNames(for: topic, lang: lang).compactMap { t in
            t.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed).flatMap { URL(string: "https://www.tiktok.com/tag/\($0)") }
        }
    }

    static func tagNames(for topic: String, lang: String) -> [String] {
        let tag = tags[topic] ?? topic.filter { $0.isLetter || $0.isNumber }
        var out: [String] = []
        if lang == "en" {
            out = [tag] + (englishExtra[topic].map { [$0] } ?? [])
        } else if games[topic] != nil {
            out = (localGames[lang]?[topic].map { [$0] } ?? []) + (tagSuffixes[lang] ?? languageWord[lang].map { [$0] } ?? []).map { tag + $0 }
        } else {
            if let own = topicWords[topic]?[lang] { out.append(own) }
            if let suffix = (tagSuffixes[lang] ?? languageWord[lang].map { [$0] })?.first { out.append(tag + suffix) }
        }
        // Tags have no spaces or apostrophes.
        let cleaned = out.map { $0.lowercased().filter { !$0.isWhitespace && $0 != "'" && $0 != "’" } }
        var seen = Set<String>()
        return cleaned.filter { !$0.isEmpty && seen.insert($0).inserted }
    }

    /// What people add to a tag to say the language ("valorantespañol", "valorantfr").
    static let tagSuffixes: [String: [String]] = [
        "es": ["español", "latam"], "fr": ["fr", "france"], "de": ["deutsch", "de"], "it": ["ita", "italia"], "pt": ["brasil", "br"],
        "ru": ["рус", "ru"], "tr": ["türkiye", "tr"], "pl": ["polska", "pl"], "nl": ["nederland", "nl"], "ar": ["عربي", "arab"],
        "id": ["indonesia", "id"], "vi": ["vietnam", "vn"], "th": ["ไทย", "thailand"], "uk": ["україна", "ua"], "sv": ["sverige", "se"],
        "ja": ["日本"], "ko": ["한국"], "zh": ["中文"], "hi": ["india", "hindi"],
    ]

    /// The games' own names where people don't write them in Latin letters.
    static let localGames: [String: [String: String]] = [
        "ja": ["valorant": "ヴァロラント", "fortnite": "フォートナイト", "minecraft": "マイクラ", "apex": "エーペックス", "lol": "リーグオブレジェンド", "cs2": "cs2"],
        "ko": ["valorant": "발로란트", "fortnite": "포트나이트", "minecraft": "마인크래프트", "apex": "에이펙스", "lol": "롤", "cs2": "카스"],
        "zh": ["valorant": "无畏契约", "fortnite": "堡垒之夜", "minecraft": "我的世界", "apex": "apex英雄", "lol": "英雄联盟", "cs2": "cs2"],
    ]

    static let englishExtra: [String: String] = [
        "valorant": "valorantclips", "cs2": "cs2clips", "fortnite": "fortniteclips", "minecraft": "minecraftmemes", "lol": "leagueoflegendsclips",
        "apex": "apexlegendsclips", "streamers": "twitchclips", "gaming": "gamingclips",
    ]

    /// A computer's Safari, for pages the phone's page doesn't fill.
    static let desktopAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15"

    #if DEBUG
    func probe(_ url: URL, desktop: Bool) async throws -> [TikTokItem] {
        try await capture(url, desktop: desktop).compactMap { Self.item($0, topic: "probe") }
    }
    #endif

    /// One page at a time in the one web view: callers wait their turn.
    private var turn: Task<Void, Never>?

    /// Opens a page and returns the videos (raw JSON objects) its API answers held.
    private func capture(_ url: URL, desktop: Bool = false) async throws -> [[String: Any]] {
        let before = turn
        let job = Task { @MainActor () -> Result<[[String: Any]], Error> in
            await before?.value
            do { return .success(try await self.open(url, desktop: desktop)) } catch { return .failure(error) }
        }
        turn = Task { _ = await job.value }
        return try await job.value.get()
    }

    private func open(_ url: URL, desktop: Bool) async throws -> [[String: Any]] {
        let wv = webView ?? makeWebView()
        wv.customUserAgent = desktop ? Self.desktopAgent : Self.userAgent
        captured = []
        blocked = false
        wv.load(URLRequest(url: url))
        let started = Date()
        // The first answer, then a little longer (and a scroll) for the rest of the list.
        while Date().timeIntervalSince(started) < timeout {
            await wait(0.5)
            if blocked { break }
            if !captured.isEmpty {
                // The rest of the first answers (a page often asks twice), and a scroll for more.
                _ = try? await wv.evaluateJavaScript("window.scrollTo(0, document.body.scrollHeight); 1")
                await wait(1.5)
                if captured.count < 10 { await wait(2) }
                break
            }
        }
        wv.stopLoading()
        let items = captured
        captured = []
        // Leave the page so nothing keeps playing or loading.
        wv.loadHTMLString("<html></html>", baseURL: nil)
        if items.isEmpty { throw blocked ? Failure.blocked : Failure.timedOut }
        return items
    }

    private func wait(_ s: Double) async {
        try? await Task.sleep(nanoseconds: UInt64(s * 1_000_000_000))
    }

    private func makeWebView() -> WKWebView {
        let c = WKWebViewConfiguration()
        c.websiteDataStore = dataStore
        c.allowsInlineMediaPlayback = true
        // The page's own videos stay still.
        c.mediaTypesRequiringUserActionForPlayback = .all
        let ucc = c.userContentController
        ucc.addUserScript(WKUserScript(source: Self.hook, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page))
        ucc.add(Handler(self), contentWorld: .page, name: "slTikTok")
        let wv = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 844), configuration: c)
        wv.silenceInSimulator()
        wv.customUserAgent = Self.userAgent
        wv.navigationDelegate = self
        #if DEBUG
        wv.isInspectable = true
        #endif
        webView = wv
        return wv
    }

    fileprivate func received(_ body: Any) {
        guard let m = body as? [String: Any] else { return }
        if m["kind"] as? String == "blocked" {
            Self.log.info("TikTok shows a login or puzzle: \(m["what"] as? String ?? "", privacy: .public)")
            blocked = true
            return
        }
        guard let text = m["text"] as? String, let data = text.data(using: .utf8),
              let json = try? JSONSerialization.jsonObject(with: data) else { return }
        var found: [[String: Any]] = []
        Self.collect(json, into: &found)
        Self.log.info("answer \((m["url"] as? String ?? "").prefix(90), privacy: .public): \(found.count) videos")
        for f in found {
            guard let id = Self.string(f["id"]), !captured.contains(where: { Self.string($0["id"]) == id }) else { continue }
            captured.append(f)
        }
    }

    // MARK: parsing (pure)

    /// Every object that looks like a TikTok video (id, author, video), at any depth.
    static func collect(_ v: Any, into out: inout [[String: Any]]) {
        if let d = v as? [String: Any] {
            if string(d["id"]) != nil, d["video"] is [String: Any], d["author"] != nil {
                out.append(d)
                return
            }
            for (_, x) in d { collect(x, into: &out) }
        } else if let a = v as? [Any] {
            for x in a { collect(x, into: &out) }
        }
    }

    static func string(_ v: Any?) -> String? {
        if let s = v as? String, !s.isEmpty { return s }
        if let n = v as? NSNumber { return n.stringValue }
        return nil
    }

    static func item(_ d: [String: Any], topic: String) -> TikTokItem? {
        guard let id = string(d["id"]), id.allSatisfy(\.isNumber), let video = d["video"] as? [String: Any] else { return nil }
        // Photo posts and lives aren't videos to watch here.
        if d["imagePost"] != nil { return nil }
        let author = d["author"] as? [String: Any]
        let uniqueId = string(author?["uniqueId"]) ?? string(d["author"]) ?? ""
        var captions: [String: URL] = [:]
        for s in video["subtitleInfos"] as? [[String: Any]] ?? [] {
            // Machine translations don't match what's said.
            if (s["Source"] as? String)?.uppercased() == "MT" { continue }
            guard let name = s["LanguageCodeName"] as? String, let u = string(s["Url"]).flatMap(URL.init(string:)),
                  let code = langCode(name) else { continue }
            if captions[code] == nil { captions[code] = u }
        }
        let play = string(video["playAddr"]) ?? string(video["downloadAddr"])
        return TikTokItem(id: "tt:" + id, author: uniqueId, authorName: string(author?["nickname"]) ?? uniqueId,
                          title: string(d["desc"]) ?? "", at: (d["createTime"] as? NSNumber)?.doubleValue ?? Double(string(d["createTime"]) ?? "") ?? 0,
                          topic: topic, captions: captions, playURL: play.flatMap(URL.init(string:)))
    }

    /// TikTok's caption language ("eng-US", "spa-ES", "cmn-Hans-CN") → the app's code ("en", "es", "zh").
    static func langCode(_ name: String) -> String? {
        let head = name.split(separator: "-").first.map { String($0).lowercased() } ?? ""
        if head.count == 2 { return head }
        let three: [String: String] = [
            "eng": "en", "spa": "es", "fra": "fr", "fre": "fr", "deu": "de", "ger": "de", "ita": "it", "por": "pt", "jpn": "ja",
            "kor": "ko", "cmn": "zh", "zho": "zh", "chi": "zh", "yue": "zh", "rus": "ru", "ara": "ar", "hin": "hi", "tur": "tr",
            "vie": "vi", "ind": "id", "tha": "th", "nld": "nl", "dut": "nl", "pol": "pl", "swe": "sv", "ukr": "uk", "ell": "el",
            "heb": "he", "msa": "ms", "fil": "tl", "tgl": "tl", "ces": "cs", "ron": "ro", "hun": "hu", "dan": "da", "nor": "no",
            "nob": "no", "fin": "fi",
        ]
        return three[head]
    }

    // MARK: what to look for

    static let tags: [String: String] = [
        "valorant": "valorant", "cs2": "cs2", "fortnite": "fortnite", "minecraft": "minecraft", "lol": "leagueoflegends",
        "apex": "apexlegends", "streamers": "streamerclips", "gaming": "gaming", "sports": "sports", "soccer": "football",
        "basketball": "basketball", "cars": "cars", "tech": "tech", "anime": "anime", "music": "music", "comedy": "comedy",
        "food": "food", "travel": "travel", "science": "science", "learn": "learnontiktok", "language": "languagelearning",
        "culture": "culture", "news": "news",
    ]

    /// The language's own name, for tags of languages without a known suffix.
    static let languageWord: [String: String] = [
        "es": "español", "fr": "français", "de": "deutsch", "it": "italiano", "pt": "português", "ja": "日本語", "ko": "한국어",
        "zh": "中文", "ru": "русский", "ar": "عربي", "hi": "हिंदी", "tr": "türkçe", "vi": "tiếng việt", "id": "indonesia",
        "th": "ภาษาไทย", "nl": "nederlands", "pl": "polski", "sv": "svenska", "uk": "українською",
    ]

    /// The topics' own tags in the languages people learn most; games keep their names.
    static let topicWords: [String: [String: String]] = [
        "streamers": ["en": "streamer clips", "es": "clips streamers", "fr": "clips streamer", "de": "streamer clips", "it": "clip streamer", "pt": "clipes streamer", "ja": "配信者 切り抜き", "ko": "스트리머 클립", "zh": "主播 精彩"],
        "gaming": ["en": "gaming", "es": "videojuegos", "fr": "jeux vidéo", "de": "gaming deutsch", "it": "videogiochi", "pt": "jogos", "ja": "ゲーム実況", "ko": "게임", "zh": "游戏"],
        "sports": ["en": "sports highlights", "es": "deportes", "fr": "sport", "de": "sport", "it": "sport", "pt": "esportes", "ja": "スポーツ", "ko": "스포츠", "zh": "体育"],
        "soccer": ["en": "soccer", "es": "fútbol", "fr": "football", "de": "fußball", "it": "calcio", "pt": "futebol", "ja": "サッカー", "ko": "축구", "zh": "足球"],
        "basketball": ["en": "basketball", "es": "baloncesto", "fr": "basket", "de": "basketball", "it": "basket", "pt": "basquete", "ja": "バスケ", "ko": "농구", "zh": "篮球"],
        "cars": ["en": "cars", "es": "coches", "fr": "voitures", "de": "autos", "it": "auto", "pt": "carros", "ja": "車", "ko": "자동차", "zh": "汽车"],
        "tech": ["en": "tech", "es": "tecnología", "fr": "technologie", "de": "technik", "it": "tecnologia", "pt": "tecnologia", "ja": "ガジェット", "ko": "테크", "zh": "科技"],
        "anime": ["en": "anime", "es": "anime", "fr": "anime", "de": "anime", "it": "anime", "pt": "anime", "ja": "アニメ", "ko": "애니", "zh": "动漫"],
        "music": ["en": "music", "es": "música", "fr": "musique", "de": "musik", "it": "musica", "pt": "música", "ja": "音楽", "ko": "음악", "zh": "音乐"],
        "comedy": ["en": "comedy", "es": "humor", "fr": "humour", "de": "comedy", "it": "comici", "pt": "humor", "ja": "お笑い", "ko": "코미디", "zh": "搞笑"],
        "food": ["en": "food", "es": "comida", "fr": "cuisine", "de": "essen", "it": "cucina", "pt": "comida", "ja": "料理", "ko": "음식", "zh": "美食"],
        "travel": ["en": "travel", "es": "viajes", "fr": "voyage", "de": "reisen", "it": "viaggi", "pt": "viagem", "ja": "旅行", "ko": "여행", "zh": "旅行"],
        "science": ["en": "science", "es": "ciencia", "fr": "science", "de": "wissenschaft", "it": "scienza", "pt": "ciência", "ja": "科学", "ko": "과학", "zh": "科学"],
        "learn": ["en": "learn something", "es": "aprende", "fr": "apprendre", "de": "lernen", "it": "imparare", "pt": "aprenda", "ja": "雑学", "ko": "상식", "zh": "知识"],
        "language": ["en": "english slang", "es": "aprender español", "fr": "apprendre le français", "de": "deutsch lernen", "it": "imparare l'italiano", "pt": "aprender português", "ja": "日本語 勉強", "ko": "한국어 공부", "zh": "学中文"],
        "culture": ["en": "culture", "es": "cultura", "fr": "culture", "de": "kultur", "it": "cultura", "pt": "cultura", "ja": "文化", "ko": "문화", "zh": "文化"],
        "news": ["en": "news", "es": "noticias", "fr": "actualités", "de": "nachrichten", "it": "notizie", "pt": "notícias", "ja": "ニュース", "ko": "뉴스", "zh": "新闻"],
    ]

    static let games: [String: String] = [
        "valorant": "valorant", "cs2": "cs2", "fortnite": "fortnite", "minecraft": "minecraft", "lol": "league of legends", "apex": "apex legends",
    ]

    // MARK: the page's side

    /// Passes on the JSON answers of TikTok's list APIs, and says when a login or puzzle shows.
    static let hook = #"""
    (() => {
      const post = (m) => { try { window.webkit.messageHandlers.slTikTok.postMessage(m); } catch (e) {} };
      // The page's list only; the For You answers it also loads are someone else's taste.
      const wanted = (u) => /\/api\/(search\/item|search\/general|challenge\/item_list|post\/item_list)/.test(String(u || ''));
      const _fetch = window.fetch;
      window.fetch = function (input, init) {
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        const p = _fetch.apply(this, arguments);
        if (wanted(url)) p.then((r) => r.clone().text().then((text) => post({ kind: 'api', url, text }))).catch(() => {});
        return p;
      };
      const open = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function (method, url) {
        this.__slUrl = url;
        return open.apply(this, arguments);
      };
      const send = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.send = function () {
        if (wanted(this.__slUrl)) {
          this.addEventListener('load', () => {
            try {
              const text = this.responseType === '' || this.responseType === 'text' ? this.responseText : JSON.stringify(this.response);
              post({ kind: 'api', url: String(this.__slUrl), text });
            } catch (e) {}
          });
        }
        return send.apply(this, arguments);
      };
      // The page's own first data, when it carries videos.
      document.addEventListener('DOMContentLoaded', () => {
        for (const id of ['__UNIVERSAL_DATA_FOR_REHYDRATION__', 'SIGI_STATE', '__NEXT_DATA__']) {
          const s = document.getElementById(id);
          if (s && s.textContent) post({ kind: 'api', url: id, text: s.textContent });
        }
      });
      // A login wall or a puzzle: say so, never touch it.
      let told = false;
      const check = () => {
        if (told) return;
        const captcha = document.querySelector('#captcha-verify-container, .captcha_verify_container, [class*="captcha"], iframe[src*="captcha"]');
        const login = document.querySelector('[data-e2e="login-modal"], #loginContainer');
        if (captcha || login) {
          told = true;
          post({ kind: 'blocked', what: captcha ? 'captcha' : 'login' });
        }
      };
      setInterval(check, 700);
    })();
    """#
}

extension TikTokSource: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        // Only TikTok's pages (and their frames); never an app link out.
        guard let url = action.request.url else { return .cancel }
        if url.scheme == "about" || url.scheme == "https" || url.scheme == "http" { return .allow }
        return .cancel
    }
}

/// A web view keeps its message handlers; this one doesn't keep the source.
private final class Handler: NSObject, WKScriptMessageHandler {
    weak var source: TikTokSource?
    init(_ s: TikTokSource) { source = s }
    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        let body = message.body
        MainActor.assumeIsolated { source?.received(body) }
    }
}
