import SwiftUI

/// A word to meet, with the line it was heard in when it comes from a video.
struct NewWord: Identifiable, Equatable {
    let word: AppModel.SeenWord
    /// nil while it is on its way, "" when it couldn't be had.
    var meaning: String?
    var lineMeaning = ""
    var id: String { word.key }
}

/// A few new words, one at a time, each with its meaning. Learn It makes a card of the word, so it
/// comes back in Review; I Know It marks it Known, and it isn't offered again. Undo takes the last
/// answer back. A video's recap opens here too, with that video's words.
struct NewWordsView: View {
    var recap: RecapWords?
    @Environment(AppModel.self) private var model
    @State private var words: [NewWord] = []
    @State private var index = 0
    @State private var phase = Phase.loading
    @State private var steps: [Step] = []
    @State private var unsaved = 0
    @State private var about: StudyWord?
    @State private var undoing = false

    private enum Phase: Equatable { case loading, words, done, failed(String) }

    /// An answer, with what the word was before it, so Undo can put it back.
    private struct Step {
        let word: NewWord
        let before: WordEntry?
        /// The card being made (Learn It): its id, "" with none to remove, nil when it couldn't be saved.
        let card: Task<String?, Never>?
    }

    private var lang: String { recap?.lang ?? model.targetLang }
    private var learned: Int { steps.filter { $0.card != nil }.count - unsaved }

    var body: some View {
        Group {
            switch phase {
            case .loading: StudyWaiting {}
            case .failed(let m): StudyWaiting(message: m) { Task { await load() } }
            case .done:
                StudyDone(title: words.isEmpty ? "Nothing new right now" : "Nicely done", detail: summary, celebrate: !steps.isEmpty,
                          undo: steps.isEmpty ? nil : { undo() })
            case .words:
                if words.indices.contains(index) { meet(words[index]) }
            }
        }
        .task { await load() }
        .sensoryFeedback(.selection, trigger: index)
        .sheet(item: $about) { StudySheet(title: $0.word, params: [("w", $0.word), ("l", $0.lang)]) }
    }

    private func meet(_ w: NewWord) -> some View {
        let lang = lang
        return StudyFrame(progress: Double(index) / Double(max(1, words.count))) {
            HStack(spacing: 4) {
                Button { undo() } label: {
                    Image(systemName: "arrow.uturn.backward").font(.body.weight(.semibold)).frame(width: 44, height: 44).contentShape(.rect)
                }
                .disabled(steps.isEmpty || undoing)
                .accessibilityLabel(Text("Undo"))
                .accessibilityIdentifier("new.undo")
                Button { about = StudyWord(word: w.word.spelling, lang: lang) } label: {
                    Image(systemName: "character.book.closed").font(.body.weight(.semibold)).frame(width: 44, height: 44).contentShape(.rect)
                }
                .accessibilityLabel(Text("Look Up"))
            }
        } card: {
            StudyPaper {
                Text(w.word.spelling).font(.system(.largeTitle, weight: .bold)).minimumScaleFactor(0.6)
                SoundButton { Speaker.shared.say(w.word.spelling, lang: lang) }
                meaning(w)
                if !w.word.example.isEmpty {
                    Divider().frame(maxWidth: 120)
                    VStack(spacing: 6) {
                        MarkedLine(line: w.word.example, word: w.word.spelling).font(.title3)
                        if !w.lineMeaning.isEmpty { Text(w.lineMeaning).foregroundStyle(.secondary) }
                    }
                }
            }
            .environment(\.layoutDirection, Language.byCode[lang]?.rtl == true ? .rightToLeft : .leftToRight)
            .id(w.id)
            .transition(.opacity)
        } answers: {
            HStack(spacing: 12) {
                StudyButton(title: "I Know It", strong: false) { know(w) }
                    .accessibilityIdentifier("new.know")
                StudyButton(title: "Learn It", symbol: "plus") { learn(w) }
                    .accessibilityIdentifier("new.learn")
            }
            .disabled(undoing)
        }
        .task(id: w.id) { await explain(w.id) }
    }

    @ViewBuilder private func meaning(_ w: NewWord) -> some View {
        switch w.meaning {
        case nil: ProgressView().frame(height: 30)
        case "":
            Text(Connectivity.shared.offline ? "No translation while you’re offline." : "No translation right now. Try again in a moment.")
                .font(.subheadline).foregroundStyle(.secondary)
        case let m?: Text(m).font(.title2.weight(.semibold))
        }
    }

    private var summary: String {
        if words.isEmpty {
            if recap != nil { return String(localized: "You already know the words from that video. Nice!") }
            return String(localized: "Watch a video, and the words you meet in it show up here.")
        }
        if unsaved > 0 { return inflected("^[\(unsaved) word](inflect: true) couldn’t be saved as cards. They’ll be offered again.") }
        if learned == 0 { return String(localized: "You knew them all.") }
        return inflected("^[\(learned) new word](inflect: true) to remember. You’ll see them again in Review.")
    }

