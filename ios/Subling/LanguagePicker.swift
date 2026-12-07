import SwiftUI

/// "I want to learn" and "I speak", as in the extension's popup: a grid of round flags with names,
/// a star on languages that already have words. Picking writes the shared settings (with a fresh
/// `_ts`) — and only then.
struct LanguagePickerSheet: View {
    enum Side: String, Hashable { case learn, speak }

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State var side: Side = .learn
    @State private var search = ""
    @State private var picked = 0

    private var selected: String { side == .learn ? model.targetLang : model.nativeLang }

    private var allSorted: [Language] {
        Language.all.sorted { Language.displayName($0.code).localizedStandardCompare(Language.displayName($1.code)) == .orderedAscending }
    }

    private func matches(_ l: Language) -> Bool {
        search.isEmpty
            || Language.displayName(l.code).localizedCaseInsensitiveContains(search)
            || l.native.localizedCaseInsensitiveContains(search)
            || l.name.localizedCaseInsensitiveContains(search)
            || l.code.caseInsensitiveCompare(search) == .orderedSame
    }

    var body: some View {
        let starred = model.languagesWithWords
        let all = allSorted.filter(matches)
        let mine = all.filter { starred.contains($0.code) }
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    Picker("Language", selection: $side) {
                        Text("I want to learn").tag(Side.learn)
                        Text("I speak").tag(Side.speak)
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()

                    if side == .learn && !mine.isEmpty && search.isEmpty {
                        grid(title: "With Your Words", mine, starred: starred)
                    }
                    if all.isEmpty {
                        ContentUnavailableView.search(text: search)
                            .padding(.top, 40)
                    } else {
                        grid(title: side == .learn && search.isEmpty && !mine.isEmpty ? "All Languages" : nil, all, starred: starred)
                    }
                }
                .padding(.horizontal)
                .padding(.bottom, 24)
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Languages")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search languages")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .sensoryFeedback(.selection, trigger: picked)
        }
    }

    private func grid(title: LocalizedStringKey?, _ langs: [Language], starred: Set<String>) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if let title {
                Text(title)
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.secondary)
                    .padding(.leading, 4)
            }
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 80, maximum: 120), spacing: 6)], spacing: 14) {
                ForEach(langs) { lang in
                    LanguageCell(lang: lang, selected: lang.code == selected, starred: side == .learn && starred.contains(lang.code)) {
                        pick(lang.code)
                    }
                }
            }
        }
    }

    private func pick(_ code: String) {
        guard code != selected else { return }
        picked += 1
        let side = side
        Task {
            if side == .learn { await model.setTargetLang(code) } else { await model.setNativeLang(code) }
        }
    }
}

private struct LanguageCell: View {
    let lang: Language
    let selected: Bool
    let starred: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 6) {
                FlagView(code: lang.code, size: 52)
                    .padding(3)
                    .overlay {
                        Circle().strokeBorder(selected ? Color.accentColor : .clear, lineWidth: 2.5)
                    }
                    .overlay(alignment: .topTrailing) {
                        if starred {
                            Image(systemName: "star.fill")
                                .font(.system(size: 10, weight: .bold))
                                .foregroundStyle(.yellow)
                                .padding(4)
                                .background(Color(.systemBackground), in: .circle)
                                .offset(x: 2, y: -2)
                        }
                    }
                Text(Language.displayName(lang.code))
                    .font(.footnote.weight(selected ? .semibold : .regular))
                    .foregroundStyle(selected ? Color.accentColor : .primary)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .minimumScaleFactor(0.85)
                    .frame(maxWidth: .infinity)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(Language.displayName(lang.code)))
        .accessibilityValue(starred ? Text("Has words") : Text(""))
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// The row at the top of Words: what you learn and speak, tap to change.
struct StudyingRow: View {
    @Environment(AppModel.self) private var model
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                FlagView(code: model.targetLang, size: 40)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Learning \(Language.displayName(model.targetLang))")
                        .font(.body.weight(.semibold))
                        .foregroundStyle(.primary)
                    Text("I speak \(Language.displayName(model.nativeLang))")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                Spacer(minLength: 8)
                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.tertiary)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityHint(Text("Change languages"))
    }
}
