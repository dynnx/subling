import SwiftUI

/// Settings, laid out like the iPhone's own: a screen for each area, the few things changed most on
/// this one, and a search through all of them. The same settings as in the browsers; sync keeps
/// them in step.
struct SettingsTab: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var picker: LanguagePickerSheet.Side?
    @State private var search = ""
    @State private var path: [SettingsPage] = LaunchOptions.value("-settings").flatMap(SettingsPage.init).map { [$0] } ?? []

    private var query: String { search.trimmingCharacters(in: .whitespaces) }

    var body: some View {
        NavigationStack(path: $path) {
            WideList {
                if query.isEmpty {
                    languages
                    StudySection()
                    pages
                    LookSection()
                    data
                    about
                } else {
                    SettingResults(query: query)
                }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search settings")
            .autocorrectionDisabled()
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .navigationDestination(for: SettingsPage.self) { SettingsPageView(page: $0) }
            .sheet(item: $picker) { side in LanguagePickerSheet(side: side) }
        }
    }

    private var languages: some View {
        Section {
            SettingRow(title: "I'm learning", value: Language.displayName(model.targetLang)) {
                FlagView(code: model.targetLang, size: 28)
            } action: { picker = .learn }
            .alignmentGuide(.listRowSeparatorLeading) { _ in 38 }
            SettingRow(title: "I speak", value: Language.displayName(model.nativeLang)) {
                FlagView(code: model.nativeLang, size: 28)
            } action: { picker = .speak }
        }
    }

    private var pages: some View {
        Section {
            ForEach(SettingsPage.allCases) { page in
                NavigationLink(value: page) { SettingsLabel(LocalizedStringKey(page.title), symbol: page.symbol, color: page.color) }
                    .accessibilityIdentifier("settings.\(page.rawValue)")
            }
        }
    }

    private var data: some View {
        Section {
            NavigationLink { SyncView() } label: {
                LabeledContent { Text(syncSummary) } label: { SettingsLabel("Sync", symbol: "arrow.triangle.2.circlepath", color: .green) }
            }
            NavigationLink { BackupView() } label: { SettingsLabel("Backup and Reset", symbol: "archivebox.fill", color: .gray) }
        }
    }

    private var about: some View {
        Section {
            NavigationLink { SafariExtensionView() } label: { SettingsLabel("Also in Safari", symbol: "safari.fill", color: .blue) }
            NavigationLink { WhatsNewView() } label: { SettingsLabel("What’s New", symbol: "sparkles", color: .purple) }
            NavigationLink { AboutView() } label: { SettingsLabel("About Subling", symbol: "info", color: .gray) }
        }
    }

    private var syncSummary: String {
        if !model.connected { return String(localized: "Off") }
        if model.signinAgain { return String(localized: "Sign In Again") }
        if model.lastError != nil { return String(localized: "Problem") }
        return model.account.map { "@\($0)" } ?? String(localized: "On")
    }
}

extension SettingsPage {
    var symbol: String {
        switch self {
        case .subtitles: "captions.bubble.fill"
        case .playback: "play.fill"
        case .words: "paintpalette.fill"
        case .lookup: "character.book.closed.fill"
        case .translation: "translate"
        case .cards: "rectangle.stack.fill"
        }
    }

    var color: Color {
        switch self {
        case .subtitles: .blue
        case .playback: .orange
        case .words: .pink
        case .lookup: .green
        case .translation: .teal
        case .cards: .indigo
        }
    }
}

/// A title with its symbol on a small coloured square, as in the iPhone's Settings.
struct SettingsLabel: View {
    let title: LocalizedStringKey
    let symbol: String
    let color: Color
    @ScaledMetric(relativeTo: .body) private var side: CGFloat = 29

    init(_ title: LocalizedStringKey, symbol: String, color: Color) {
        self.title = title
        self.symbol = symbol
        self.color = color
    }

    var body: some View {
        let side = min(side, 44)
        Label {
            Text(title)
        } icon: {
            Image(systemName: symbol)
                .font(.system(size: side * 0.52, weight: .medium))
                .foregroundStyle(.white)
                .frame(width: side, height: side)
                .background(color.gradient, in: .rect(cornerRadius: side * 0.24, style: .continuous))
        }
    }
}