    private func load() async {
        guard words.isEmpty else { return }
        phase = .loading
        if let recap {
            // The video's words not marked yet.
            let statuses = model.words(in: recap.lang)
            words = recap.words.filter { (statuses[$0.key]?.status ?? 0) == 0 }.map { NewWord(word: $0) }
            phase = words.isEmpty ? .done : .words
            return
        }
        do {
            words = try await model.newWords().map { NewWord(word: $0) }
            phase = words.isEmpty ? .done : .words
        } catch {
            phase = .failed(Friendly.message(error))
        }
    }

    /// The meaning of this word, then the next one's, so it is there when its turn comes.
    private func explain(_ id: String) async {
        guard let i = words.firstIndex(where: { $0.id == id }) else { return }
        for k in [i, i + 1] where words.indices.contains(k) && words[k].meaning == nil {
            let w = words[k].word
            let word = await model.meaning(of: w.spelling, from: lang)
            let line = w.example.isEmpty ? "" : await model.meaning(of: w.example, from: lang)
            guard !Task.isCancelled else { return }
            words[k].meaning = word
            words[k].lineMeaning = line
        }
    }

    private func know(_ w: NewWord) {
        let lang = lang
        steps.append(Step(word: w, before: model.words(in: lang)[w.word.key], card: nil))
        model.setStatus(.known, words: [w.word.key], in: lang)
        model.countNewWord(in: lang)
        advance()
    }

    private func learn(_ w: NewWord) {
        let lang = lang
        let before = model.words(in: lang)[w.word.key]
        // Saved while the next word is read.
        let card = Task { () -> String? in
            guard let id = await model.saveCard(w.word, in: lang) else { return nil }
            // Also with "mark as Learning" off in Settings: otherwise it would be offered again.
            if (model.words(in: lang)[w.word.key]?.status ?? 0) == 0 { model.setStatus(.learning, words: [w.word.key], in: lang) }
            model.countNewWord(in: lang)
            return id
        }
        steps.append(Step(word: w, before: before, card: card))
        advance()
    }

    /// Back to the last word, as it was before the answer: its status, and no card for it.
    private func undo() {
        guard !undoing, let last = steps.popLast() else { return }
        let lang = lang
        Speaker.shared.stop()
        if phase == .done {
            withAnimation(.snappy) { phase = .words }
        } else {
            withAnimation(.snappy) { index = max(0, index - 1) }
        }
        let key = last.word.word.key
        let status = last.before?.status ?? 0
        let time = last.before.map(\.ts)
        guard let card = last.card else {
            model.restoreWord(key, status: status, time: time, in: lang, undoKnown: true)
            model.countNewWord(in: lang, by: -1)
            return
        }
        // Wait for the card, then take it back.
        undoing = true
        Task {
            if let id = await card.value {
                await model.undoCard(id: id, word: key, status: status, time: time, in: lang)
                model.countNewWord(in: lang, by: -1)
            } else {
                unsaved = max(0, unsaved - 1)
            }
            undoing = false
        }
    }

    private func advance() {
        Speaker.shared.stop()
        guard index + 1 >= words.count else {
            withAnimation(.snappy) { index += 1 }
            return
        }
        withAnimation(.snappy) { phase = .done }
        let cards = steps.compactMap(\.card)
        Task {
            var failed = 0
            for c in cards where await c.value == nil { failed += 1 }
            unsaved = failed
        }
    }
}

extension AppModel {
    /// The next few words to learn (see NewWordPicker), as many as today still has room for.
    func newWords() async throws -> [SeenWord] {
        let lang = targetLang
        let met = learnNext(in: lang, limit: 200)
        let level = Self.wordLevels[knownLevel(lang)]
        let left = DayPlan.wordsADay - newWordsToday(in: lang)
        // All done and opened again: another handful.
        let limit = left > 0 ? left : DayPlan.wordsADay
        let statuses = words(in: lang)
        func pick(_ common: [String]) -> [String] {
            NewWordPicker.pick(met: met.map(\.key), common: common, levelWords: level, hasStatus: { (statuses[$0]?.status ?? 0) != 0 }, limit: limit)
        }
        var keys = pick([])
        if !isDemo, keys.count < limit || level > 0 {
            // Enough beyond the level to get past the words that are marked already.
            let n = min(Self.wordLevels.last ?? 10_000, level + statuses.count + 300)
            do {
                let r = try await SublingRuntime.shared.send(["type": "words.top", "lang": lang, "n": n])
                keys = pick((r?["words"]?.arrayValue ?? []).compactMap(\.stringValue))
            } catch {
                // Words from videos are enough without the list.
                if keys.isEmpty { throw error }
            }
        }
        let byKey = Dictionary(met.map { ($0.key, $0) }, uniquingKeysWith: { a, _ in a })
        return keys.map { byKey[$0] ?? SeenWord(key: $0, spelling: $0, count: 0) }
    }

    /// A word or a line in the person's own language; "" when it can't be had.
    func meaning(of text: String, from lang: String? = nil) async -> String {
        if isDemo { return DemoData.meanings[text] ?? "" }
        return await translate(text, from: lang ?? targetLang, to: nativeLang)
    }
}
