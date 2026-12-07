import SwiftUI

struct SyncTab: View {
    @Environment(AppModel.self) private var model
    @State private var token = ""
    @State private var confirmDisconnect = false
    @FocusState private var tokenFocused: Bool

    private let tokenURL = URL(string: "https://github.com/settings/personal-access-tokens/new?name=Subling%20sync&description=Syncs%20Subling%20words%20through%20a%20secret%20gist")!

    var body: some View {
        NavigationStack {
            Form {
                if model.connected { connectedSections } else { connectSections }
            }
            .navigationTitle("Sync")
            .refreshable { if model.connected { await model.sync() } }
            .confirmationDialog("Turn off sync on this iPhone?", isPresented: $confirmDisconnect, titleVisibility: .visible) {
                Button("Turn Off Sync", role: .destructive) { model.disconnect() }
            } message: {
                Text("Your words stay on this iPhone and in your gist. The token is removed from this iPhone.")
            }
        }
    }

    // MARK: not connected

    @ViewBuilder
    private var connectSections: some View {
        Section {
            VStack(alignment: .leading, spacing: 10) {
                Image(systemName: "arrow.triangle.2.circlepath.circle.fill")
                    .font(.system(size: 44))
                    .foregroundStyle(.tint)
                    .symbolRenderingMode(.hierarchical)
                Text("Keep your words in step")
                    .font(.title3.weight(.semibold))
                Text("Words you mark in Safari on this iPhone and in Subling on your computer stay the same everywhere. They are kept in a secret gist in your own GitHub account. There is no Subling server.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            .padding(.vertical, 6)
        }

        Section {
            SecureField("GitHub token", text: $token)
                .textContentType(.password)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
                .focused($tokenFocused)
                .submitLabel(.go)
                .onSubmit(connect)
            Button(action: connect) {
                HStack {
                    Text("Connect")
                    Spacer()
                    if model.isSyncing { ProgressView() }
                }
            }
            .disabled(token.trimmingCharacters(in: .whitespaces).isEmpty || model.isSyncing)
        } header: {
            Text("Token")
        } footer: {
            if let err = model.lastError {
                Label(err, systemImage: "exclamationmark.triangle.fill")
                    .foregroundStyle(.red)
            } else {
                Text("Use the same token as in Subling's settings on your computer. It stays in this iPhone's keychain.")
            }
        }

        Section {
            Link(destination: tokenURL) {
                Label("Create a Token on GitHub", systemImage: "key")
            }
            StepRow(number: 1, text: "Under **Account permissions**, set **Gists** to **Read and write**.")
            StepRow(number: 2, text: "Generate the token, copy it, and paste it above.")
        } header: {
            Text("New to Sync?")
        } footer: {
            Text("A classic token with the gist scope works too.")
        }
    }

    private func connect() {
        tokenFocused = false
        let t = token
        Task {
            await model.connect(token: t)
            if model.connected { token = "" }
        }
    }

    // MARK: connected

    @ViewBuilder
    private var connectedSections: some View {
        Section {
            HStack(spacing: 12) {
                Image(systemName: statusSymbol)
                    .font(.title2)
                    .foregroundStyle(statusColor)
                    .symbolRenderingMode(.hierarchical)
                    .frame(width: 32)
                VStack(alignment: .leading, spacing: 2) {
                    Text(statusTitle).font(.body.weight(.semibold))
                    Group {
                        if let err = model.lastError {
                            Text(err)
                        } else if let last = model.lastSync {
                            Text("Last synced \(last, format: .relative(presentation: .named))")
                        } else {
                            Text("Not synced yet")
                        }
                    }
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                }
            }
            .padding(.vertical, 4)

            Button {
                Task { await model.sync() }
            } label: {
                HStack {
                    Label("Sync Now", systemImage: "arrow.triangle.2.circlepath")
                    Spacer()
                    if model.isSyncing { ProgressView() }
                }
            }
            .disabled(model.isSyncing)
        } footer: {
            if let r = model.lastResult, model.lastError == nil { Text(r) }
        }

        Section("Account") {
            LabeledContent("GitHub") { Text(model.account.map { "@\($0)" } ?? "—") }
            if let id = model.gistId, let url = URL(string: "https://gist.github.com/\(id)") {
                Link(destination: url) {
                    LabeledContent("Sync file") {
                        HStack(spacing: 4) {
                            Text("Secret gist")
                            Image(systemName: "arrow.up.forward").font(.footnote)
                        }
                    }
                }
                .foregroundStyle(.primary)
            }
            LabeledContent("Cards for Anki") {
                Text(model.doc.pendingCards == 0 ? String(localized: "None waiting") : String(localized: "\(model.doc.pendingCards) waiting"))
            }
        }

        SharedSettingsSection()

        Section {
            Button("Turn Off Sync", role: .destructive) { confirmDisconnect = true }
        } footer: {
            Text("Sync runs when you open the app and a few seconds after you change a word.")
        }
    }

    private var statusTitle: LocalizedStringKey {
        if model.isSyncing { return "Syncing…" }
        if model.lastError != nil { return "Sync Problem" }
        return model.lastSync == nil ? "Connected" : "Up to Date"
    }

    private var statusSymbol: String {
        if model.isSyncing { return "arrow.triangle.2.circlepath.circle.fill" }
        if model.lastError != nil { return "exclamationmark.triangle.fill" }
        return "checkmark.circle.fill"
    }

    private var statusColor: Color {
        if model.isSyncing { return .accentColor }
        return model.lastError != nil ? .orange : .green
    }
}

/// Languages and the Anki deck: settings shared with the extension.
private struct SharedSettingsSection: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Section {
            NavigationLink {
                LanguagePicker(title: "I'm Learning", selection: model.targetLang) { code in
                    model.updateSettings { $0["targetLang"] = .string(code) }
                }
            } label: {
                LabeledContent("I'm learning", value: Language.displayName(model.targetLang))
            }
            NavigationLink {
                LanguagePicker(title: "I Speak", selection: model.nativeLang) { code in
                    model.updateSettings { $0["nativeLang"] = .string(code) }
                }
            } label: {
                LabeledContent("I speak", value: Language.displayName(model.nativeLang))
            }
            NavigationLink {
                DeckEditor(lang: model.targetLang)
            } label: {
                LabeledContent("Anki deck", value: model.ankiDeck(for: model.targetLang).isEmpty ? model.defaultDeck : model.ankiDeck(for: model.targetLang))
            }
        } header: {
            Text("Shared Settings")
        } footer: {
            Text(model.canEditSettings
                 ? "Changes here reach Subling in your browsers on their next sync."
                 : "Sync once with Subling on your computer to edit these here.")
        }
        .disabled(!model.canEditSettings)
    }
}

