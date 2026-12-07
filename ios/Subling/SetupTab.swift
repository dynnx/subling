import SwiftUI

struct SetupTab: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @State private var lastSeen = SharedConfig.extensionLastSeen

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack(spacing: 12) {
                        Image(systemName: lastSeen == nil ? "puzzlepiece.extension" : "checkmark.circle.fill")
                            .font(.title2)
                            .foregroundStyle(lastSeen == nil ? Color.secondary : Color.green)
                            .symbolRenderingMode(.hierarchical)
                            .frame(width: 32)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(lastSeen == nil ? "Safari Extension" : "Safari Extension Is On")
                                .font(.body.weight(.semibold))
                            Group {
                                if let seen = lastSeen {
                                    Text("Last active \(seen, format: .relative(presentation: .named)).")
                                } else {
                                    Text("Turn it on once, then Subling works on videos in Safari.")
                                }
                            }
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                        }
                    }
                    .padding(.vertical, 4)
                }

                Section {
                    StepRow(number: 1, text: "Open **Settings** → **Apps** → **Safari** → **Extensions**.")
                    StepRow(number: 2, text: "Tap **Subling** and turn on **Allow Extension**.")
                    StepRow(number: 3, text: "Under **Permissions**, set **All Websites** to **Allow**.")
                    StepRow(number: 4, text: "In Safari, open a video with subtitles and tap a word.")
                    Button {
                        if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                    } label: {
                        Label("Open Settings", systemImage: "gear")
                    }
                } header: {
                    Text("Turn On Subling in Safari")
                } footer: {
                    Text("To change Subling's options, tap the page menu in Safari's address bar, then Subling.")
                }

                Section {
                    FeatureRow(symbol: "captions.bubble", title: "Dual subtitles", text: "The original line with a translation under it, on YouTube and most video sites.")
                    FeatureRow(symbol: "hand.tap", title: "Tap to look up", text: "Tap any subtitle word for its meaning, reading and examples.")
                    FeatureRow(symbol: "paintbrush.pointed", title: "Word colours", text: "New words in blue, words you are learning in orange, known words plain.")
                } header: {
                    Text("On Videos")
                }

                Section {
                    FeatureRow(symbol: "rectangle.stack.badge.plus", title: "Cards wait in sync", text: "Anki on iPhone can't take cards from Safari. Cards you make here are kept in your sync gist.")
                    FeatureRow(symbol: "desktopcomputer", title: "Your computer adds them", text: "The next time Subling syncs in your desktop browser with Anki open, the cards go into Anki and its own sync brings them back to AnkiMobile.")
                    if model.connected {
                        LabeledContent("Waiting now", value: model.doc.pendingCards, format: .number)
                    }
                } header: {
                    Text("Anki on iPhone")
                } footer: {
                    if !model.connected { Text("Needs Sync to be on, here and on your computer.") }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("Setup")
            .onAppear { lastSeen = SharedConfig.extensionLastSeen }
        }
    }
}

struct FeatureRow: View {
    let symbol: String
    let title: LocalizedStringKey
    let text: LocalizedStringKey

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: symbol)
                .font(.title3)
                .foregroundStyle(.tint)
                .frame(width: 28)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.body.weight(.medium))
                Text(text)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }
}
