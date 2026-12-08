import SwiftUI

/// The essentials natively; every other option in "All Settings" (the extension's own settings page).
struct SettingsTab: View {
    @Environment(AppModel.self) private var model
    @State private var picker: LanguagePickerSheet.Side?
    @State private var reminders = Reminders.shared

    var body: some View {
        NavigationStack {
            List {
                Section {
                    SettingRow(title: "I'm learning", value: Language.displayName(model.targetLang)) {
                        FlagView(code: model.targetLang, size: 26)
                    } action: { picker = .learn }
                    SettingRow(title: "I speak", value: Language.displayName(model.nativeLang)) {
                        FlagView(code: model.nativeLang, size: 26)
                    } action: { picker = .speak }
                } header: {
                    Text("Languages")
                }

                Section {
                    Picker(selection: binding("wordGlosses", "none")) {
                        Text("Off").tag("none")
                        Text("Unknown").tag("unknown")
                        Text("All").tag("all")
                    } label: {
                        Label("Word Translations", systemImage: "textformat.size.smaller")
                    }
                    Picker(selection: binding("translationMode", "show")) {
                        Text("Show").tag("show")
                        Text("Blur Until Tapped").tag("blur")
                        Text("Hide").tag("hide")
                    } label: {
                        Label("Translation Line", systemImage: "captions.bubble")
                    }
                    NavigationLink {
                        PlayModeView()
                    } label: {
                        LabeledContent {
                            Text(PlayMode.name(model.string("playMode", default: "default")))
                        } label: {
                            Label("Play Mode", systemImage: "play.circle")
                        }
                    }
                } header: {
                    Text("Subtitles")
                } footer: {
                    Text("Word translations show a short meaning above words in the subtitles.")
                }

                Section {
                    Toggle(isOn: Binding(get: { reminders.enabled }, set: { on in Task { await reminders.setEnabled(on, lang: model.targetLang) } })) {
                        Label("Daily Reminder", systemImage: "bell")
                    }
                    .accessibilityIdentifier("reminder.toggle")
                    if reminders.enabled {
                        DatePicker(selection: Binding(get: { reminders.time }, set: { reminders.setTime($0, lang: model.targetLang) }), displayedComponents: .hourAndMinute) {
                            Label("Time", systemImage: "clock")
                        }
                    }
                } header: {
                    Text("Cards")
                } footer: {
                    Text(reminderFooter)
                        .accessibilityIdentifier("reminder.footer")
                }

                Section {
                    NavigationLink {
                        SyncView()
                    } label: {
                        LabeledContent {
                            Text(syncSummary)
                        } label: {
                            Label("Sync", systemImage: "arrow.triangle.2.circlepath")
                        }
                    }
                    NavigationLink {
                        AnkiView()
                    } label: {
                        LabeledContent {
                            Text(model.pendingCards == 0 ? String(localized: "No cards waiting") : String(localized: "\(model.pendingCards) waiting"))
                        } label: {
                            Label("Anki", systemImage: "rectangle.stack")
                        }
                    }
                }

                Section {
                    NavigationLink {
                        ExtensionPage(path: "options/options.html")
                            .ignoresSafeArea(edges: .bottom)
                            .navigationTitle("All Settings")
                            .navigationBarTitleDisplayMode(.inline)
                    } label: {
                        Label("All Settings", systemImage: "slider.horizontal.3")
                    }
                    NavigationLink {
                        ExtensionPage(path: "library/library.html")
                            .ignoresSafeArea(edges: .bottom)
                            .navigationTitle("Library")
                            .navigationBarTitleDisplayMode(.inline)
                    } label: {
                        Label("Library", systemImage: "books.vertical")
                    }
                } footer: {
                    Text("Colours, subtitle size and position, dictionaries, translators and card templates: the same settings page as in your browser.")
                }

                Section {
                    NavigationLink {
                        SafariExtensionView()
                    } label: {
                        Label("Also in Safari", systemImage: "safari")
                    }
                    NavigationLink {
                        AboutView()
                    } label: {
                        Label("About Subling", systemImage: "info.circle")
                    }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("Settings")
            .sheet(item: $picker) { side in LanguagePickerSheet(side: side) }
        }
    }

    private var reminderFooter: String {
        if reminders.denied { return String(localized: "Notifications are off for Subling. Turn them on in the Settings app to get the reminder.") }
        guard reminders.enabled else { return String(localized: "A notification at this time with how many cards are ready to review. Days with nothing due stay quiet.") }
        guard let next = reminders.next else { return String(localized: "No cards due in the next week, so no reminder for now.") }
        let cal = Calendar.current
        let time = next.date.formatted(date: .omitted, time: .shortened)
        let day = cal.isDateInToday(next.date) ? String(localized: "today at \(time)")
            : cal.isDateInTomorrow(next.date) ? String(localized: "tomorrow at \(time)")
            : String(localized: "\(next.date.formatted(.dateTime.weekday(.wide))) at \(time)")
        return next.count == 1 ? String(localized: "Next reminder \(day): 1 card.") : String(localized: "Next reminder \(day): \(next.count) cards.")
    }

    private var syncSummary: String {
        if !model.connected { return String(localized: "Off") }
        if model.lastError != nil { return String(localized: "Problem") }
        return model.account.map { "@\($0)" } ?? String(localized: "On")
    }

    private func binding(_ key: String, _ def: String) -> Binding<String> {
        Binding(
            get: { model.string(key, default: def) },
            set: { v in Task { await model.set(key, .string(v)) } }
        )
    }
}

/// settings.playMode, with what each mode does (the same list as SL.PLAY_MODES).
enum PlayMode {
    static let all: [(id: String, name: LocalizedStringKey, text: LocalizedStringKey)] = [
        ("default", "Normal", "Subtitles play along with the video."),
        ("primed", "Translation First", "Stops before each line showing only the translation, then plays it."),
        ("reading", "Read First", "Stops before each line so you can read it, then plays it."),
        ("listening", "Listen First", "Subtitles stay hidden while a line plays, then it stops and shows them."),
        ("hybrid", "Stop After Lines", "Stops after each line with the subtitles showing."),
        ("showOnPause", "Subtitles on Pause", "Subtitles show only while the video is paused."),
        ("focus1t", "One New Word", "Shows only lines with exactly one new word, and replays them once."),
        ("custom", "Custom", "Pick each part yourself in All Settings."),
    ]

    static func name(_ id: String) -> String {
        switch id {
        case "primed": String(localized: "Translation First")
        case "reading": String(localized: "Read First")
        case "listening": String(localized: "Listen First")
        case "hybrid": String(localized: "Stop After Lines")
        case "showOnPause": String(localized: "Subtitles on Pause")
        case "focus1t": String(localized: "One New Word")
        case "custom": String(localized: "Custom")
        default: String(localized: "Normal")
        }
    }
}

private struct PlayModeView: View {
    @Environment(AppModel.self) private var model
    @State private var changed = 0

    var body: some View {
        let current = model.string("playMode", default: "default")
        List {
            Section {
                ForEach(PlayMode.all, id: \.id) { mode in
                    Button {
                        changed += 1
                        Task { await model.set("playMode", .string(mode.id)) }
                    } label: {
                        HStack(alignment: .firstTextBaseline, spacing: 12) {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(mode.name).foregroundStyle(.primary)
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
                Text("You can also change the mode on a video with Subling's button in its top-right corner.")
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle("Play Mode")
        .navigationBarTitleDisplayMode(.inline)
        .sensoryFeedback(.selection, trigger: changed)
    }
}

/// Anki on iPhone: cards wait in sync until a desktop browser with Anki adds them.
private struct AnkiView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        List {
            Section {
                LabeledContent("Cards waiting", value: model.pendingCards, format: .number)
            } footer: {
                if !model.connected { Text("Turn on Sync, here and on your computer, so the cards can reach Anki.") }
            }
            Section {
                FeatureRow(symbol: "rectangle.stack.badge.plus", title: "Cards wait in sync", text: "Anki on iPhone can't take cards from other apps. Cards you make here are kept in your sync gist.")
                FeatureRow(symbol: "desktopcomputer", title: "Your computer adds them", text: "The next time Subling syncs in your desktop browser with Anki open, the cards go into Anki, and Anki's own sync brings them to AnkiMobile.")
            } header: {
                Text("How It Works")
            }
            Section {
                NavigationLink {
                    DeckEditor(lang: model.targetLang)
                } label: {
                    LabeledContent("Deck for \(Language.displayName(model.targetLang))") {
                        Text(model.ankiDeck(for: model.targetLang).isEmpty ? model.defaultDeck : model.ankiDeck(for: model.targetLang))
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle("Anki")
        .navigationBarTitleDisplayMode(.inline)
    }
}