private struct LanguagePicker: View {
    let title: LocalizedStringKey
    let selection: String
    let onPick: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var search = ""

    private var langs: [Language] {
        let all = Language.all.sorted { Language.displayName($0.code).localizedStandardCompare(Language.displayName($1.code)) == .orderedAscending }
        guard !search.isEmpty else { return all }
        return all.filter {
            Language.displayName($0.code).localizedCaseInsensitiveContains(search)
                || $0.native.localizedCaseInsensitiveContains(search)
                || $0.name.localizedCaseInsensitiveContains(search)
        }
    }

    var body: some View {
        List(langs) { lang in
            Button {
                onPick(lang.code)
                dismiss()
            } label: {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(Language.displayName(lang.code)).foregroundStyle(.primary)
                        if lang.native != Language.displayName(lang.code) {
                            Text(lang.native).font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                    Spacer()
                    if lang.code == selection {
                        Image(systemName: "checkmark").fontWeight(.semibold).foregroundStyle(.tint)
                    }
                }
            }
        }
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always))
    }
}

private struct DeckEditor: View {
    let lang: String
    @Environment(AppModel.self) private var model
    @State private var deck = ""

    var body: some View {
        Form {
            Section {
                TextField(model.defaultDeck, text: $deck)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
            } header: {
                Text("Deck for \(Language.displayName(lang))")
            } footer: {
                Text("Cards for \(Language.displayName(lang)) go to this deck. Leave it empty to use “\(model.defaultDeck)”. Use :: for a subdeck, like Spanish::Mining.")
            }
        }
        .navigationTitle("Anki Deck")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { deck = model.ankiDeck(for: lang) }
        .onDisappear(perform: save)
    }

    private func save() {
        let name = deck.trimmingCharacters(in: .whitespaces)
        guard name != model.ankiDeck(for: lang) else { return }
        model.updateSettings { s in
            var byLang = s["ankiDeckByLang"]?.objectValue ?? [:]
            byLang[lang] = name.isEmpty ? nil : .string(name)
            s["ankiDeckByLang"] = .object(byLang)
        }
    }
}

struct StepRow: View {
    let number: Int
    let text: LocalizedStringKey

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text("\(number)")
                .font(.footnote.weight(.bold))
                .monospacedDigit()
                .foregroundStyle(.white)
                .frame(width: 22, height: 22)
                .background(Color.accentColor, in: .circle)
                .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 5 }
            Text(text)
                .font(.subheadline)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.vertical, 2)
    }
}
