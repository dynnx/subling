import Foundation
import Observation

/// A review card as the engine keeps it (src/bg/cards.js).
struct StudyCard: Identifiable, Equatable, Sendable {
    let id: String
    let lang: String
    let word: String
    let reading: String
    let sentence: String
    let wordTranslation: String
    let sentenceTranslation: String
    let definition: String
    let notes: String
    let title: String
    let hasVideo: Bool
    let hasImage: Bool
    let hasAudio: Bool
    /// YouTube's still of the video, for a card without a picture of its own.
    let still: URL?
    let state: String
    let due: Date
    let reps: Int
    let suspended: Bool
    /// As it came, for Undo.
    let srs: JSONValue?
    let intro: String

    init?(_ v: JSONValue?) {
        guard let v, let id = v["id"]?.stringValue, !id.isEmpty else { return nil }
        func s(_ k: String) -> String { v[k]?.stringValue ?? "" }
        self.id = id
        lang = s("lang"); word = s("word"); reading = s("reading"); sentence = s("sentence")
        wordTranslation = s("wordTranslation"); sentenceTranslation = s("sentenceTranslation")
        definition = s("definition"); notes = s("notes"); title = s("title")
        hasVideo = !s("url").isEmpty && v["time"]?.doubleValue != nil
        hasImage = v["media"]?["image"]?.boolValue ?? false
        hasAudio = v["media"]?["audio"]?.boolValue ?? false
        let key = s("key")
        still = key.hasPrefix("yt:") ? URL(string: "https://i.ytimg.com/vi/\(key.dropFirst(3))/mqdefault.jpg") : nil
        srs = v["srs"]
        state = v["srs"]?["state"]?.stringValue ?? "new"
        due = Date(timeIntervalSince1970: (v["srs"]?["due"]?.doubleValue ?? 0) / 1000)
        reps = Int(v["srs"]?["reps"]?.int64Value ?? 0)
        suspended = v["suspended"]?.boolValue ?? false
        intro = s("intro")
    }
}

/// Going through the cards that are due, one at a time. Answers go to the engine, which keeps the
/// schedule, counts the day and syncs, the same as when studying in the browser.
@MainActor
@Observable
final class StudySession {
    enum Phase: Equatable { case loading, card, done, failed(String) }

    /// The front a card is shown with (settings.cardsFront).
    enum Front: Equatable { case read, listen, say, gap }

    /// The engine's grades.
    enum Grade: Int { case again = 1, hard, good, easy }

    private(set) var phase = Phase.loading
    private(set) var card: StudyCard?
    private(set) var front = Front.read
    private(set) var picture: String?
    private(set) var revealed = false
    private(set) var answered = 0
    private(set) var remembered = 0
    /// What just happened and is worth a line: a card paused, an answer that wasn't saved.
    private(set) var note: String?
    private(set) var busy = false

    @ObservationIgnored private var queue = StudyQueue(review: [], fresh: [], learning: [])
    private var left = 0
    private var undoable: [Undo] = []
    @ObservationIgnored private var item: StudyQueue.Item?
    @ObservationIgnored private let app: AppModel
    @ObservationIgnored private let runtime = SublingRuntime.shared
    @ObservationIgnored private var demo: [String: StudyCard] = [:]

    private struct Undo {
        let item: StudyQueue.Item
        let previous: StudyCard
        /// nil when the card was paused, not answered.
        let grade: Grade?
        /// The word the answer marked Known.
        let known: JSONValue?
    }

    init(_ app: AppModel) { self.app = app }

    var progress: Double {
        let all = answered + left + (card == nil ? 0 : 1)
        return phase == .done ? 1 : all > 0 ? Double(answered) / Double(all) : 0
    }

    var canUndo: Bool { !undoable.isEmpty && !busy }
    /// Cards that come back a little later today.
    var comingBack: Date? { queue.nextDue }

    func start() async {
        phase = .loading
        if app.isDemo {
            demo = Dictionary(uniqueKeysWithValues: DemoData.studyCards.map { ($0.id, $0) })
            queue = StudyQueue(review: DemoData.studyCards.map(\.id), fresh: [], learning: [])
            return await next()
        }
        do {
            let q = try await runtime.send(["type": "cards.queue", "lang": app.targetLang])
            func ids(_ k: String) -> [String] { (q?[k]?.arrayValue ?? []).compactMap(\.stringValue) }
            var learning: [StudyQueue.Item] = []
            for id in ids("learning") {
                let c = StudyCard(try await runtime.send(["type": "cards.get", "id": id]))
                learning.append(.init(id: id, kind: .learning, due: c?.due ?? .distantPast))
            }
            queue = StudyQueue(review: ids("review"), fresh: ids("fresh"), learning: learning)
            await next()
        } catch {
            phase = .failed(Friendly.message(error))
        }
    }

    private func next() async {
        picture = nil
        while let it = queue.next() {
            let c: StudyCard?
            if app.isDemo {
                c = demo[it.id]
            } else {
                do { c = StudyCard(try await runtime.send(["type": "cards.get", "id": it.id])) } catch {
                    phase = .failed(Friendly.message(error))
                    return
                }
            }
            // Removed or paused meanwhile, here or on another device.
            guard let c, !c.suspended else { continue }
            item = it
            front = frontFor(c)
            revealed = false
            card = c
            left = queue.count
            phase = .card
            loadPicture(c)
            if front == .listen || (front == .read && c.hasAudio && autoplay) { play() }
            return
        }
        item = nil
        card = nil
        left = queue.count
        phase = .done
    }

