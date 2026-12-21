import SwiftUI

/// The first day: which language, how much of it is known already, and whether a little nudge in
/// the evening would help. Three short steps, then the house. Only on a fresh install; someone who
/// already uses Subling on a computer can turn on sync instead.
struct FirstRunView: View {
    @Environment(AppModel.self) private var model
    @State private var step = Step.language
    @State private var lang = ""
    @State private var showSync = false
    @State private var busy = false

    private enum Step: Int { case language, level, reminder }

    var body: some View {
        NavigationStack {
            Group {
                switch step {
                case .language: LanguageStep(picked: $lang) { go(.level) }
                case .level: LevelStep(lang: lang) { level in Task { await setLevel(level) } }
                case .reminder: ReminderStep(lang: lang, busy: busy) { yes in Task { await finish(remind: yes) } }
                }
            }
            .transition(.asymmetric(insertion: .move(edge: .trailing).combined(with: .opacity), removal: .opacity))
            .disabled(busy)
            .background(Color(.systemGroupedBackground).ignoresSafeArea())
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    if step != .language {
                        Button { go(Step(rawValue: step.rawValue - 1) ?? .language) } label: { Label("Back", systemImage: "chevron.backward") }
                            .accessibilityIdentifier("firstRun.back")
                    }
                }
                ToolbarItem(placement: .principal) { Dots(count: 3, at: step.rawValue) }
                ToolbarItem(placement: .topBarTrailing) {
                    if step == .language {
                        Button("Sync") { showSync = true }
                            .accessibilityHint(Text("Already use Subling on a computer? Bring your words here."))
                            .accessibilityIdentifier("firstRun.sync")
                    }
                }
            }
            .navigationBarTitleDisplayMode(.inline)
        }
        .interactiveDismissDisabled()
        .sheet(isPresented: $showSync) {
            NavigationStack {
                SyncView().toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done") {
                            showSync = false
                            // Signed in: the words, language and level come from the other devices.
                            if model.connected { model.finishFirstRun() }
                        }
                    }
                }
            }
        }
        .onAppear { if lang.isEmpty { lang = Self.suggested(native: model.nativeLang) } }
    }

    private func go(_ s: Step) {
        withAnimation(.snappy) { step = s }
    }

    private func setLevel(_ level: Int) async {
        busy = true
        if lang != model.targetLang { await model.setTargetLang(lang) }
        await model.setKnownLevel(level, for: lang)
        busy = false
        go(.reminder)
    }

    private func finish(remind: Bool) async {
        busy = true
        if remind { await Reminders.shared.setEnabled(true, lang: lang) }
        busy = false
        withAnimation { model.finishFirstRun() }
    }

    /// A first guess the person can change with one tap: Spanish, or English for Spanish speakers.
    static func suggested(native: String) -> String { native.hasPrefix("es") ? "en" : "es" }
}

/// Three little dots: which step this is.
private struct Dots: View {
    let count: Int
    let at: Int

    var body: some View {
        HStack(spacing: 6) {
            ForEach(0..<count, id: \.self) { i in
                Capsule().fill(i == at ? Color.accentColor : Color.secondary.opacity(0.3))
                    .frame(width: i == at ? 18 : 7, height: 7)
            }
        }
        .animation(.snappy, value: at)
        .accessibilityElement()
        .accessibilityLabel(Text("Step \(at + 1) of \(count)"))
    }
}

/// A big title with a line under it, at the top of each step.
private struct StepTitle: View {
    let title: LocalizedStringKey
    let detail: LocalizedStringKey

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.largeTitle.weight(.bold)).accessibilityAddTraits(.isHeader)
            Text(detail).font(.body).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// The big button at the bottom of a step.
private struct NextButton: View {
    let title: LocalizedStringKey
    var strong = true
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title).font(.headline).frame(maxWidth: .infinity, minHeight: 34)
        }
        .buttonStyle(.borderedProminent)
        .tint(strong ? Color.accentColor : Color.secondary.opacity(0.25))
        .foregroundStyle(strong ? Color.white : Color.primary)
        .controlSize(.large)
        .buttonBorderShape(.roundedRectangle(radius: 16))
    }
}

// MARK: - 1. the language

private struct LanguageStep: View {
    @Binding var picked: String
    let next: () -> Void
    @State private var search = ""
    @Environment(\.dynamicTypeSize) private var typeSize

    /// The ones most people come for, first.
    private static let popular = ["es", "fr", "de", "it", "pt", "ja", "ko", "zh-CN", "en", "ru", "ar", "nl"]

    private var popularLangs: [Language] { Self.popular.compactMap { Language.byCode[$0] } }

