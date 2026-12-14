import SwiftUI

/// How the feed plays, its channels, and the clips the person saved.
struct ShortsOptions: View {
    @Environment(ShortsModel.self) private var shorts
    @Environment(\.dismiss) private var dismiss
    @State private var channels: [ShortsModel.Channel] = []
    @State private var saved: [ShortsModel.Clip] = []
    @State private var link = ""
    @State private var adding = false
    @State private var message: String?
    /// A change to the channels: the feed starts over with them when the sheet closes.
    @State private var changed = false

    var body: some View {
        @Bindable var shorts = shorts
        NavigationStack {
            List {
                Section {
                    Toggle("Show Translation", isOn: $shorts.showTranslation)
                    Toggle("Stop After Each Line", isOn: $shorts.stopAfterLines)
                    Toggle("Go On to the Next Clip", isOn: $shorts.autoNext)
                } header: { Text("Playing") } footer: {
                    Text("With the translation off, it's blurred until you tap it. Clips repeat until you swipe, unless they go on by themselves.")
                }
                Section {
                    Picker("Daily Goal", selection: $shorts.goal) {
                        ForEach(ShortsModel.goals, id: \.self) { m in (m == 0 ? Text("None") : Text("\(m) min")).tag(m) }
                    }
                    Toggle("Tapped Words Become Learning", isOn: $shorts.tapMarksLearning)
                    Toggle("Quiz Every Five Clips", isOn: $shorts.quizzes)
                } header: { Text("Learning") }

                if !saved.isEmpty {
                    Section("Saved") {
                        NavigationLink {
                            List(saved) { c in
                                Button {
                                    shorts.open(c)
                                    dismiss()
                                } label: {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(c.title).foregroundStyle(.primary).lineLimit(2)
                                        Text(c.channelName).font(.footnote).foregroundStyle(.secondary)
                                    }
                                }
                            }
                            .navigationTitle("Saved Clips")
                        } label: { LabeledContent("Saved Clips", value: "\(saved.count)") }
                    }
                }

                Section {
                    HStack {
                        TextField("Channel link or @name", text: $link)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                            .submitLabel(.done)
                            .onSubmit(add)
                            .accessibilityIdentifier("shorts.channel.field")
                        if adding { ProgressView() } else { Button("Add", action: add).disabled(link.trimmingCharacters(in: .whitespaces).isEmpty) }
                    }
                    if let message { Text(message).font(.footnote).foregroundStyle(.secondary) }
                    ForEach(channels) { c in
                        Toggle(isOn: Binding(get: { c.on }, set: { set(c, $0) })) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(c.name)
                                Text(detail(c)).font(.footnote).foregroundStyle(.secondary)
                            }
                        }
                        .deleteDisabled(!c.own)
                    }
                    .onDelete { at in
                        let ids = at.map { channels[$0].id }
                        channels.remove(atOffsets: at)
                        changed = true
                        Task { for id in ids { await shorts.removeChannel(id) } }
                    }
                } header: { Text("\(Language.displayName(shorts.lang)) Channels") } footer: {
                    Text("Any YouTube channel that posts Shorts with \(Language.displayName(shorts.lang)) subtitles works. Videos play in YouTube's own player.")
                }
            }
            .navigationTitle("Shorts Options")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .task {
            channels = await shorts.channels()
            saved = await shorts.saved()
        }
        .onDisappear { if changed { shorts.restart() } }
    }

    private func detail(_ c: ShortsModel.Channel) -> String {
        var parts: [String] = []
        if c.own { parts.append(String(localized: "Added by you")) } else if c.forLearners { parts.append(String(localized: "For learners")) } else { parts.append(String(localized: "For native speakers")) }
        if let k = c.known { parts.append(String(localized: "you know about \(k)%")) }
        return parts.joined(separator: ", ")
    }

    private func set(_ c: ShortsModel.Channel, _ on: Bool) {
        guard let i = channels.firstIndex(where: { $0.id == c.id }) else { return }
        channels[i].on = on
        changed = true
        Task { await shorts.setChannel(c.id, on: on) }
    }

    private func add() {
        let l = link.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !l.isEmpty, !adding else { return }
        adding = true
        message = nil
        Task {
            do {
                let name = try await shorts.addChannel(l)
                message = String(localized: "Added \(name).")
                link = ""
                changed = true
                channels = await shorts.channels()
            } catch { message = error.localizedDescription }
            adding = false
        }
    }
}
