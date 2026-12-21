import Foundation

/// The order cards come up in while studying: the same as the browser's Cards page (src/cards/cards.js).
/// Cards being learned come back as soon as they are due; new ones are spread between the reviews.
/// The schedule itself is the engine's (src/shared/srs.js).
struct StudyQueue: Equatable {
    enum Kind: Equatable { case new, review, learning }

    struct Item: Equatable {
        let id: String
        let kind: Kind
        /// When a card being learned is due.
        var due = Date.distantPast
    }

    /// A card being learned that is due this soon is shown now when nothing else is left.
    static let ahead: TimeInterval = 20 * 60

    private(set) var waiting: [Item]
    private(set) var learning: [Item]
    /// Put back by Undo: comes next.
    private var forced: Item?

    init(review: [String], fresh: [String], learning: [Item]) {
        waiting = Self.mix(review, fresh)
        self.learning = learning
    }

    var count: Int { waiting.count + learning.count + (forced == nil ? 0 : 1) }

    /// When the next card being learned is due.
    var nextDue: Date? { learning.map(\.due).min() }

    static func mix(_ review: [String], _ fresh: [String]) -> [Item] {
        guard !fresh.isEmpty else { return review.map { Item(id: $0, kind: .review) } }
        let every = max(1, review.count / fresh.count)
        var out: [Item] = []
        var r = 0, n = 0
        while r < review.count || n < fresh.count {
            for _ in 0..<every where r < review.count {
                out.append(Item(id: review[r], kind: .review))
                r += 1
            }
            if n < fresh.count {
                out.append(Item(id: fresh[n], kind: .new))
                n += 1
            }
        }
        return out
    }

    mutating func next(now: Date = .now) -> Item? {
        if let f = forced {
            forced = nil
            return f
        }
        learning.sort { $0.due < $1.due }
        if let l = learning.first, l.due <= now { return learning.removeFirst() }
        if !waiting.isEmpty { return waiting.removeFirst() }
        if let l = learning.first, l.due <= now.addingTimeInterval(Self.ahead) { return learning.removeFirst() }
        return nil
    }

    mutating func learn(_ id: String, due: Date) { learning.append(Item(id: id, kind: .learning, due: due)) }

    /// Undo: `item` comes next again, and the card on screen goes back where it was.
    mutating func undo(_ item: Item, onScreen: Item?) {
        learning.removeAll { $0.id == item.id }
        if let on = onScreen, on.id != item.id {
            if on.kind == .learning { learning.append(on) } else { waiting.insert(on, at: 0) }
        }
        forced = item
    }
}

/// The day in up to three steps: a few new words, the cards that are due, some minutes of video.
/// Home shows it, and its little house lights a window for each step that is done.
struct DayPlan: Equatable {
    enum Step: Hashable { case newWords, review, watch }

    struct Entry: Equatable, Identifiable {
        let step: Step
        let done: Bool
        var id: Step { step }
    }

    /// New words a day: few enough to finish, and they come back as cards.
    static let wordsADay = 5

    let entries: [Entry]

    init(newWords: Int, cardsDue: Int, cardsTotal: Int, watched: Double, goalMinutes: Int) {
        var e = [Entry(step: .newWords, done: newWords >= Self.wordsADay)]
        // Before the first card there is nothing to review; without a goal, watching is never "done".
        if cardsTotal > 0 { e.append(Entry(step: .review, done: cardsDue == 0)) }
        if goalMinutes > 0 { e.append(Entry(step: .watch, done: watched >= Double(goalMinutes * 60))) }
        entries = e
    }

    var next: Step? { entries.first { !$0.done }?.step }
    var lights: [Bool] { entries.map(\.done) }
}

/// Which words to offer as new: the ones met in videos first, then the most common ones after the
/// level the person picked. Words with any status are left out.
enum NewWordPicker {
    /// `met`: words from videos, the most met first. `common`: the language's words, most common first.
    static func pick(met: [String], common: [String], levelWords: Int, hasStatus: (String) -> Bool, limit: Int) -> [String] {
        let counted = Set(common.prefix(levelWords))
        var seen = Set<String>()
        let all = met.filter { !counted.contains($0) } + common.dropFirst(levelWords).filter(isWord)
        var out: [String] = []
        for w in all where out.count < limit && !hasStatus(w) && seen.insert(w).inserted { out.append(w) }
        return out
    }

    /// Frequency lists also hold single letters and numbers. (One Chinese or Japanese sign is a word.)
    static func isWord(_ w: String) -> Bool {
        guard let first = w.unicodeScalars.first, w.allSatisfy({ $0.isLetter || $0 == "'" || $0 == "’" || $0 == "-" || $0 == " " }) else { return false }
        return w.count > 1 || (first.value >= 0x3400 && first.value <= 0x9FFF)
    }
}
