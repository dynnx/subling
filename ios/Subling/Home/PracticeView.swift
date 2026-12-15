import SwiftUI

/// Words and saved lines to go through once, without cards: your recent lookups, or the words of the
/// video that just ended (the recap's Practise leaves them in storage.local practiceSet).
struct PracticeSet: Identifiable, Equatable {
    struct Item: Identifiable, Equatable {
        let id = UUID()
        /// nil for a saved line.
        let word: String?
        let sentence: String
        var translation = ""
        let source: String
        let lang: String
        /// Came back once after Again.
        var repeated = false
    }

    let id = UUID()
    let items: [Item]

    /// Same choice as the browser's home page: words not known yet, the ones being learned first,
    /// then some saved lines.
    @MainActor
    static func recent(_ lookups: [HomeModel.Lookup], model: AppModel) -> PracticeSet {
        let lang = model.targetLang
        let statuses = model.words(in: lang)
        var seen = Set<String>()
        var words: [(Item, Bool)] = []
        for l in lookups where l.lang == lang {
            let key = WordNormalizer.normalize(l.word, lang: lang)
            let status = statuses[key]?.status ?? 0
            guard !key.isEmpty, status < WordStatus.known.rawValue, seen.insert(key).inserted else { continue }
            words.append((Item(word: l.word, sentence: l.sentence, source: l.title, lang: lang), status == WordStatus.learning.rawValue))
        }
        let picked = (words.filter(\.1) + words.filter { !$0.1 }).prefix(15).map(\.0)
        let lines = model.doc.liveBookmarks.filter { $0.lang == lang && !$0.text.isEmpty }.prefix(max(3, 20 - picked.count))
            .map { Item(word: nil, sentence: $0.text, translation: $0.translation, source: $0.title, lang: lang) }
        return PracticeSet(items: picked + lines)
    }

    /// What a video's recap left to practise, taken once and only while it is fresh.
    @MainActor
    static func fromVideo(_ runtime: SublingRuntime) -> PracticeSet? {
        guard let set = runtime.store.value("local", "practiceSet"), let list = set["words"]?.arrayValue else { return nil }
        runtime.setStorage("local", ["practiceSet": "null"])
        guard Date().timeIntervalSince1970 * 1000 - (set["at"]?.doubleValue ?? 0) < 3_600_000 else { return nil }
        let lang = set["lang"]?.stringValue ?? "", title = set["title"]?.stringValue ?? ""
        let items = list.compactMap { w -> Item? in
            guard let word = w["word"]?.stringValue, !word.isEmpty else { return nil }
            return Item(word: word, sentence: w["sentence"]?.stringValue ?? "", source: title, lang: lang)
        }
        return items.isEmpty ? nil : PracticeSet(items: items)
    }
}

/// One word or line at a time: think, show the answer, say how it went. Marking a word sets its status.
struct PracticeSheet: View {
    let set: PracticeSet
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    private enum Grade { case again, learning, known }
    private struct Answer: Equatable { var word = ""; var sentence = ""; var failed = false }

    @State private var queue: [PracticeSet.Item]
    @State private var index = 0
    @State private var revealed = false
    @State private var answers: [UUID: Answer] = [:]
    @State private var known = 0
    @State private var again = 0

    init(set: PracticeSet) {
        self.set = set
        _queue = State(initialValue: set.items)
    }

    private var item: PracticeSet.Item? { index < queue.count ? queue[index] : nil }

