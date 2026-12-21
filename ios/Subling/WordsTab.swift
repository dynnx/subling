import SwiftUI

/// The Words screen: the language being learned with its level, its words, and the rest (cards, saved
/// lines, words heard and looked up, the reader). The language itself is changed from Today's flag
/// (or Settings); the level is picked only here.
struct WordsTab: View {
    let search: String
    let open: (LibraryPage) -> Void
    @Environment(AppModel.self) private var model
    @Environment(AppRouter.self) private var router
    @State private var showLanguages = LaunchOptions.args.contains("-languages")
    @State private var showLevel = LaunchOptions.args.contains("-level")
    @State private var studying: StudyWord?
    /// What the search found, and for which words.
    @State private var found: [WordItem]?
    @State private var searched = ""

    private var query: String { search.trimmingCharacters(in: .whitespaces) }

    /// Changes when the search or the words do (a word's status changed by a swipe, or by sync).
    private var searchKey: String {
        query.isEmpty ? "" : "\(model.targetLang)|\(query)|\(model.doc.words[model.targetLang]?.hashValue ?? 0)"
    }

    var body: some View {
        let lang = model.targetLang
        WideList {
            if !query.isEmpty {
                WordResults(found: found, searched: searched, lang: lang) { studying = $0 }
            } else {
                let current = model.languages.first { $0.code == lang } ?? AppModel.LanguageSummary(code: lang)
                Section {
                    LanguageHeader(summary: current)
                    LinkRow(title: "Your Level", symbol: "chart.bar.fill", value: WordLevelSheet.name(model.knownLevel(lang))) { showLevel = true }
                        .accessibilityIdentifier("level.open")
                }
                if current.total + current.reset > 0 {
                    StatusSection(words: model.words(in: lang), summary: current) { open(.words(lang, $0)) }
                } else {
                    NoWords()
                }
                Section {
                    LinkRow(title: "Cards", symbol: "rectangle.on.rectangle.angled", value: model.cardsDue > 0 ? String(localized: "\(model.cardsDue) to review") : "") { open(.cards) }
                        .accessibilityIdentifier("library.cards")
                    LinkRow(title: "Saved Lines", symbol: "bookmark", value: model.bookmarkCount > 0 ? model.bookmarkCount.formatted() : "") { open(.lines) }
                        .accessibilityIdentifier("library.lines")
                    LinkRow(title: "Heard Often", symbol: "ear") { open(.learnNext) }
                        .accessibilityIdentifier("library.learnNext")
                    LinkRow(title: "Looked Up", symbol: "clock.arrow.circlepath") { open(.lookups) }
                        .accessibilityIdentifier("library.lookups")
                    LinkRow(title: "Read Something", symbol: "doc.plaintext") { router.page = .init(url: WebScheme.url("reader/reader.html")) }
                        .accessibilityIdentifier("library.reader")
                } header: {
                    Text("More")
                } footer: {
                    Text("Read Something: paste a text or open an article, and tap any word in it.")
                }
            }
        }
        // Searched away from the main thread a moment after typing stops, so typing stays smooth with
        // thousands of words.
        .task(id: searchKey) {
            guard !query.isEmpty else {
                found = nil
                return
            }
            if found != nil { try? await Task.sleep(for: .milliseconds(150)) }
            guard !Task.isCancelled else { return }
            let words = model.words(in: lang), q = query, l = lang
            let result = await Task.detached(priority: .userInitiated) { WordGroup.matches(q, in: words, lang: l) }.value
            guard !Task.isCancelled else { return }
            found = result
            searched = q
        }
        .sheet(isPresented: $showLanguages) { LanguagePickerSheet() }
        .sheet(isPresented: $showLevel) { WordLevelSheet(lang: lang) }
        .sheet(item: $studying) { StudySheet(title: $0.word, params: [("w", $0.word), ("l", $0.lang)]) }
    }
}

/// The language being learned: its flag, what is known and learning, and how the two compare.
private struct LanguageHeader: View {
    let summary: AppModel.LanguageSummary
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 14) {
                    // The name needs the width at accessibility text sizes.
                    if !typeSize.isAccessibilitySize { FlagView(code: summary.code, size: 48) }
                    VStack(alignment: .leading, spacing: 2) {
                        Text(Language.displayName(summary.code))
                            .font(.title3.weight(.semibold))
                        Text(summary.total > 0 ? "\(summary.known) known · \(summary.learning) learning" : "No saved words yet")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .monospacedDigit()
                            .contentTransition(.numericText())
                    }
                    Spacer(minLength: 8)
                }
                if summary.known + summary.learning > 0 { ShareBar(summary: summary) }
        }
        .padding(.vertical, 8)
        .fullSeparator()
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("library.language")
    }
}

/// Known against learning, in their colours.
private struct ShareBar: View {
    let summary: AppModel.LanguageSummary

