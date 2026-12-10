import SwiftUI

struct WordsTab: View {
    /// Set when shown inside Library: the Words | Bookmarks control goes in the title bar.
    var section: Binding<LibrarySection>? = nil
    @Environment(AppModel.self) private var model
    @Environment(\.openTab) private var openTab
    @State private var path: [String] = LaunchOptions.value("-lang").map { [$0] } ?? []
    @State private var showLanguages = LaunchOptions.args.contains("-languages")
    @State private var showLevel = LaunchOptions.args.contains("-level")
    /// Languages whose level-check invitation was put away ("Not Now"), comma-separated.
    @AppStorage("level.dismissed") private var levelDismissed = ""

    var body: some View {
        NavigationStack(path: $path) {
            Group {
                if model.languages.isEmpty {
                    empty
                } else {
                    list
                }
            }
            .navigationTitle("Words")
            .navigationBarTitleDisplayMode(section == nil ? .automatic : .inline)
            .navigationDestination(for: String.self) { WordListView(lang: $0) }
            .refreshable { if model.connected { await model.sync() } }
            .toolbar {
                if let section {
                    ToolbarItem(placement: .principal) { LibraryPicker(section: section) }
                }
                // With words, the row at the top of the list opens the picker.
                if model.languages.isEmpty {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button { showLanguages = true } label: {
                            FlagView(code: model.targetLang, size: 28)
                        }
                        .accessibilityLabel(Text("Languages"))
                    }
                }
            }
            .sheet(isPresented: $showLanguages) { LanguagePickerSheet() }
            .sheet(isPresented: $showLevel) { LevelCheckSheet(lang: model.targetLang, native: model.nativeLang) }
        }
    }

    private var list: some View {
        let langs = model.languages
        let current = langs.first { $0.code == model.targetLang } ?? AppModel.LanguageSummary(code: model.targetLang)
        return List {
            Section {
                WordsHero(summary: current, changeLanguage: { showLanguages = true }, open: { path.append(current.code) })
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
            }
            // While few words are known: a short check marks the common ones known.
            if current.known < 500 && !levelDismissed.split(separator: ",").contains(Substring(current.code)) && !model.isDemo {
                Section {
                    Button { showLevel = true } label: {
                        Label("Check Your Level", systemImage: "checklist")
                    }
                    .accessibilityIdentifier("level.open")
                    Button("Not Now", role: .cancel) {
                        levelDismissed = (levelDismissed.split(separator: ",").map(String.init) + [current.code]).joined(separator: ",")
                    }
                    .foregroundStyle(.secondary)
                } footer: {
                    Text("Know some \(Language.displayName(current.code)) already? Tick the words you know, and Subling marks the common ones known, so the underlines and translations go to the words you don’t know yet.")
                }
            }
            let next = model.learnNext(in: current.code)
            if !next.isEmpty {
                Section {
                    ForEach(next) { w in
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                HStack(spacing: 6) {
                                    Text(w.spelling)
                                        .font(.body.weight(.semibold))
                                    if model.words(in: current.code)[w.key]?.status == WordStatus.learning.rawValue {
                                        Text("Learning")
                                            .font(.caption2.weight(.semibold))
                                            .foregroundStyle(WordStatus.learning.color)
                                            .padding(.horizontal, 6)
                                            .padding(.vertical, 1)
                                            .background(WordStatus.learning.color.opacity(0.15), in: .capsule)
                                    }
                                }
                                if !w.example.isEmpty {
                                    Text(w.example)
                                        .font(.subheadline)
                                        .foregroundStyle(.secondary)
                                        .lineLimit(2)
                                }
                            }
                            Spacer()
                            if model.makingCards.contains(w.key) {
                                ProgressView()
                                    .accessibilityLabel(Text("Making a card"))
                            }
                            Text("\(w.count)×")
                                .monospacedDigit()
                                .foregroundStyle(.secondary)
                                .accessibilityLabel(Text("met \(w.count) times"))
                        }
                        // One stop for VoiceOver: the word, its line and how often it came up; the
                        // swipe actions are in the Actions rotor.
                        .accessibilityElement(children: .combine)
                        .accessibilityIdentifier("learnNext.\(w.key)")
                        .swipeActions(edge: .leading, allowsFullSwipe: true) {
                            Button { model.setStatus(.known, words: [w.key], in: current.code) } label: { Label("Known", systemImage: "checkmark") }
                                .tint(WordStatus.known.color)
                            Button { model.setStatus(.learning, words: [w.key], in: current.code) } label: { Label("Learning", systemImage: "circle.lefthalf.filled") }
                                .tint(WordStatus.learning.color)
                        }
                        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                            Button { model.setStatus(.ignored, words: [w.key], in: current.code) } label: { Label("Ignore", systemImage: "eye.slash") }
                                .tint(WordStatus.ignored.color)
                            Button { Task { await model.makeCard(w, in: current.code) } } label: { Label("Make Card", systemImage: "rectangle.stack.badge.plus") }
                                .tint(.accentColor)
                        }
                        .contextMenu {
                            Button { Task { await model.makeCard(w, in: current.code) } } label: { Label("Make Card", systemImage: "rectangle.stack.badge.plus") }
                            Divider()
                            ForEach([WordStatus.learning, .known, .ignored]) { s in
                                Button { model.setStatus(s, words: [w.key], in: current.code) } label: { Label(s.title, systemImage: s.symbol) }
                            }
                        }
                    }
                } header: {
                    Text("To Learn Next")
                } footer: {
                    Text("The words you meet most often in your videos and don’t know yet. Swipe right to mark one, or left to make a card with its line.")
                }
            }
            Section {
                ForEach(langs) { lang in
                    NavigationLink(value: lang.code) { LanguageRow(summary: lang, isTarget: lang.code == model.targetLang) }
                }
            } header: {
                Text("Languages")
            } footer: {
                if let last = model.lastSync {
                    Text("Synced \(last, format: .relative(presentation: .named)).")
                }
            }
        }
        .listStyle(.insetGrouped)
    }

    private var empty: some View {
        ContentUnavailableView {
            Label("No Words Yet", systemImage: "character.book.closed")
        } description: {
            Text(model.connected
                 ? "Tap a word in the subtitles while you watch, and mark it Learning or Known. Words from your other devices arrive with the next sync."
                 : "Tap a word in the subtitles while you watch, and mark it Learning or Known. Your words show here.")
        } actions: {
            Button("Start Watching") { openTab(.watch) }
                .buttonStyle(.borderedProminent)
        }
    }
}

