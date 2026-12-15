import SwiftUI

/// Sync with the browsers through your own secret GitHub gist (src/bg/sync.js runs it in the engine).
struct SyncView: View {
    @Environment(AppModel.self) private var model
    @State private var token = ""
    @State private var confirmDisconnect = false
    @State private var showToken = false
    @FocusState private var tokenFocused: Bool
    @Environment(\.openURL) private var openURL

    private let tokenURL = URL(string: "https://github.com/settings/personal-access-tokens/new?name=Subling%20sync&description=Syncs%20Subling%20words%20through%20a%20secret%20gist")!

    var body: some View {
        Form {
            if model.connected { connectedSections } else { connectSections }
        }
        .navigationTitle("Sync")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { if model.connected { await model.sync() } }
        .sensoryFeedback(.success, trigger: model.lastSync)
        .sensoryFeedback(.error, trigger: model.lastError) { _, new in new != nil }
        .confirmationDialog("Turn off sync on this iPhone?", isPresented: $confirmDisconnect, titleVisibility: .visible) {
            Button("Turn Off Sync", role: .destructive) { model.disconnect() }
        } message: {
            Text("Your words stay on this iPhone and in your gist. The token is removed from this iPhone.")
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
                Text("Words you mark on this iPhone and in Subling on your computer stay the same everywhere. They are kept in a secret gist in your own GitHub account. There is no Subling server.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            .padding(.vertical, 6)
        }

        signinSection

        if showToken { tokenSections } else {
            Section {
                Button("Use a Token Instead") { withAnimation { showToken = true } }
                    .font(.subheadline)
            }
        }
    }

    /// Sign in with GitHub: a code to enter on github.com/login/device; the app connects when it's approved.
    @ViewBuilder
    private var signinSection: some View {
        Section {
            if let s = model.signin {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Enter this code on GitHub")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                    Text(s.code)
                        .font(.system(.largeTitle, design: .monospaced).weight(.semibold))
                        .tracking(3)
                        .textSelection(.enabled)
                        .accessibilityLabel(Text(s.code.map(String.init).joined(separator: " ")))
                }
                .padding(.vertical, 4)
                Button {
                    UIPasteboard.general.string = s.code
                    openURL(s.url)
                } label: {
                    Label("Copy Code and Open GitHub", systemImage: "arrow.up.forward.app")
                }
                HStack(spacing: 10) {
                    ProgressView()
                    Text("Waiting for you to approve Subling on GitHub…")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                Button("Cancel", role: .cancel) { model.cancelGitHubSignin() }
            } else {
                Button {
                    Task { await model.startGitHubSignin() }
                } label: {
                    HStack {
                        Label("Sign in with GitHub", systemImage: "person.crop.circle.badge.checkmark")
                            .font(.body.weight(.semibold))
                        Spacer()
                        if model.isSyncing { ProgressView() }
                    }
                }
                .disabled(model.isSyncing)
            }
        } footer: {
            if let err = model.actionError, !showToken {
                Label(err, systemImage: "exclamationmark.triangle.fill")
                    .foregroundStyle(.red)
            } else if model.signin != nil {
                Text("Paste the code on GitHub, choose Continue, then Authorize. Come back here; Subling connects by itself.")
            } else {
                Text("Use the same GitHub account as in Subling on your computer. Subling can only read and write your gists.")
            }
        }
    }

    @ViewBuilder
    private var tokenSections: some View {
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
            if let err = model.actionError {
                Label(err, systemImage: "exclamationmark.triangle.fill")
                    .foregroundStyle(.red)
            } else {
                Text("Use the same token as in Subling's settings on your computer. It stays on this iPhone, in Subling's own storage.")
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
                        if model.signinAgain {
                            Text("GitHub no longer accepts this iPhone's sign-in. Your words are safe here; sign in to sync them again.")
                        } else if let err = model.lastError {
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

            if !model.signinAgain {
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
            }
        } footer: {
            if let r = model.lastResult, model.lastError == nil { Text(r) }
        }

        // Right here, without turning sync off first.
        if model.signinAgain { signinSection }

        Section("Account") {
            LabeledContent("GitHub") { Text(model.account.map { "@\($0)" } ?? "—") }
            if let url = model.gistURL {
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
                Text(model.pendingCards == 0 ? String(localized: "None waiting") : String(localized: "\(model.pendingCards) waiting"))
            }
        }

        Section {
            Button("Turn Off Sync", role: .destructive) { confirmDisconnect = true }
        } footer: {
            Text("Sync runs when you open the app, half a minute after you change something, and every 15 minutes.")
        }
    }

    private var statusTitle: LocalizedStringKey {
        if model.isSyncing { return "Syncing…" }
        if model.signinAgain { return "Sign In Again" }
        if model.lastError != nil { return "Sync Problem" }
        return model.lastSync == nil ? "Connected" : "Up to date"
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
struct SharedSettingsSection: View {
    @Environment(AppModel.self) private var model
    @State private var picker: LanguagePickerSheet.Side?

    var body: some View {
        Section {
            SettingRow(title: "I'm learning", value: Language.displayName(model.targetLang)) {
                FlagView(code: model.targetLang, size: 26)
            } action: { picker = .learn }
            SettingRow(title: "I speak", value: Language.displayName(model.nativeLang)) {
                FlagView(code: model.nativeLang, size: 26)
            } action: { picker = .speak }
            NavigationLink {
                DeckEditor(lang: model.targetLang)
            } label: {
                LabeledContent {
                    Text(model.ankiDeck(for: model.targetLang).isEmpty ? model.defaultDeck : model.ankiDeck(for: model.targetLang))
                } label: {
                    HStack(spacing: 12) {
                        Image(systemName: "rectangle.stack")
                            .foregroundStyle(.secondary)
                            .frame(width: 26)
                        Text("Anki deck")
                    }
                }
            }
        } header: {
            Text("Shared Settings")
        } footer: {
            Text("Changes here reach Subling in your browsers on their next sync.")
        }
        .sheet(item: $picker) { side in LanguagePickerSheet(side: side) }
    }
}

/// A settings row that opens a sheet: icon, title, value, chevron (like a navigation row).
struct SettingRow<Icon: View>: View {
    let title: LocalizedStringKey
    let value: String
    @ViewBuilder let icon: Icon
    let action: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                icon.frame(width: 26)
                if typeSize.isAccessibilitySize {
                    // At accessibility text sizes the value goes under the title instead of being cut short.
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title).foregroundStyle(Color.primary)
                        Text(value).foregroundStyle(.secondary)
                    }
                    Spacer(minLength: 8)
                } else {
                    Text(title).foregroundStyle(Color.primary)
                    Spacer(minLength: 8)
                    Text(value).foregroundStyle(.secondary).lineLimit(1)
                }
                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.tertiary)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
    }
}

extension LanguagePickerSheet.Side: Identifiable {
    var id: String { rawValue }
}

struct DeckEditor: View {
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
        let lang = lang
        Task {
            await model.updateSettings { s in
                var byLang = s["ankiDeckByLang"]?.objectValue ?? [:]
                byLang[lang] = name.isEmpty ? nil : .string(name)
                s["ankiDeckByLang"] = .object(byLang)
            }
        }
    }
}

struct StepRow: View {
    let number: Int
    let text: LocalizedStringKey
    @ScaledMetric(relativeTo: .footnote) private var badge: CGFloat = 22

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text("\(number)")
                .font(.footnote.weight(.bold))
                .monospacedDigit()
                .foregroundStyle(.white)
                .frame(width: badge, height: badge)
                .background(Color.accentColor, in: .circle)
                .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + badge * 0.23 }
            Text(text)
                .font(.subheadline)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.vertical, 2)
    }
}
