import SwiftUI

/// Library → Words: the language with how far it has come, its words by status, what to learn next,
/// and the other languages. Searching looks through every word of the language from here.
struct WordsTab: View {
    @Binding var section: LibrarySection
    let search: String
    let open: (LibraryPage) -> Void
    @Environment(AppModel.self) private var model
    @Environment(AppRouter.self) private var router
    @Environment(\.openTab) private var openTab
    @State private var showLanguages = LaunchOptions.args.contains("-languages")
    @State private var showLevel = LaunchOptions.args.contains("-level")
    @State private var studying: StudyWord?

    private var query: String { search.trimmingCharacters(in: .whitespaces) }

    var body: some View {
        let lang = model.targetLang
        WideList {
            if !query.isEmpty {
                WordResults(query: query, lang: lang) { studying = $0 }
            } else {
                LibraryPicker(section: $section)
                let langs = model.languages
                let current = langs.first { $0.code == lang } ?? AppModel.LanguageSummary(code: lang)
                Section {
                    LanguageHeader(summary: current) { showLanguages = true }
                    SettingRow(title: "Your Level", value: WordLevelSheet.name(model.knownLevel(lang))) {
                        Image(systemName: "chart.bar.fill").foregroundStyle(.tint)
                    } action: { showLevel = true }
                    .accessibilityIdentifier("level.open")
                }
                if current.total + current.reset > 0 {
                    StatusSection(words: model.words(in: lang), summary: current) { open(.words(lang, $0)) }
                } else {
                    NoWords { openTab(.watch) }
                }
                LearnNextList(lang: lang) { studying = $0 }
                Section {
                    LinkRow(title: "Looked-Up Words", symbol: "clock.arrow.circlepath") { open(.lookups) }
                        .accessibilityIdentifier("library.lookups")
                    LinkRow(title: "Reader", symbol: "doc.plaintext") { router.page = .init(url: WebScheme.url("reader/reader.html")) }
                        .accessibilityIdentifier("library.reader")
                } footer: {
                    Text("The Reader opens an article or a text you paste, with every word ready to tap.")
                }
                let others = langs.filter { $0.code != lang }
                if !others.isEmpty {
                    Section {
                        ForEach(others) { l in
                            NavigationLink(value: LibraryPage.words(l.code, l.learning > 0 ? .learning : .known)) { LanguageRow(summary: l) }
                        }
                    } header: {
                        Text("Other Languages")
                    } footer: {
                        if let last = model.lastSync { Text("Synced \(last, format: .relative(presentation: .named)).") }
                    }
                }
            }
        }
        .listSectionSpacing(.compact)
        .contentMargins(.top, 8, for: .scrollContent)
        .sheet(isPresented: $showLanguages) { LanguagePickerSheet() }
        .sheet(isPresented: $showLevel) { WordLevelSheet(lang: lang) }
        .sheet(item: $studying) { StudySheet(title: $0.word, params: [("w", $0.word), ("l", $0.lang)]) }
    }
}

/// The language being learned: its flag, what is known and learning, and how the two compare.
private struct LanguageHeader: View {
    let summary: AppModel.LanguageSummary
    let change: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        Button(action: change) {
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
                    Image(systemName: "chevron.up.chevron.down")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(.tertiary)
                }
                if summary.known + summary.learning > 0 { ShareBar(summary: summary) }
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .padding(.vertical, 8)
        .fullSeparator()
        .accessibilityElement(children: .combine)
        .accessibilityHint(Text("Change languages"))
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
            ForEach([WordStatus.learning, .known, .ignored, .new].filter { count($0) > 0 }) { s in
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
    let query: String
    let lang: String
    let study: (StudyWord) -> Void
    @Environment(AppModel.self) private var model

    var body: some View {
        let found = WordGroup.matches(query, in: model.words(in: lang), lang: lang)
        if found.isEmpty {
            ContentUnavailableView.search(text: query).listRowBackground(Color.clear)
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
    let watch: () -> Void
    @Environment(AppModel.self) private var model

    var body: some View {
        Section {
            ContentUnavailableView {
                Label("No Words Yet", systemImage: "character.book.closed")
            } description: {
                Text(model.connected
                     ? "Tap a word in the subtitles while you watch, and mark it Learning or Known. Words from your other devices arrive with the next sync."
                     : "Tap a word in the subtitles while you watch, and mark it Learning or Known. Your words show here.")
            } actions: {
                Button("Start Watching", action: watch)
                    .buttonStyle(.borderedProminent)
            }
        }
    }
}

private struct LearnNextList: View {
    let lang: String
    let study: (StudyWord) -> Void
    @Environment(AppModel.self) private var model

    var body: some View {
        let next = model.learnNext(in: lang)
        if !next.isEmpty {
            Section {
                ForEach(next) { w in LearnNextRow(word: w, lang: lang, study: study) }
            } header: {
                Text("To Learn Next")
            } footer: {
                Text("The words you meet most often in your videos and don’t know yet. Swipe right to mark one, or left to make a card with its line.")
            }
        }
    }
}

/// A plain row that opens something, with the chevron a navigation row has.
struct LinkRow: View {
    let title: LocalizedStringKey
    let symbol: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack {
                Label(title, systemImage: symbol)
                Spacer(minLength: 8)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
            }
            .contentShape(.rect)
        }
        .foregroundStyle(.primary)
    }
}

struct LanguageRow: View {
    let summary: AppModel.LanguageSummary

    var body: some View {
        HStack(spacing: 14) {
            FlagView(code: summary.code, size: 32)
            VStack(alignment: .leading, spacing: 2) {
                Text(Language.displayName(summary.code))
                Text("\(summary.known) known · \(summary.learning) learning")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
            }
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .combine)
    }
}