    var body: some View {
        NavigationStack {
            Group {
                if let item { question(item) } else { summary }
            }
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Color(.systemGroupedBackground))
            .navigationTitle(item == nil ? String(localized: "Practice") : String(localized: "\(index + 1) of \(queue.count)"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } }
            }
            .sensoryFeedback(.selection, trigger: index)
        }
    }

    private func question(_ item: PracticeSet.Item) -> some View {
        ScrollView {
            VStack(spacing: 18) {
                if let word = item.word {
                    Text(word).font(.largeTitle.weight(.bold))
                    if !item.sentence.isEmpty { Text(item.sentence).font(.title3).foregroundStyle(.secondary) }
                } else {
                    Text(item.sentence).font(.title2.weight(.semibold))
                }
                if !item.source.isEmpty { Text(item.source).font(.footnote).foregroundStyle(.tertiary).lineLimit(2) }
                if revealed {
                    Divider().padding(.vertical, 4)
                    answer(item)
                }
            }
            .environment(\.layoutDirection, Language.byCode[item.lang]?.rtl == true ? .rightToLeft : .leftToRight)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
            .padding(24)
            .padding(.top, 40)
        }
        .scrollBounceBehavior(.basedOnSize)
        .safeAreaInset(edge: .bottom) { buttons(item).padding(.horizontal, 20).padding(.vertical, 12) }
        // Started right away: usually there by the time it is asked for.
        .task(id: item.id) { await translate(item) }
    }

    @ViewBuilder private func answer(_ item: PracticeSet.Item) -> some View {
        if let a = answers[item.id] {
            if a.failed {
                Text("No translation right now. Check the connection.").font(.subheadline).foregroundStyle(.secondary)
            } else {
                if !a.word.isEmpty { Text(a.word).font(.title2.weight(.semibold)) }
                if !a.sentence.isEmpty { Text(a.sentence).font(item.word == nil ? .title3 : .body).foregroundStyle(item.word == nil ? .primary : .secondary) }
            }
        } else {
            ProgressView()
        }
    }

    @ViewBuilder private func buttons(_ item: PracticeSet.Item) -> some View {
        if revealed {
            HStack(spacing: 10) {
                wide("Again", .again).tint(.red)
                if item.word != nil { wide("Learning", .learning).tint(.orange) }
                wide(item.word == nil ? "Got It" : "Known", .known).tint(.green)
            }
            .buttonStyle(.bordered)
            .controlSize(.large)
        } else {
            Button { withAnimation { revealed = true } } label: { Text("Show Answer").frame(maxWidth: .infinity) }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .accessibilityIdentifier("practice.reveal")
        }
    }

    private func wide(_ title: LocalizedStringKey, _ g: Grade) -> some View {
        Button { grade(g) } label: { Text(title).fontWeight(.semibold).foregroundStyle(Color.primary).lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: .infinity) }
    }

    private var summary: some View {
        ContentUnavailableView {
            Label("Done", systemImage: "checkmark.circle")
        } description: {
            Text(again > 0 ? "You went through \(set.items.count) and knew \(known). \(again) came back a second time." : "You went through \(set.items.count) and knew \(known).")
        } actions: {
            Button("Done") { dismiss() }.buttonStyle(.borderedProminent)
        }
    }

    private func grade(_ g: Grade) {
        guard let item else { return }
        if let word = item.word {
            let key = WordNormalizer.normalize(word, lang: item.lang)
            if !key.isEmpty { model.setStatus(g == .known ? .known : .learning, words: [key], in: item.lang) }
        }
        if g == .known { known += 1 }
        // Once more at the end, not for ever.
        if g == .again, !item.repeated {
            again += 1
            var back = PracticeSet.Item(word: item.word, sentence: item.sentence, translation: item.translation, source: item.source, lang: item.lang)
            back.repeated = true
            answers[back.id] = answers[item.id]
            queue.append(back)
        }
        withAnimation { index += 1; revealed = false }
    }

    private func translate(_ item: PracticeSet.Item) async {
        guard answers[item.id] == nil else { return }
        var a = Answer(sentence: item.translation)
        if model.isDemo {
            a.word = item.word.flatMap { DemoData.meanings[$0] } ?? ""
            answers[item.id] = a
            return
        }
        func ask(_ text: String) async -> String? {
            (try? await SublingRuntime.shared.send(["type": "translate", "text": text, "sl": item.lang, "tl": model.nativeLang]))?["text"]?.stringValue
        }
        if let word = item.word { a.word = await ask(word) ?? "" }
        if a.sentence.isEmpty, !item.sentence.isEmpty { a.sentence = await ask(item.sentence) ?? "" }
        guard !Task.isCancelled else { return }
        a.failed = a.word.isEmpty && a.sentence.isEmpty
        answers[item.id] = a
    }
}