/// The top of Words: the language you learn as a big flag (tap to change it), how many of its
/// words you know, and how many you are learning, have saved and ignore. Same as the browser's
/// words page.
private struct WordsHero: View {
    let summary: AppModel.LanguageSummary
    let changeLanguage: () -> Void
    let open: () -> Void

    var body: some View {
        VStack(spacing: 8) {
            Button(action: changeLanguage) {
                FlagView(code: summary.code, size: 88)
                    .padding(5)
                    .background(Color(.tertiarySystemFill), in: .circle)
                    .overlay(alignment: .bottomTrailing) {
                        Image(systemName: "chevron.down")
                            .font(.caption.weight(.bold))
                            .foregroundStyle(.secondary)
                            .frame(width: 28, height: 28)
                            .background(Color(.secondarySystemGroupedBackground), in: .circle)
                            .overlay(Circle().strokeBorder(Color(.separator), lineWidth: 0.5))
                    }
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Text("Learning \(Language.displayName(summary.code))"))
            .accessibilityHint(Text("Change languages"))

            Text(Language.displayName(summary.code))
                .font(.subheadline.weight(.medium))
                .foregroundStyle(.secondary)

            Button(action: open) {
                Text("\(Text(summary.known, format: .number).foregroundStyle(WordStatus.known.color)) \(summary.known == 1 ? String(localized: "known word") : String(localized: "known words"))")
                    .font(.title.weight(.bold))
                    .monospacedDigit()
                    .contentTransition(.numericText())
            }
            .buttonStyle(.plain)
            .accessibilityHint(Text("Shows your words"))

            HStack(spacing: 14) {
                stat(summary.learning, "learning", WordStatus.learning.color)
                stat(summary.total, "saved", .primary)
                stat(summary.ignored, "ignored", .secondary)
            }
            .font(.subheadline)
            .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 24)
        .padding(.horizontal, 16)
        .background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 20, style: .continuous))
    }

    private func stat(_ n: Int, _ label: LocalizedStringKey, _ color: Color) -> some View {
        HStack(spacing: 4) {
            Text(n, format: .number).fontWeight(.semibold).foregroundStyle(color).monospacedDigit()
            Text(label)
        }
        .accessibilityElement(children: .combine)
    }
}

struct LanguageRow: View {
    let summary: AppModel.LanguageSummary
    let isTarget: Bool
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        // At accessibility text sizes the badge goes under the name instead of squeezing it.
        let nameLayout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 6))
        HStack(spacing: 12) {
            FlagView(code: summary.code, size: 36)
            VStack(alignment: .leading, spacing: 2) {
                nameLayout {
                    Text(Language.displayName(summary.code))
                        .font(.body.weight(.medium))
                        .layoutPriority(1)
                    if isTarget {
                        Text("Studying")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(.secondary)
                            .fixedSize()
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(.quaternary, in: .capsule)
                    }
                }
                Text("\(summary.known) known · \(summary.learning) learning")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
            }
            Spacer(minLength: 8)
            Text(summary.total, format: .number)
                .font(.subheadline)
                .monospacedDigit()
                .foregroundStyle(.secondary)
        }
        .padding(.vertical, 2)
    }
}
