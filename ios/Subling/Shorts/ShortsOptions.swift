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
                    NavigationLink {
                        InterestsPicker(context: .options)
                    } label: {
                        LabeledContent {
                            Text(interestsSummary).lineLimit(1)
                        } label: {
                            Label("Your Interests", systemImage: "heart.text.square")
                        }
                    }
                    .accessibilityIdentifier("shorts.interests")
                } footer: {
                    Text("What your feed is made of, and the topics it never shows.")
                }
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
                                        Text(c.title.isEmpty ? c.channelName : c.title).foregroundStyle(.primary).lineLimit(2)
                                        Text(c.channelName.isEmpty ? c.source.label : "\(c.channelName) · \(c.source.label)").font(.footnote).foregroundStyle(.secondary)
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

    private var interestsSummary: String {
        let liked = shorts.likes.compactMap { ShortsModel.interest($0)?.title }
        if liked.isEmpty { return String(localized: "None chosen") }
        return liked.count <= 2 ? liked.formatted(.list(type: .and)) : String(localized: "\(liked[0]) and \(liked.count - 1) more")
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

// MARK: - interests

/// "What do you like?": big chips to like, or (in Hide) to never show. The first time the Shorts tab
/// opens, from the feed's menu, and in Shorts Options.
struct InterestsPicker: View {
    enum Context { case first, sheet, options }
    enum Mode: String, CaseIterable, Identifiable {
        case like, hide
        var id: String { rawValue }
        var title: LocalizedStringKey { self == .like ? "I Like" : "Hide" }
    }

    let context: Context
    @Environment(ShortsModel.self) private var shorts
    @Environment(\.dismiss) private var dismiss
    @State private var likes: Set<String> = []
    @State private var hides: Set<String> = []
    @State private var mode = Mode.like
    @State private var loaded = false
    @State private var saved = false

    init(context: Context) { self.context = context }
    init(first: Bool) { context = first ? .first : .sheet }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 6) {
                    if context != .options {
                        Text("What do you like?").font(.largeTitle.weight(.bold))
                    }
                    Text(mode == .like ? "Tap what you're into: your feed is made of it. Long-press a topic for more."
                                       : "Tap the topics you never want to see. They're left out everywhere.")
                        .font(.body)
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Picker("Mode", selection: $mode) {
                    ForEach(Mode.allCases) { m in Text(m.title).tag(m) }
                }
                .pickerStyle(.segmented)
                .accessibilityIdentifier("interests.mode")
                ChipFlow(spacing: 10) {
                    ForEach(ShortsModel.interests) { i in chip(i) }
                }
                if !hides.isEmpty {
                    Label {
                        Text("Hidden: \(ShortsModel.interests.filter { hides.contains($0.id) }.map(\.title).formatted(.list(type: .and)))")
                    } icon: { Image(systemName: "eye.slash") }
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, context == .options ? 8 : 4)
            .padding(.bottom, 24)
        }
        .safeAreaInset(edge: .bottom) {
            if context != .options {
                Button { save(); dismiss() } label: {
                    Text(context == .first ? (likes.isEmpty ? "Show Me Everything" : "Continue") : "Done")
                        .font(.headline)
                        .frame(maxWidth: .infinity, minHeight: 52)
                }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.roundedRectangle(radius: 14))
                .padding(.horizontal, 20)
                .padding(.vertical, 10)
                .background(.bar)
                .accessibilityIdentifier("interests.done")
            }
        }
        .navigationTitle(context == .options ? Text("Your Interests") : Text(""))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if context != .options {
                ToolbarItem(placement: .cancellationAction) {
                    Button(context == .first ? "Skip" : "Cancel") {
                        if context == .first { shorts.skipInterests() }
                        dismiss()
                    }
                }
            }
        }
        .onAppear {
            guard !loaded else { return }
            loaded = true
            likes = Set(shorts.likes)
            hides = Set(shorts.hides)
        }
        .onDisappear {
            // In Shorts Options every change counts; the first time, closing is skipping.
            if context == .options { save() } else if context == .first, !saved { shorts.skipInterests() }
        }
    }

    private func chip(_ i: ShortsModel.Interest) -> some View {
        let liked = likes.contains(i.id)
        let hidden = hides.contains(i.id)
        return Button { tap(i) } label: {
            HStack(spacing: 8) {
                Image(systemName: hidden ? "eye.slash" : i.symbol)
                    .font(.body.weight(.semibold))
                    .frame(width: 22)
                Text(i.title)
                    .font(.body.weight(.semibold))
                    .strikethrough(hidden)
                    .lineLimit(1)
                if liked { Image(systemName: "checkmark").font(.footnote.weight(.bold)) }
            }
            .padding(.horizontal, 16)
            .frame(minHeight: 50)
            .foregroundStyle(liked ? Color.white : hidden ? Color.red : Color.primary)
            .background(liked ? Color.accentColor : hidden ? Color.red.opacity(0.14) : Color(.secondarySystemFill), in: .capsule)
            .overlay { if hidden { Capsule().strokeBorder(Color.red.opacity(0.5), lineWidth: 1) } }
            .contentShape(.capsule)
        }
        .buttonStyle(.plain)
        .contextMenu {
            Button { set(i.id, like: true) } label: { Label("I Like This", systemImage: "heart") }
            Button(role: .destructive) { set(i.id, hide: true) } label: { Label("Never Show", systemImage: "eye.slash") }
            if liked || hidden { Button { set(i.id) } label: { Label("Neither", systemImage: "circle.dashed") } }
        }
        .sensoryFeedback(.selection, trigger: liked || hidden)
        .accessibilityLabel(Text(i.title))
        .accessibilityValue(liked ? Text("Liked") : hidden ? Text("Hidden") : Text(""))
        .accessibilityAddTraits(liked ? .isSelected : [])
        .accessibilityIdentifier("interest.\(i.id)")
    }

    private func tap(_ i: ShortsModel.Interest) {
        withAnimation(.snappy(duration: 0.2)) {
            if mode == .like {
                set(i.id, like: !likes.contains(i.id))
            } else {
                set(i.id, hide: !hides.contains(i.id))
            }
        }
    }

    private func set(_ id: String, like: Bool = false, hide: Bool = false) {
        if like { likes.insert(id) } else { likes.remove(id) }
        if hide { hides.insert(id) } else { hides.remove(id) }
    }

    private func save() {
        saved = true
        shorts.setInterests(likes: Array(likes), hides: Array(hides))
    }
}

/// Chips in rows, as many as fit in each.
private struct ChipFlow: Layout {
    var spacing: CGFloat

    private func rows(_ width: CGFloat, _ subviews: Subviews) -> [[(Int, CGSize)]] {
        var out: [[(Int, CGSize)]] = []
        var x: CGFloat = 0
        for (i, v) in subviews.enumerated() {
            let s = v.sizeThatFits(ProposedViewSize(width: width, height: nil))
            if out.isEmpty || x + s.width > width + 0.5 { out.append([]); x = 0 }
            out[out.count - 1].append((i, s))
            x += s.width + spacing
        }
        return out
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? 360
        let r = rows(width, subviews)
        let h = r.map { $0.map(\.1.height).max() ?? 0 }.reduce(0, +) + spacing * CGFloat(max(0, r.count - 1))
        return CGSize(width: width, height: h)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in rows(bounds.width, subviews) {
            var x = bounds.minX
            let h = row.map(\.1.height).max() ?? 0
            for (i, s) in row {
                subviews[i].place(at: CGPoint(x: x, y: y + (h - s.height) / 2), proposal: ProposedViewSize(s))
                x += s.width + spacing
            }
            y += h + spacing
        }
    }
}
