import SwiftUI

struct WordsTab: View {
    /// Set when shown inside Library: the Words | Bookmarks control goes in the title bar.
    var section: Binding<LibrarySection>? = nil
    @Environment(AppModel.self) private var model
    @Environment(\.openTab) private var openTab
    @State private var path: [String] = LaunchOptions.value("-lang").map { [$0] } ?? []
    @State private var showLanguages = LaunchOptions.args.contains("-languages")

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
        }
    }

    private var list: some View {
        let langs = model.languages
        let known = langs.reduce(0) { $0 + $1.known }
        let learning = langs.reduce(0) { $0 + $1.learning }
        return List {
            Section {
                StudyingRow { showLanguages = true }
            }
            Section {
                HStack(spacing: 12) {
                    TotalTile(value: known, status: .known)
                    TotalTile(value: learning, status: .learning)
                }
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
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

private struct TotalTile: View {
    let value: Int
    let status: WordStatus

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Image(systemName: status.symbol)
                .font(.title3)
                .foregroundStyle(status.color)
            Text(value, format: .number)
                .font(.title.weight(.semibold))
                .monospacedDigit()
                .contentTransition(.numericText())
            Text(status == .known ? "Known words" : "Learning now")
                .font(.subheadline)
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 16, style: .continuous))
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