    private var others: [Language] {
        Language.all
            .filter { l in
                !Self.popular.contains(l.code) && (search.isEmpty
                    || Language.displayName(l.code).localizedCaseInsensitiveContains(search)
                    || l.native.localizedCaseInsensitiveContains(search))
            }
            .sorted { Language.displayName($0.code).localizedStandardCompare(Language.displayName($1.code)) == .orderedAscending }
    }

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    StepTitle(title: "Hi! What would you like to learn?", detail: "You can change it any time from the flag on Today.")
                    grid(search.isEmpty ? popularLangs : popularLangs.filter { Language.displayName($0.code).localizedCaseInsensitiveContains(search) })
                    VStack(alignment: .leading, spacing: 10) {
                        Text("More Languages").font(.footnote.weight(.semibold)).foregroundStyle(.secondary).padding(.leading, 4)
                        HStack {
                            Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                            TextField("Search languages", text: $search).textInputAutocapitalization(.never).autocorrectionDisabled()
                        }
                        .padding(12)
                        .background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 12, style: .continuous))
                        grid(others)
                    }
                }
                .padding(20)
                .frame(maxWidth: 640)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.immediately)
            NextButton(title: picked.isEmpty ? "Pick a Language" : "Learn \(Language.displayName(picked))", action: next)
                .disabled(picked.isEmpty)
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
                .frame(maxWidth: 640)
                .accessibilityIdentifier("firstRun.next")
        }
        .sensoryFeedback(.selection, trigger: picked)
    }

    private func grid(_ langs: [Language]) -> some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: typeSize.isAccessibilitySize ? 220 : 96), spacing: 10)], spacing: 10) {
            ForEach(langs) { l in
                Button { picked = l.code } label: {
                    VStack(spacing: 8) {
                        FlagView(code: l.code, size: 40)
                        Text(Language.displayName(l.code)).font(.subheadline.weight(.medium)).multilineTextAlignment(.center)
                            .lineLimit(3).minimumScaleFactor(0.8)
                    }
                    .frame(maxWidth: .infinity, minHeight: 92)
                    .padding(8)
                    .background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 16, style: .continuous))
                    .overlay {
                        RoundedRectangle(cornerRadius: 16, style: .continuous)
                            .strokeBorder(l.code == picked ? Color.accentColor : .clear, lineWidth: 3)
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(l.code == picked ? .isSelected : [])
                .accessibilityIdentifier("firstRun.lang.\(l.code)")
            }
        }
    }
}

// MARK: - 2. how much is known

private struct LevelStep: View {
    let lang: String
    let pick: (Int) -> Void

    /// Friendly words for the word levels (AppModel.wordLevels): 0, 250, 1,000, 2,500, 5,000 words.
    private var choices: [(level: Int, title: LocalizedStringKey, detail: LocalizedStringKey, symbol: String)] {
        [
            (0, "Just starting", "Everything is new, and that’s fine.", "leaf"),
            (1, "I know a few basics", "Hello, thank you, numbers…", "sun.min"),
            (2, "I can follow simple talk", "Slow, clear speech mostly makes sense.", "bubble.left.and.bubble.right"),
            (3, "I’m fairly comfortable", "Everyday videos, with some gaps.", "figure.walk"),
            (4, "I’m advanced", "Only the rarer words are new.", "mountain.2"),
        ]
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                StepTitle(title: "How much \(Language.displayName(lang)) do you know?",
                          detail: "The most common words then count as known, so the new words are new to you. Change it later in Words.")
                VStack(spacing: 10) {
                    ForEach(choices, id: \.level) { c in
                        Button { pick(c.level) } label: {
                            HStack(spacing: 14) {
                                Image(systemName: c.symbol).font(.title3).foregroundStyle(.tint).frame(width: 32)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(c.title).font(.headline).foregroundStyle(.primary)
                                    Text(c.detail).font(.subheadline).foregroundStyle(.secondary)
                                }
                                Spacer(minLength: 8)
                                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                            }
                            .padding(16)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 16, style: .continuous))
                            .contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("firstRun.level.\(c.level)")
                    }
                }
            }
            .padding(20)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
    }
}

// MARK: - 3. a nudge in the evening

private struct ReminderStep: View {
    let lang: String
    let busy: Bool
    let answer: (Bool) -> Void
    @Environment(\.colorScheme) private var scheme

    private var time: String { Reminders.shared.time.formatted(date: .omitted, time: .shortened) }

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    HouseScene(lights: [false, false, false], hour: 19)
                        .frame(height: 200)
                        .clipShape(.rect(cornerRadius: 24, style: .continuous))
                    StepTitle(title: "Want a nudge at \(time)?",
                              detail: "One quiet notification in the evening: your cards, or a few new words. Change the time or turn it off in Settings.")
                }
                .padding(20)
                .frame(maxWidth: 640)
                .frame(maxWidth: .infinity)
            }
            VStack(spacing: 10) {
                NextButton(title: "Yes, Remind Me") { answer(true) }
                    .accessibilityIdentifier("firstRun.remind")
                NextButton(title: "Not Now", strong: false) { answer(false) }
                    .accessibilityIdentifier("firstRun.skip")
            }
            .overlay { if busy { ProgressView() } }
            .padding(.horizontal, 20)
            .padding(.vertical, 12)
            .frame(maxWidth: 640)
        }
    }
}

#Preview { FirstRunView().environment(AppModel()) }
