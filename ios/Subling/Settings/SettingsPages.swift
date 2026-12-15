import SwiftUI

/// One of the screens under Settings, drawn from `SettingsPage.groups`.
struct SettingsPageView: View {
    let page: SettingsPage
    @Environment(AppModel.self) private var model

    var body: some View {
        let values = model.settingValues
        WideList {
            if page == .subtitles || page == .words {
                Section { SubtitlePreview(values: values) }
                    .listRowInsets(EdgeInsets())
            }
            ForEach(page.groups) { group in
                SettingGroupSection(group: group, values: values)
            }
            if page == .cards { CardsExtras() }
            if page == .playback { SitesOff() }
            if page == .subtitles { CorrectedWords() }
        }
        .navigationTitle(page.title)
        .navigationBarTitleDisplayMode(.inline)
        .animation(.default, value: model.doc.settings)
    }
}

struct SettingGroupSection: View {
    let group: SettingGroup
    let values: SettingValues

    var body: some View {
        let items = group.items.filter { $0.shown(values) }
        if !items.isEmpty {
            Section {
                ForEach(items) { SettingControl(item: $0, value: values[$0.key]) }
            } header: {
                if let title = group.title { Text(title) }
            } footer: {
                if let footer = group.footer { Text(footer) }
            }
        }
    }
}

/// A line as these settings draw it, on a still picture: the size, the shade, the colours and the
/// word translations, without opening a video.
private struct SubtitlePreview: View {
    let values: SettingValues

    private struct Word: Identifiable {
        let id: Int
        let text: String
        let status: WordStatus
        let meaning: String
    }

    private let words = [
        Word(id: 0, text: "Ojalá", status: .learning, meaning: "hopefully"),
        Word(id: 1, text: "llegue", status: .new, meaning: "arrives"),
        Word(id: 2, text: "temprano", status: .known, meaning: "early"),
    ]

    var body: some View {
        let scale = min(1.5, max(0.5, values.number("subtitleScale")))
        let mode = values.bool("hideSecondary") ? "hide" : values.string("translationMode")
        LinearGradient(colors: [Color(red: 0.16, green: 0.24, blue: 0.36), Color(red: 0.5, green: 0.42, blue: 0.4)], startPoint: .top, endPoint: .bottom)
            .frame(height: 180)
            .overlay(alignment: .bottom) {
                if values.bool("subsEnabled") {
                    VStack(spacing: 3) {
                        if !values.bool("hideTarget") { line(size: 17 * scale) }
                        if mode != "hide" {
                            Text("I hope it gets here early")
                                .font(.system(size: 13 * scale * min(1.5, max(0.5, values.number("secondaryScale")))))
                                .foregroundStyle(.white.opacity(0.85))
                                .blur(radius: mode == "blur" ? 5 : 0)
                        }
                    }
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 7)
                    .background(.black.opacity(values.bool("subShade") ? values.number("subShadeOpacity") : 0), in: .rect(cornerRadius: 10, style: .continuous))
                    .shadow(color: .black.opacity(values.bool("subShade") ? 0 : 0.7), radius: 2)
                    .padding(.horizontal, 12)
                    .padding(.bottom, min(100, max(8, 180 * values.number("subtitleBottom") / 100)))
                }
            }
            .clipped()
            // Sized by the settings here, as on a video, not by the text size of the system.
            .dynamicTypeSize(.large)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("Preview of a subtitle line"))
    }

    private func line(size: CGFloat) -> some View {
        let glosses = values.string("wordGlosses")
        return HStack(alignment: .firstTextBaseline, spacing: 5) {
            ForEach(words) { w in
                let meaning = glosses == "all" || (glosses == "unknown" && w.status != .known) ? w.meaning : nil
                VStack(spacing: 1) {
                    if values.string("glossPosition") == "above", let meaning { gloss(meaning, size) }
                    styled(w, size)
                    if values.string("glossPosition") != "above", let meaning { gloss(meaning, size) }
                }
            }
        }
    }

    private func gloss(_ text: String, _ size: CGFloat) -> some View {
        Text(text).font(.system(size: size * 0.6)).foregroundStyle(.white.opacity(0.75))
    }

    private func styled(_ w: Word, _ size: CGFloat) -> some View {
        let on = values.bool("colorWords") && w.status != .known
        let color = Color(hex: values.string(w.status == .new ? "colorNew" : "colorLearning")) ?? w.status.color
        let style = values.string("highlightStyle")
        return Text(w.text)
            .font(.system(size: size, weight: .semibold))
            .foregroundStyle(on && style == "text" ? color : .white)
            .padding(.horizontal, on && style == "background" ? 3 : 0)
            .background { if on && style == "background" { RoundedRectangle(cornerRadius: 4).fill(color.opacity(0.45)) } }
            .overlay(alignment: .bottom) { if on && style == "underline" { Capsule().fill(color).frame(height: 2).offset(y: 1) } }
    }
}

/// The play modes with what each does.
struct PlayModeView: View {
    @Environment(AppModel.self) private var model
    @State private var changed = 0