    private var autoplay: Bool { app.setting("cardsAutoplay")?.boolValue ?? true }

    private func frontFor(_ c: StudyCard) -> Front {
        let hasMeaning = !c.sentenceTranslation.isEmpty || !c.wordTranslation.isEmpty
        let hasGap = !c.word.isEmpty && c.sentence.count > c.word.count && c.sentence.range(of: c.word, options: .caseInsensitive) != nil
        switch app.string("cardsFront", default: "read") {
        case "listen": return .listen
        case "say": return hasMeaning ? .say : .read
        case "gap": return hasGap ? .gap : .read
        case "mix":
            var ways: [Front] = [.read, .listen]
            if hasGap { ways.append(.gap) }
            if hasMeaning { ways.append(.say) }
            // Another way each time the card comes back.
            let seed = c.id.unicodeScalars.reduce(0) { ($0 &* 31 &+ Int($1.value)) & 0xFFFF }
            return ways[(seed + c.reps) % ways.count]
        default: return .read
        }
    }

    private func loadPicture(_ c: StudyCard) {
        if !c.hasImage || app.isDemo {
            picture = app.isDemo ? DemoData.studyPicture(c.id) : c.still?.absoluteString
            return
        }
        Task {
            let m = try? await runtime.send(["type": "cards.media", "id": c.id])
            guard card?.id == c.id else { return }
            picture = m?["image"]?.stringValue ?? c.still?.absoluteString
        }
    }

    func reveal() {
        guard phase == .card, !revealed else { return }
        revealed = true
        note = nil
        if front == .say || front == .gap { play() }
    }

    /// The line's own sound when the card has it, else a voice.
    func play() {
        guard let c = card else { return }
        let text = c.sentence.isEmpty ? c.word : c.sentence
        guard c.hasAudio, !app.isDemo else { return Speaker.shared.say(text, lang: c.lang) }
        Task {
            do {
                let a = try await runtime.send(["type": "cards.media", "id": c.id])?["audio"]
                guard card?.id == c.id else { return }
                guard let data = a?["data"]?.stringValue, !data.isEmpty else { return Speaker.shared.say(text, lang: c.lang) }
                let ext = a?["ext"]?.stringValue ?? "webm"
                let type = ["mp3": "mpeg", "m4a": "mp4", "aac": "aac", "ogg": "ogg", "wav": "wav"][ext] ?? "webm"
                _ = try await runtime.send(["type": "audio.play", "data": data, "mime": "audio/\(type)"])
            } catch {
                if card?.id == c.id { Speaker.shared.say(text, lang: c.lang) }
            }
        }
    }

    func answer(_ g: Grade) async {
        guard let c = card, let it = item, revealed, !busy else { return }
        busy = true
        defer { busy = false }
        note = nil
        var known: JSONValue?
        if app.isDemo {
            if g == .again { queue.learn(c.id, due: .now) }
        } else {
            do {
                let r = try await runtime.send(["type": "cards.grade", "id": c.id, "grade": g.rawValue])
                known = r?["known"]
                if r?["leech"]?.boolValue == true {
                    note = String(localized: "“\(c.word.isEmpty ? c.sentence : c.word)” keeps slipping away, so it’s paused for now.")
                } else if let n = StudyCard(r?["card"]), ["learning", "relearning"].contains(n.state) {
                    queue.learn(n.id, due: n.due)
                }
            } catch {
                note = Friendly.message(error)
                return
            }
        }
        undoable.append(Undo(item: it, previous: c, grade: g, known: known))
        answered += 1
        if g != .again { remembered += 1 }
        await next()
    }

    /// The card stops coming up until it is resumed from the list of cards.
    func pause() async {
        guard let c = card, let it = item, !busy else { return }
        busy = true
        defer { busy = false }
        do {
            if !app.isDemo { _ = try await runtime.send(["type": "cards.update", "id": c.id, "patch": ["suspended": true]]) }
            undoable.append(Undo(item: it, previous: c, grade: nil, known: nil))
            await next()
        } catch {
            note = Friendly.message(error)
        }
    }

    func undo() async {
        guard let u = undoable.last, !busy else { return }
        busy = true
        defer { busy = false }
        note = nil
        if !app.isDemo {
            do {
                var patch: [String: Any] = ["intro": u.previous.intro, "suspended": false]
                if let d = try u.previous.srs?.data() { patch["srs"] = try JSONSerialization.jsonObject(with: d) }
                var m: [String: Any] = ["type": "cards.update", "id": u.previous.id, "patch": patch]
                if let g = u.grade { m["undone"] = g.rawValue }
                _ = try await runtime.send(m)
                // The word it marked Known goes back to what it was.
                if let k = u.known, let word = k["word"]?.stringValue, let lang = k["lang"]?.stringValue {
                    var back: [String: Any] = ["type": "words.restore", "lang": lang, "word": word, "status": Int(k["was"]?.int64Value ?? 0), "undoKnown": true]
                    if let t = k["time"]?.doubleValue { back["time"] = t }
                    _ = try? await runtime.send(back)
                }
            } catch {
                note = Friendly.message(error)
                return
            }
        }
        undoable.removeLast()
        if let g = u.grade {
            answered = max(0, answered - 1)
            if g != .again { remembered = max(0, remembered - 1) }
        }
        queue.undo(u.item, onScreen: item)
        await next()
    }

    /// Plays the card's moment of the video in Watch.
    func watch() {
        guard let c = card, c.hasVideo, !app.isDemo else { return }
        Task { _ = try? await runtime.send(["type": "cards.open", "id": c.id]) }
    }
}