/// The daily goal and the reminder to review cards.
private struct StudySection: View {
    @Environment(AppModel.self) private var model
    @State private var reminders = Reminders.shared

    var body: some View {
        Section {
            GoalPicker { SettingsLabel("Daily Goal", symbol: "target", color: .orange) }
            Toggle(isOn: Binding(get: { reminders.enabled }, set: { on in Task { await reminders.setEnabled(on, lang: model.targetLang) } })) {
                SettingsLabel("Daily Reminder", symbol: "bell.fill", color: .red)
            }
            .accessibilityIdentifier("reminder.toggle")
            if reminders.enabled {
                DatePicker("Time", selection: Binding(get: { reminders.time }, set: { reminders.setTime($0, lang: model.targetLang) }), displayedComponents: .hourAndMinute)
            }
        } footer: {
            Text(reminderFooter)
                .accessibilityIdentifier("reminder.footer")
        }
    }

    private var reminderFooter: String {
        if reminders.denied { return String(localized: "Notifications are off for Subling. Turn them on in the Settings app to get the reminder.") }
        guard reminders.enabled else { return String(localized: "One gentle nudge a day: how many cards are ready to review, or a few new words when there are none.") }
        guard let next = reminders.next else { return String(localized: "No cards due in the next week, so no reminder for now.") }
        let cal = Calendar.current
        let time = next.date.formatted(date: .omitted, time: .shortened)
        let day = cal.isDateInToday(next.date) ? String(localized: "today at \(time)")
            : cal.isDateInTomorrow(next.date) ? String(localized: "tomorrow at \(time)")
            : String(localized: "\(next.date.formatted(.dateTime.weekday(.wide))) at \(time)")
        if next.count == 0 { return String(localized: "Next reminder \(day): a few new words.") }
        return next.count == 1 ? String(localized: "Next reminder \(day): 1 card.") : String(localized: "Next reminder \(day): \(next.count) cards.")
    }
}

/// Light or dark, the accent colour of the parts drawn on videos, and the house's extras.
private struct LookSection: View {
    @Environment(AppModel.self) private var model
    @AppStorage("house.extras") private var houseExtras = true

    var body: some View {
        let values = model.settingValues
        Section {
            Picker(selection: binding("theme", values)) {
                Text("Automatic").tag("auto")
                Text("Light").tag("light")
                Text("Dark").tag("dark")
            } label: {
                SettingsLabel("Appearance", symbol: "circle.lefthalf.filled", color: .gray)
            }
            .accessibilityIdentifier("settings.theme")
            Picker(selection: binding("accent", values)) {
                Text("Blue").tag("blue")
                Text("Teal").tag("teal")
                Text("Orange").tag("orange")
                Text("Red").tag("red")
                Text("Graphite").tag("graphite")
            } label: {
                SettingsLabel("Accent Colour", symbol: "paintbrush.fill", color: .blue)
            }
            Toggle(isOn: $houseExtras) { SettingsLabel("Cozy House", symbol: "house.fill", color: .brown) }
                .accessibilityIdentifier("settings.houseExtras")
        } footer: {
            Text("The accent colour is for Subling’s buttons on videos and in Cards. With Cozy House on, the house on Today gets a lamp, a garden and a cat as your streak grows, and its tree follows the season.")
        }
    }

    private func binding(_ key: String, _ values: SettingValues) -> Binding<String> {
        Binding(get: { values.string(key) }, set: { v in Task { await model.write(key, .string(v)) } })
    }
}

/// The settings a search finds, ready to change, under the screen each is on.
private struct SettingResults: View {
    let query: String
    @Environment(AppModel.self) private var model

    var body: some View {
        let values = model.settingValues
        let found = SettingsPage.allCases.compactMap { page -> (page: SettingsPage, items: [SettingItem])? in
            let whole = page.title.localizedCaseInsensitiveContains(query)
            let items = page.groups.flatMap { g in
                g.items.filter { $0.shown(values) && (whole || $0.matches(query) || g.title?.localizedCaseInsensitiveContains(query) == true) }
            }
            return items.isEmpty ? nil : (page, items)
        }
        ForEach(found, id: \.page) { f in
            Section(f.page.title) {
                ForEach(f.items) { SettingControl(item: $0, value: values[$0.key]) }
            }
        }
        if found.isEmpty { ContentUnavailableView.search(text: query).listRowBackground(Color.clear) }
    }
}
