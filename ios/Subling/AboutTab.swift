import SwiftUI

struct AboutTab: View {
    private let repo = URL(string: "https://github.com/dynnx/subling")!

    private var version: String {
        let v = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
        let b = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "1"
        return "\(v) (\(b))"
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    VStack(spacing: 10) {
                        Image("AppIconImage")
                            .resizable()
                            .frame(width: 84, height: 84)
                            .clipShape(.rect(cornerRadius: 19, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 19, style: .continuous).strokeBorder(.separator, lineWidth: 0.5))
                            .accessibilityHidden(true)
                        Text("Subling")
                            .font(.title2.weight(.semibold))
                        Text("Learn languages from the videos you already watch.")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.center)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
                    .listRowBackground(Color.clear)
                }

                Section {
                    LabeledContent("Version", value: version)
                    LabeledContent("License", value: "MIT")
                    Link(destination: repo) {
                        Label("Source Code on GitHub", systemImage: "chevron.left.forwardslash.chevron.right")
                    }
                    Link(destination: repo.appendingPathComponent("issues")) {
                        Label("Report a Problem", systemImage: "exclamationmark.bubble")
                    }
                }

                Section {
                    PrivacyRow(symbol: "person.crop.circle.badge.xmark", text: "No Subling account, no ads, no tracking.")
                    PrivacyRow(symbol: "lock", text: "Your words go only to a secret gist in your own GitHub account, and only if you turn on Sync.")
                    PrivacyRow(symbol: "text.magnifyingglass", text: "When you look up a word, it is sent to the dictionary and translation services you pick in Subling's settings.")
                    Link(destination: repo.appendingPathComponent("blob/main/PRIVACY.md")) {
                        Label("Privacy Policy", systemImage: "hand.raised")
                    }
                } header: {
                    Text("Privacy")
                }

                Section {
                } footer: {
                    Text("Subling is free and open source. Not affiliated with YouTube, Netflix or Anki.")
                        .frame(maxWidth: .infinity)
                        .multilineTextAlignment(.center)
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("About")
            .navigationBarTitleDisplayMode(.inline)
        }
    }
}

private struct PrivacyRow: View {
    let symbol: String
    let text: LocalizedStringKey

    var body: some View {
        Label {
            Text(text).font(.subheadline).fixedSize(horizontal: false, vertical: true)
        } icon: {
            Image(systemName: symbol).foregroundStyle(.secondary)
        }
    }
}