    var body: some View {
        GeometryReader { g in
            let all = CGFloat(max(1, summary.known + summary.learning))
            let room = g.size.width - (summary.known > 0 && summary.learning > 0 ? 2 : 0)
            HStack(spacing: 2) {
                if summary.known > 0 { Capsule().fill(WordStatus.known.color).frame(width: room * CGFloat(summary.known) / all) }
                if summary.learning > 0 { Capsule().fill(WordStatus.learning.color) }
            }
        }
        .frame(height: 6)
        .accessibilityHidden(true)
    }
}

/// The words by status, like mailboxes: how many, and the last few of them.
private struct StatusSection: View {
    let words: [String: WordEntry]
    let summary: AppModel.LanguageSummary
    let open: (WordStatus) -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    private var shown: [WordStatus] {
        let main = [WordStatus.learning, .known].filter { count($0) > 0 }
        return main.isEmpty ? [.ignored, .new].filter { count($0) > 0 } : main
    }

    private func count(_ s: WordStatus) -> Int {
        switch s {
        case .learning: summary.learning
        case .known: summary.known
        case .ignored: summary.ignored
        case .new: summary.reset
        }
    }

    /// The newest few, without sorting thousands of words for four of them.
    private var latest: [WordStatus: [String]] {
        var top: [WordStatus: [(String, Int64)]] = [:]
        for (w, e) in words {
            guard let s = WordStatus(rawValue: e.status) else { continue }
            var list = top[s] ?? []
            if list.count == 4, let last = list.last, last.1 > e.ts || (last.1 == e.ts && last.0 < w) { continue }
            let i = list.firstIndex { $0.1 < e.ts || ($0.1 == e.ts && $0.0 > w) } ?? list.count
            list.insert((w, e.ts), at: i)
            top[s] = Array(list.prefix(4))
        }
        return top.mapValues { $0.map(\.0) }
    }

    var body: some View {
        let latest = latest
        Section {
            // Ignored and New are behind the filter on the list itself, unless there is nothing else.
            ForEach(shown) { s in
                Button { open(s) } label: {
                    HStack(spacing: 14) {
                        Image(systemName: s.symbol)
                            .font(.title3)
                            .foregroundStyle(s.color)
                            .frame(width: 28)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(s.title).foregroundStyle(.primary)
                            if !typeSize.isAccessibilitySize, let some = latest[s] {
                                Text(some.joined(separator: ", "))
                                    .font(.subheadline)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(1)
                                    .accessibilityHidden(true)
                            }
                        }
                        Spacer(minLength: 8)
                        Text(count(s), format: .number).foregroundStyle(.secondary).monospacedDigit()
                        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("library.status.\(s.rawValue)")
            }
        } header: {
            Text("Your Words")
        }
    }
}

/// What the search finds: every status of the language at once.
private struct WordResults: View {
    let found: [WordItem]?
    let searched: String
    let lang: String
    let study: (StudyWord) -> Void
    @Environment(AppModel.self) private var model

    var body: some View {
        if let found { results(found) } else { ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear) }
    }

    @ViewBuilder private func results(_ found: [WordItem]) -> some View {
        if found.isEmpty {
            ContentUnavailableView.search(text: searched).listRowBackground(Color.clear)
        } else {
            Section {
                // A short query can match thousands; the closest come first.
                ForEach(found.prefix(200)) { item in
                    WordRow(item: item, example: model.example(item.word, in: lang), showStatus: true)
                        .contentShape(.rect)
                        .onTapGesture { study(StudyWord(word: item.word, lang: lang)) }
                        .accessibilityAddTraits(.isButton)
                        .swipeActions(edge: .leading) {
                            ForEach([WordStatus.known, .learning].filter { $0 != item.status }) { s in
                                Button { withAnimation { model.setStatus(s, words: [item.word], in: lang) } } label: { Label(s.action, systemImage: s.actionSymbol) }
                                    .tint(s.color)
                            }
                        }
                }
            } header: {
                Text("\(found.count) found in \(Language.displayName(lang))")
            }
        }
    }
}

private struct NoWords: View {
    var body: some View {
        Section {
            ContentUnavailableView {
                Label("No Words Yet", systemImage: "leaf")
            } description: {
                Text("Today brings a few new words each day, and any word you tap in the subtitles is kept here too.")
            }
        }
    }
}

/// A plain row that opens something, with the chevron a navigation row has.
struct LinkRow: View {
    let title: LocalizedStringKey
    let symbol: String
    var value = ""
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack {
                Label(title, systemImage: symbol)
                Spacer(minLength: 8)
                if !value.isEmpty { Text(value).foregroundStyle(.secondary).monospacedDigit() }
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
            }
            .contentShape(.rect)
        }
        .foregroundStyle(.primary)
    }
}
