import SwiftUI

/// The optional Safari extension: the same Subling in Safari, for videos you open there.
struct SafariExtensionView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @State private var lastSeen = SharedConfig.extensionLastSeen

    var body: some View {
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
                                    Text("Optional. Everything works in this app; the extension adds Subling to videos you open in Safari.")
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
                } footer: {
                    Text("The Safari extension keeps its own words and settings. Turn on Sync in both (the same GitHub token) to keep them in step with this app; paste the token in Subling's settings in Safari too.")
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("Also in Safari")
            .navigationBarTitleDisplayMode(.inline)
            .onAppear { lastSeen = SharedConfig.extensionLastSeen }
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