    var body: some View {
        let current = model.settingValues.string("playMode")
        WideList {
            Section {
                ForEach(ExtensionCode.playModes) { mode in
                    Button {
                        changed += 1
                        Task { await model.write("playMode", .string(mode.id)) }
                    } label: {
                        HStack(spacing: 12) {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(mode.name)
                                Text(mode.text).font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                            }
                            Spacer(minLength: 8)
                            if current == mode.id {
                                Image(systemName: "checkmark").font(.body.weight(.semibold)).foregroundStyle(.tint)
                            }
                        }
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(current == mode.id ? .isSelected : [])
                }
            } footer: {
                if current == "custom" { Text("Set each part on the Playback screen.") }
            }
        }
        .navigationTitle("Play Mode")
        .navigationBarTitleDisplayMode(.inline)
        .sensoryFeedback(.selection, trigger: changed)
    }
}

/// Web sites where Subling was turned off, to turn it back on. Only there when there are any.
private struct SitesOff: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let sites = (model.settingValues["disabledSites"].arrayValue ?? []).compactMap(\.stringValue)
        if !sites.isEmpty {
            Section {
                ForEach(sites, id: \.self) { Text($0) }
                    .onDelete { at in
                        var left = sites
                        left.remove(atOffsets: at)
                        Task { await model.write("disabledSites", .array(left.map(JSONValue.string))) }
                    }
            } header: {
                Text("Off on These Sites")
            } footer: {
                Text("Swipe left on a site to turn Subling back on there.")
            }
        }
    }
}

/// Words the recognizer got wrong, corrected on a video here or in a browser (settings.madeFixes,
/// src/content/fixes.js), to forget one. Only there when there are any.
private struct CorrectedWords: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let fixes = WordFix.all(model.settingValues["madeFixes"])
        if !fixes.isEmpty {
            Section {
                ForEach(fixes) { f in
                    LabeledContent {
                        Text(f.place)
                    } label: {
                        Text("\(f.heard) → \(f.right)")
                    }
                }
                .onDelete { at in
                    let left = at.reduce(model.settingValues["madeFixes"]) { WordFix.remove(fixes[$1], from: $0) }
                    Task { await model.write("madeFixes", left) }
                }
            } header: {
                Text("Corrected Words")
            } footer: {
                Text("What was heard, and what is written instead. Swipe left to forget one.")
            }
        }
    }
}

/// Decks by language, and the cards waiting to reach Anki.
private struct CardsExtras: View {
    @Environment(AppModel.self) private var model
    @State private var file: URL?
    @State private var problem: String?
    @State private var confirmDelete = false

    var body: some View {
        if model.settingValues.string("ankiUse") != "off" {
            Section {
                ForEach(deckLanguages, id: \.self) { lang in
                    NavigationLink {
                        DeckEditor(lang: lang)
                    } label: {
                        LabeledContent(Language.displayName(lang)) {
                            Text(model.ankiDeck(for: lang).isEmpty ? model.defaultDeck : model.ankiDeck(for: lang))
                        }
                    }
                }
            } header: {
                Text("Decks by Language")
            }
        }
        if model.pendingCards > 0 {
            Section {
                LabeledContent("Cards Waiting", value: model.pendingCards, format: .number)
                if let file {
                    ShareLink(item: file) { Label("Share the File", systemImage: "square.and.arrow.up") }
                } else {
                    Button("Make a File for Anki") { Task { await export() } }
                }
                Button("Delete Waiting Cards", role: .destructive) { confirmDelete = true }
                    .confirmationDialog("Delete the cards waiting for Anki?", isPresented: $confirmDelete, titleVisibility: .visible) {
                        Button("Delete", role: .destructive) { Task { await run(["type": "anki.clearQueue"]) } }
                    } message: {
                        Text("They stay in Cards, but never reach Anki.")
                    }
            } header: {
                Text("Waiting for Anki")
            } footer: {
                if let problem { Text(problem).foregroundStyle(.red) } else {
                    Text(model.connected ? "Your computer adds them the next time it syncs with Anki open." : "Turn on Sync, here and on your computer, so they can reach Anki.")
                }
            }
        }
    }

    /// The one being learned first, then every other with words or a deck of its own.
    private var deckLanguages: [String] {
        let others = model.languagesWithWords.union(model.setting("ankiDeckByLang")?.objectValue?.keys.map { $0 } ?? []).subtracting([model.targetLang])
        return [model.targetLang] + others.sorted { Language.displayName($0) < Language.displayName($1) }
    }

    @discardableResult
    private func run(_ message: [String: Any]) async -> JSONValue? {
        guard !model.isDemo else { return nil }
        do {
            problem = nil
            return try await SublingRuntime.shared.send(message)
        } catch {
            problem = error.localizedDescription
            return nil
        }
    }

    private func export() async {
        guard let text = await run(["type": "anki.exportQueue"])?.stringValue else { return }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("subling-cards.txt")
        do {
            try Data(text.utf8).write(to: url)
            file = url
        } catch {
            problem = error.localizedDescription
        }
    }
}

/// Subling's release notes, the ones that also cover this app.
struct WhatsNewView: View {
    @State private var releases: [ExtensionCode.Release] = []

    var body: some View {
        WideList {
            ForEach(releases.prefix(15)) { r in
                Section {
                    ForEach(r.items, id: \.self) { Text($0).font(.subheadline) }
                } header: {
                    HStack {
                        Text("Version \(r.version)")
                        Spacer()
                        if let date = r.date { Text(date, format: .dateTime.day().month().year()) }
                    }
                }
            }
        }
        .navigationTitle("What’s New")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { if releases.isEmpty { releases = ExtensionCode.releases() } }
    }
}
