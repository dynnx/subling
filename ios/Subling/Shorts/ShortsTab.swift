import SwiftUI
import WebKit

/// Swipe through short videos in the language being learned; tap any word under them.
/// The video fills the screen behind the status bar, with the buttons on it and the subtitles in a panel
/// over its lowest part, which Shorts leave free for YouTube's own text. (The user's choice: YouTube's
/// rules for embedded players ask for nothing in front of them, so a store version needs another look.)
struct ShortsTab: View {
    @Environment(ShortsModel.self) private var shorts
    @Environment(AppModel.self) private var app
    @Environment(\.scenePhase) private var phase
    @State private var showOptions = false
    /// The page the scroll view is on. It becomes the one that plays once the scrolling has stopped:
    /// moving the player to another page under a finger broke off the swipe.
    @State private var position: String?

    var body: some View {
        GeometryReader { screen in
        let top = screen.safeAreaInsets.top
        VStack(spacing: 0) {
            if shorts.pages.isEmpty {
                ShortsHeader(showOptions: $showOptions)
                placeholder.frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollView(.vertical) {
                    LazyVStack(spacing: 0) {
                        ForEach(shorts.pages) { page in
                            Group {
                                switch page {
                                case .clip(let c): ClipPage(clip: c, top: top, showOptions: $showOptions)
                                case .quiz(let q):
                                    VStack(spacing: 0) {
                                        ShortsHeader(showOptions: $showOptions)
                                        QuizPage(quiz: q)
                                    }
                                    .padding(.top, top)
                                }
                            }
                            .containerRelativeFrame([.horizontal, .vertical])
                        }
                        EndPage().containerRelativeFrame([.horizontal, .vertical]).id(ShortsModel.endID)
                    }
                    .scrollTargetLayout()
                }
                .scrollTargetBehavior(.paging)
                .scrollPosition(id: $position)
                .modifier(Settled(position: position, moving: { shorts.scrolling = $0 }) {
                    if let position, position != shorts.active { shorts.active = position }
                })
                .onChange(of: shorts.active, initial: true) { old, new in
                    guard let new, new != position else { return }
                    if old == nil || old == new { position = new } else { withAnimation(.snappy(duration: 0.35)) { position = new } }
                }
                .scrollIndicators(.hidden)
                .ignoresSafeArea(edges: .top)
                // A scroll view that touches the safe area draws under the tab bar: the next clip would show there.
                Color.clear.frame(height: 1)
            }
        }
        }
        .background(Color.black.ignoresSafeArea())
        .environment(\.colorScheme, .dark)
        .toolbarColorScheme(.dark, for: .tabBar)
        .toolbarBackground(.black, for: .tabBar)
        .toolbarBackground(.visible, for: .tabBar)
        .statusBarHidden(false)
        .onAppear { shorts.appear(app) }
        .onDisappear { shorts.disappear() }
        .onChange(of: phase) { _, p in if p == .active { shorts.appear(app) } else if p == .background { shorts.disappear() } }
        .onChange(of: app.targetLang) { _, _ in shorts.appear(app) }
        .sheet(isPresented: $showOptions, onDismiss: { shorts.appear(app) }) { ShortsOptions().onAppear { shorts.pauseForSheet() } }
        .sheet(isPresented: Bindable(shorts).askInterests, onDismiss: { shorts.appear(app) }) {
            NavigationStack { InterestsPicker(first: !shorts.interestsSet) }
                .onAppear { shorts.pauseForSheet() }
        }
        .task {
            // Screenshots and UI checks: `-interests` opens the question at start.
            if LaunchOptions.args.contains("-interests") { shorts.askInterests = true }
        }
    }

    @ViewBuilder private var placeholder: some View {
        if let e = shorts.error {
            ContentUnavailableView {
                Label("No Shorts Right Now", systemImage: "wifi.exclamationmark")
            } description: { Text(e) } actions: {
                Button("Try Again") { shorts.restart() }.buttonStyle(.borderedProminent)
            }
        } else if shorts.empty {
            ContentUnavailableView {
                Label("No Channels Yet", systemImage: "play.square.stack")
            } description: {
                Text("Add YouTube channels that post Shorts in \(Language.displayName(shorts.lang)), and they play here.")
            } actions: {
                Button("Add Channels") { showOptions = true }.buttonStyle(.borderedProminent)
            }
        } else if shorts.noSubtitles {
            ContentUnavailableView {
                Label("No Subtitles in \(Language.displayName(shorts.lang))", systemImage: "captions.bubble")
            } description: {
                Text("None of the Shorts from these channels have subtitles. Add channels that do in Shorts Options.")
            } actions: {
                Button("Add Channels") { showOptions = true }.buttonStyle(.borderedProminent)
            }
        } else if app.isDemo {
            ContentUnavailableView("Shorts", systemImage: "play.square.stack", description: Text("The feed needs the internet; sample data has none."))
        } else {
            ProgressView("Finding Shorts…").tint(.white)
        }
    }
}

/// Says when the feed has come to rest.
private struct Settled: ViewModifier {
    let position: String?
    let moving: (Bool) -> Void
    let done: () -> Void
    @State private var wait: Task<Void, Never>?

    func body(content: Content) -> some View {
        if #available(iOS 18, *) {
            content.onScrollPhaseChange { _, phase in
                moving(phase != .idle)
                if phase == .idle { done() }
            }
        } else {
            content.onChange(of: position) { _, _ in
                wait?.cancel()
                wait = Task {
                    try? await Task.sleep(for: .seconds(0.35))
                    if !Task.isCancelled { done() }
                }
            }
        }
    }
}

/// After the last clip: more are on their way, or why there are none.
private struct EndPage: View {
    @Environment(ShortsModel.self) private var shorts

    var body: some View {
        if shorts.loading {
            ProgressView("Finding more…").tint(.white)
        } else if let e = shorts.error {
            ContentUnavailableView {
                Label("Couldn't Load More", systemImage: "wifi.exclamationmark")
            } description: { Text(e) } actions: {
                Button("Try Again") { shorts.retry() }.buttonStyle(.borderedProminent)
            }
        } else {
            ContentUnavailableView {
                Label("That's All for Now", systemImage: "checkmark.circle")
            } description: { Text("You've been through every clip with subtitles. New ones come as the channels post them.") } actions: {
                Button("Start Again") { shorts.restart() }.buttonStyle(.borderedProminent)
            }
        }
    }
}

/// Over the pages without a clip; a clip has these beside and under its video, which needs the height.
private struct ShortsHeader: View {
    @Environment(ShortsModel.self) private var shorts
    @Binding var showOptions: Bool

    var body: some View {
        HStack(spacing: 8) {
            Menu { TopicPicker() } label: {
                HStack(spacing: 5) {
                    Text(shorts.topic.title).font(.headline)
                    Image(systemName: "chevron.down").font(.caption2.weight(.bold)).foregroundStyle(.secondary)
                }
                .frame(minHeight: 44)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            Spacer(minLength: 8)
            Today().font(.subheadline.weight(.medium).monospacedDigit())
            RailButton(symbol: "slider.horizontal.3", label: "Shorts Options") { showOptions = true }
        }
        .padding(.leading, 16)
        .padding(.trailing, 4)
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    }
}

private struct TopicPicker: View {
    @Environment(ShortsModel.self) private var shorts

    var body: some View {
        Picker("Feed", selection: Bindable(shorts).topic) {
            ForEach(shorts.topics) { t in Label(t.title, systemImage: t.symbol).tag(t) }
        }
        Divider()
        Button { shorts.askInterests = true } label: { Label("Your Interests", systemImage: "heart.text.square") }
    }
}

/// The streak and the day's goal.
private struct Today: View {
    @Environment(ShortsModel.self) private var shorts

    var body: some View {
        HStack(spacing: 10) {
            if shorts.streak > 0 {
                Label("\(shorts.streak)", systemImage: "flame.fill")
                    .foregroundStyle(.orange)
                    .accessibilityLabel(Text("\(shorts.streak) day streak"))
            }
            DayGoal()
        }
        .labelStyle(TightLabel())
        .fixedSize()
    }
}

/// Today's minutes against the day's goal.
private struct DayGoal: View {
    @Environment(ShortsModel.self) private var shorts

    var body: some View {
        let min = Int(shorts.secondsToday / 60)
        let goal = shorts.goal
        let reached = goal > 0 && min >= goal
        HStack(spacing: 6) {
            if goal > 0 {
                ZStack {
                    Circle().stroke(.white.opacity(0.2), lineWidth: 2.5)
                    Circle().trim(from: 0, to: Swift.min(1, shorts.secondsToday / Double(goal * 60)))
                        .stroke(reached ? WordStatus.known.color : .accentColor, style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
                        .rotationEffect(.degrees(-90))
                    if reached { Image(systemName: "checkmark").font(.system(size: 8, weight: .black)).foregroundStyle(WordStatus.known.color) }
                }
                .frame(width: 18, height: 18)
                Text(reached ? "\(min) min" : "\(min) of \(goal) min")
            } else {
                Text("\(min) min")
            }
        }
        .foregroundStyle(.secondary)
        .lineLimit(1)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(goal > 0 ? Text("\(min) of \(goal) minutes today") : Text("\(min) minutes today"))
        .accessibilityIdentifier("shorts.goal")
    }
}

private struct TightLabel: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 4) { configuration.icon.imageScale(.small); configuration.title }
    }
}

// MARK: - a clip

private struct ClipPage: View {
    let clip: ShortsModel.Clip
    /// The status bar's height: the page starts behind it.
    let top: CGFloat
    @Binding var showOptions: Bool
    @Environment(ShortsModel.self) private var shorts
    @ScaledMetric(relativeTo: .title2) private var scale = 1.0

    private var isActive: Bool { shorts.active == clip.id }
    private var looking: Bool { isActive && shorts.lookup != nil }

    /// Room for a line of two rows with its translation; the video gets the rest.
    private var lineHeight: CGFloat {
        let readings: CGFloat = shorts.hasReadings && shorts.showReadings ? 28 : 0
        return (188 + readings + [-10, 0, 26][min(2, max(0, shorts.textSize))]) * min(1.5, max(1, scale))
    }

    var body: some View {
        GeometryReader { geo in
            let wide = geo.size.width > geo.size.height
            if wide {
                HStack(spacing: 0) {
                    stage(CGSize(width: max(200, (geo.size.height - top) * 9 / 16), height: geo.size.height - top))
                    rail.padding(.leading, 6)
                    panel(tall: true).frame(maxWidth: .infinity, maxHeight: .infinity)
                }
                .padding(.top, top)
            } else {
                let lines = max(lineHeight, geo.size.height * 0.24)
                let panelHeight = looking ? max(330, lines, min(400, geo.size.height * 0.52)) : lines
                // Edge to edge where the panel then covers no more than a fifth of the picture (a short
                // screen gets a narrower one). It keeps its size while a word card covers more of it.
                let w = min(geo.size.width, (geo.size.height - lines) / 0.8 * 9 / 16)
                ZStack(alignment: .top) {
                    stage(CGSize(width: w, height: w * 16 / 9))
                    LinearGradient(colors: [.black.opacity(0.5), .clear], startPoint: .top, endPoint: .bottom)
                        .frame(height: top + 24)
                        .allowsHitTesting(false)
                    // White buttons on a white wall.
                    LinearGradient(colors: [.clear, .black.opacity(0.5)], startPoint: .leading, endPoint: .trailing)
                        .frame(width: 92)
                        .frame(maxWidth: .infinity, alignment: .trailing)
                        .allowsHitTesting(false)
                    VStack(spacing: 0) {
                        rail
                            .shadow(color: .black.opacity(0.55), radius: 3, y: 1)
                            .padding(.top, top)
                            .padding(.bottom, 8)
                            .padding(.trailing, 6)
                            .frame(maxWidth: .infinity, alignment: .trailing)
                        panel(tall: lines >= lineHeight + 70)
                            .frame(height: panelHeight)
                            .background(.black, in: .rect(topLeadingRadius: 22, topTrailingRadius: 22, style: .continuous))
                            .contentShape(.rect)
                    }
                }
                .frame(width: geo.size.width, height: geo.size.height, alignment: .top)
                .clipped()
                .animation(.snappy(duration: 0.3), value: looking)
            }
        }
        .accessibilityElement(children: .contain)
    }

    private func stage(_ size: CGSize) -> some View {
        ZStack {
            if !isActive || clip.source != .youtube { Thumbnail(clip: clip) }
            // Touches go to the feed, not to YouTube's page: a swipe that starts on the video is never cut off.
            // Twitch and TikTok clips play in the other player, in their own place.
            if clip.source == .youtube {
                PlayerHost(view: shorts.player.webView, active: isActive).allowsHitTesting(false)
            } else if let v = shorts.otherView {
                PlayerHost(view: v, active: isActive && shorts.backend == clip.source).allowsHitTesting(false)
            }
        }
        .frame(width: size.width, height: size.height)
        .clipped()
        .contentShape(.rect)
        .onTapGesture { if isActive { if looking { shorts.closeLookup() } else { shorts.togglePlay() } } }
    }

    /// On a small screen what doesn't fit is in the last menu.
    private var rail: some View {
        ViewThatFits(in: .vertical) {
            VStack(spacing: 0) {
                Menu { TopicPicker() } label: {
                    Image(systemName: shorts.topic.symbol).font(.title3).foregroundStyle(.white).frame(width: 44, height: 44)
                }
                .accessibilityLabel(Text("Feed"))
                .accessibilityValue(Text(shorts.topic.title))
                .accessibilityIdentifier("shorts.topic")
                RailButton(symbol: "slider.horizontal.3", label: "Shorts Options") { showOptions = true }
                    .accessibilityIdentifier("shorts.options")
                Spacer(minLength: 24)
                railButtons(all: true, feed: false)
            }
            railButtons(all: true, feed: true)
            railButtons(all: false, feed: true)
        }
        .frame(maxHeight: .infinity, alignment: .bottom)
    }

    /// `all`: text and speed have their own buttons. `feed`: the feed and its options are in the last menu.
    private func railButtons(all: Bool, feed: Bool) -> some View {
        VStack(spacing: 2) {
            RailButton(symbol: shorts.playing ? "pause.fill" : "play.fill", label: shorts.playing ? "Pause" : "Play") { shorts.togglePlay() }
            RailButton(symbol: "gobackward", label: "Repeat Line") { shorts.replayLine() }
            if all {
                Menu { textMenu } label: { railText("Aa") }.accessibilityLabel(Text("Subtitle Text"))
                Menu { speedMenu } label: { railText("\(shorts.rate.formatted())×", on: shorts.rate != 1) }.accessibilityLabel(Text("Speed"))
            }
            RailButton(symbol: clip.liked ? "bookmark.fill" : "bookmark", label: clip.liked ? "Remove From Saved" : "Save Clip", tint: clip.liked ? .accentColor : .white) { shorts.toggleLike(clip) }
                .sensoryFeedback(.impact(weight: .light), trigger: clip.liked)
            Menu {
                if feed {
                    Menu("Feed") { TopicPicker() }
                    Button { showOptions = true } label: { Label("Shorts Options", systemImage: "slider.horizontal.3") }
                }
                if !all {
                    Menu("Subtitle Text") { textMenu }
                    Menu("Speed") { speedMenu }
                }
                ShareLink(item: clip.url) { Label("Share", systemImage: "square.and.arrow.up") }
                Link(destination: clip.url) { Label("Open in \(clip.source.label)", systemImage: "play.rectangle") }
                if !clip.channel.isEmpty || !clip.topic.isEmpty {
                    Menu {
                        if !clip.channel.isEmpty {
                            Button { shorts.less(clip) } label: {
                                Label("Fewer from \(clip.channelName.isEmpty ? String(localized: "this creator") : clip.channelName)", systemImage: "person.crop.circle.badge.minus")
                            }
                        }
                        if let t = ShortsModel.interest(clip.topic) {
                            Button(role: .destructive) { shorts.hideTopic(clip) } label: { Label("Hide \(t.title)", systemImage: "eye.slash") }
                        }
                    } label: { Label("Not Interested", systemImage: "hand.thumbsdown") }
                }
            } label: {
                Image(systemName: "ellipsis").font(.title3).foregroundStyle(.white).frame(width: 44, height: 44)
            }
            .accessibilityLabel(Text("More"))
        }
    }

    private func railText(_ t: String, on: Bool = false) -> some View {
        Text(t).font(.callout.weight(.semibold).monospacedDigit()).foregroundStyle(on ? Color.yellow : .white).frame(width: 44, height: 44)
            .dynamicTypeSize(...DynamicTypeSize.xxLarge)
    }

    @ViewBuilder private var textMenu: some View {
        @Bindable var shorts = shorts
        Toggle("Translation", isOn: $shorts.showTranslation)
        if shorts.hasReadings { Toggle(ShortsModel.base(shorts.lang) == "ja" ? "Furigana" : "Pinyin", isOn: $shorts.showReadings) }
        Picker("Text Size", selection: $shorts.textSize) {
            Text("Small").tag(0)
            Text("Medium").tag(1)
            Text("Large").tag(2)
        }
    }

    private var speedMenu: some View {
        Picker("Speed", selection: Bindable(shorts).rate) {
            ForEach(ShortsModel.rates, id: \.self) { r in Text("\(r.formatted())×").tag(r) }
        }
    }

    private func panel(tall: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Progress(clip: clip, active: isActive)
            if isActive {
                SubtitlePanel(clip: clip, tall: tall)
            } else {
                ClipCaption(clip: clip).padding(.horizontal, 16).padding(.top, 8)
                Spacer(minLength: 0)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// The one player moves from page to page. Every page keeps its own place for it and takes it only
/// while it is the page on screen: a page on its way out must not take it back.
private struct PlayerHost: UIViewRepresentable {
    let view: UIView
    let active: Bool

    func makeUIView(context: Context) -> UIView {
        let box = UIView()
        box.backgroundColor = .clear
        take(box)
        return box
    }

    func updateUIView(_ box: UIView, context: Context) { take(box) }

    private func take(_ box: UIView) {
        guard active, view.superview !== box else { return }
        view.removeFromSuperview()
        view.frame = box.bounds
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        box.addSubview(view)
    }
}

private struct RailButton: View {
    let symbol: String
    let label: LocalizedStringKey
    var tint: Color = .white
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: symbol).font(.title3).foregroundStyle(tint).frame(width: 44, height: 44).contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(label))
    }
}

private struct Thumbnail: View {
    let clip: ShortsModel.Clip
    var body: some View {
        Group {
            if clip.source == .youtube {
                // The upright picture of a Short; some have only the usual wide one.
                AsyncImage(url: URL(string: "https://i.ytimg.com/vi/\(clip.id)/oar2.jpg")) { p in
                    if let i = p.image {
                        i.resizable().scaledToFill()
                    } else if p.error != nil {
                        AsyncImage(url: URL(string: "https://i.ytimg.com/vi/\(clip.id)/hqdefault.jpg")) { i in i.resizable().scaledToFill() } placeholder: { Color(white: 0.08) }
                    } else {
                        Color(white: 0.08)
                    }
                }
            } else if let u = clip.thumb {
                AsyncImage(url: u) { i in i.resizable().scaledToFill() } placeholder: { Color(white: 0.08) }
            } else {
                Color(white: 0.08)
            }
        }
        .accessibilityHidden(true)
    }
}

/// Where a clip comes from, small, beside its creator.
private struct SourceBadge: View {
    let source: ClipSource

    var body: some View {
        HStack(spacing: 4) {
            Circle().fill(color).frame(width: 6, height: 6)
            Text(source.label)
        }
        .font(.caption2.weight(.semibold))
        .foregroundStyle(.white.opacity(0.85))
        .padding(.horizontal, 7)
        .padding(.vertical, 3)
        .background(.white.opacity(0.12), in: .capsule)
        .fixedSize()
        .accessibilityLabel(Text("From \(source.label)"))
    }

    private var color: Color {
        switch source {
        case .youtube: Color(red: 1, green: 0.2, blue: 0.2)
        case .twitch: Color(red: 0.6, green: 0.4, blue: 1)
        case .tiktok: Color(red: 0.15, green: 0.95, blue: 0.95)
        }
    }
}

private struct Progress: View {
    let clip: ShortsModel.Clip
    let active: Bool
    @Environment(ShortsModel.self) private var shorts

    var body: some View {
        GeometryReader { g in
            let d = shorts.duration
            Capsule().fill(.white.opacity(0.16))
            if active, d > 0 {
                Capsule().fill(.white.opacity(0.85)).frame(width: g.size.width * min(1, shorts.time / d))
            }
        }
        .frame(height: 2)
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .accessibilityHidden(true)
    }
}

/// Who made it, and how much of it the person knows.
private struct ClipCaption: View {
    let clip: ShortsModel.Clip
    @Environment(ShortsModel.self) private var shorts

    var body: some View {
        // A shared link comes without its channel.
        let name = clip.channelName.isEmpty ? clip.title : clip.channelName
        HStack(spacing: 6) {
            if !name.isEmpty { Text(name).lineLimit(1) }
            SourceBadge(source: clip.source)
            if case .ready(_, let known?)? = shorts.subtitles[clip.id] {
                if !name.isEmpty { Text("·") }
                Text("\(known)% known").foregroundStyle(known >= 85 ? Color.green : known >= 70 ? .yellow : .orange).fixedSize()
            } else if clip.forLearners {
                if !name.isEmpty { Text("·") }
                Text("For learners").fixedSize()
            }
            Spacer(minLength: 8)
            Today().monospacedDigit()
        }
        .font(.footnote.weight(.medium))
        .foregroundStyle(.secondary)
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
    }
}

// MARK: - the lines under the video

private struct SubtitlePanel: View {
    let clip: ShortsModel.Clip
    /// Room for the line before as well.
    let tall: Bool
    @Environment(ShortsModel.self) private var shorts
    /// Where the tapped word is, for the card's pointer.
    @State private var wordX: CGFloat = 60

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if shorts.lookup == nil { ClipCaption(clip: clip).padding(.horizontal, 4) }
            switch shorts.subtitles[clip.id] ?? .loading {
            case .loading:
                note("Loading subtitles…", spinner: true)
            case .none:
                note("No \(Language.displayName(shorts.lang)) subtitles on this one. Swipe for the next.")
            case .failed(let m):
                Text(m).font(.callout).foregroundStyle(.secondary).padding(.horizontal, 4)
            case .ready(let cues, _):
                if let l = shorts.lookup {
                    WordCard(lookup: l, pointer: wordX)
                        .id(l.word.text)
                        .transition(.scale(scale: 0.96, anchor: UnitPoint(x: 0.3, y: 1)).combined(with: .opacity))
                }
                lines(cues)
            }
        }
        .padding(.horizontal, 12)
        .padding(.top, 8)
        .padding(.bottom, shorts.lookup == nil ? 0 : 10)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .coordinateSpace(.named("shorts.panel"))
        .onPreferenceChange(PickedWord.self) { x in if let x { wordX = x - 12 } }
        .clipped()
        .animation(.snappy(duration: 0.28), value: shorts.cue)
        .animation(.snappy(duration: 0.25), value: shorts.lookup?.word.text)
    }

    /// The line being said in a card, the next one dimmed under it where there is room, and on a
    /// tall panel the one before.
    private func lines(_ cues: [ShortsModel.Cue]) -> some View {
        let now = shorts.cue ?? -1
        let alone = shorts.lookup != nil
        return VStack(alignment: .leading, spacing: 4) {
            if tall, !alone {
                // The first line has none before it; its card still sits where every other one does.
                if now <= 0 { Color.clear.frame(height: 32) } else { row(cues, now - 1, now) }
            }
            row(cues, now, now)
            if !alone, cues.indices.contains(now + 1) {
                ViewThatFits(in: .vertical) {
                    row(cues, now + 1, now)
                    Color.clear.frame(height: 0)
                }
            }
        }
    }

    @ViewBuilder private func row(_ cues: [ShortsModel.Cue], _ i: Int, _ now: Int) -> some View {
        if cues.indices.contains(i) { LineRow(cue: cues[i], index: i, current: i == now).id(i).transition(.opacity) }
    }

    private func note(_ t: LocalizedStringKey, spinner: Bool = false) -> some View {
        HStack(spacing: 8) {
            if spinner { ProgressView().controlSize(.small) }
            Text(t).font(.callout).foregroundStyle(.secondary)
        }
        .padding(.horizontal, 4)
    }
}

private struct PickedWord: PreferenceKey {
    static let defaultValue: CGFloat? = nil
    static func reduce(value: inout CGFloat?, nextValue: () -> CGFloat?) { value = value ?? nextValue() }
}

private struct LineRow: View {
    let cue: ShortsModel.Cue
    let index: Int
    let current: Bool
    @Environment(ShortsModel.self) private var shorts
    /// The old text is gone before the new one is there: two lines never show through each other.
    private static let swap = AnyTransition.asymmetric(insertion: .opacity.animation(.easeOut(duration: 0.18).delay(0.06)), removal: .opacity.animation(.easeOut(duration: 0.06)))

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if current {
                Group {
                    LineView(cue: cue)
                    translation
                }
                .transition(Self.swap)
            } else {
                Button { shorts.jump(to: index) } label: {
                    Text(cue.text)
                        .font(.body.weight(.semibold))
                        .foregroundStyle(.white.opacity(0.38))
                        .lineLimit(1)
                        .frame(maxWidth: .infinity, minHeight: 32, alignment: .leading)
                        .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .transition(Self.swap)
                .accessibilityHint(Text("Plays this line"))
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, current ? 10 : 0)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(white: 0.15).opacity(current ? 1 : 0), in: .rect(cornerRadius: 16, style: .continuous))
        .contentShape(.rect)
        // Beside the words: closes the word card and goes on.
        .onTapGesture { if current { shorts.closeLookup() } }
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    }

    @ViewBuilder private var translation: some View {
        if let t = shorts.translation {
            let open = shorts.showTranslation || shorts.revealed.contains(index)
            Button { shorts.reveal() } label: {
                Text(t)
                    .font(.callout)
                    .foregroundStyle(.white.opacity(0.75))
                    .multilineTextAlignment(.leading)
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
                    .blur(radius: open ? 0 : 6)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .allowsHitTesting(!open)
            .accessibilityLabel(open ? Text(t) : Text("Show Translation"))
            .accessibilityIdentifier("shorts.translation")
        } else {
            // Holds the place, so the card doesn't jump when it comes.
            Text(" ").font(.callout).accessibilityHidden(true)
        }
    }
}

/// One subtitle line: every word a button, in its status colour; words light up as they are said.
private struct LineView: View {
    let cue: ShortsModel.Cue
    @Environment(ShortsModel.self) private var shorts

    /// A word with the punctuation that belongs to it, so it never starts a row on its own.
    struct Unit { var before = ""; var word: ShortsModel.Word?; var after = ""; var space = false }

    static func units(_ words: [ShortsModel.Word]) -> [Unit] {
        var out: [Unit] = []
        var before = ""
        for w in words {
            if !w.key.isEmpty {
                out.append(Unit(before: before, word: w))
                before = ""
            } else if out.isEmpty {
                before += w.text
            } else if let cut = w.text.lastIndex(where: \.isWhitespace) {
                out[out.count - 1].after += w.text[..<cut].trimmingCharacters(in: .whitespaces)
                out[out.count - 1].space = true
                before = String(w.text[w.text.index(after: cut)...])
            } else if let f = w.text.first, "¿¡«“‘([「『".contains(f) {
                before = w.text
            } else {
                out[out.count - 1].after += w.text
            }
        }
        if !before.isEmpty { out.append(Unit(before: before)) }
        return out
    }

    var body: some View {
        let t = shorts.time
        LineLayout(rowSpacing: 2) {
            ForEach(Array(Self.units(cue.words).enumerated()), id: \.offset) { _, u in
                HStack(alignment: .lastTextBaseline, spacing: 0) {
                    if !u.before.isEmpty { Text(u.before) }
                    if let w = u.word { word(w, said: w.at.map { $0 <= t + 0.08 } ?? true) }
                    if !u.after.isEmpty { Text(u.after) }
                    if u.space { Text(" ") }
                }
            }
        }
        .font([Font.title3, .title2, .title][min(2, max(0, shorts.textSize))].weight(.semibold))
        .foregroundStyle(.white)
        .environment(\.layoutDirection, (Language.all.first { $0.code == shorts.lang }?.rtl ?? false) ? .rightToLeft : .leftToRight)
        .accessibilityIdentifier("shorts.line")
    }

    private func word(_ w: ShortsModel.Word, said: Bool) -> some View {
        let s = shorts.status(w.key)
        let picked = shorts.lookup?.word == w
        let reading = shorts.hasReadings && shorts.showReadings ? shorts.readings[w.text] ?? "" : ""
        return Button { shorts.tap(w) } label: {
            VStack(spacing: 0) {
                if !reading.isEmpty, reading != w.text {
                    Text(reading).font(.caption2.weight(.medium)).foregroundStyle(picked ? Color.black.opacity(0.7) : .white.opacity(0.65)).fixedSize().padding(.horizontal, 2)
                }
                Text(w.text)
                    .foregroundStyle(picked ? Color.black : s == .learning ? s.color : .white)
                    .underline(s == .new && !picked, pattern: .dot, color: WordStatus.new.color)
                    .fixedSize() // never "…" while the line makes room for a reading
            }
            .opacity(said || picked || shorts.lookup != nil ? 1 : 0.5)
            .background { if picked { RoundedRectangle(cornerRadius: 6, style: .continuous).fill(.white).padding(.horizontal, -3).padding(.vertical, -1) } }
            .padding(.vertical, 3)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .background {
            if picked { GeometryReader { g in Color.clear.preference(key: PickedWord.self, value: g.frame(in: .named("shorts.panel")).midX) } }
        }
        .accessibilityLabel(Text(w.text))
        .accessibilityValue(Text(s.title))
        .accessibilityHint(Text("Looks the word up"))
    }
}

private struct LineLayout: Layout {
    var rowSpacing: CGFloat

    private func rows(_ width: CGFloat, _ subviews: Subviews) -> [(items: [(Int, CGSize)], height: CGFloat)] {
        var out: [(items: [(Int, CGSize)], height: CGFloat)] = []
        var x: CGFloat = 0
        for (i, v) in subviews.enumerated() {
            let s = v.sizeThatFits(.unspecified)
            if out.isEmpty || x + s.width > width + 0.5 { out.append(([], 0)); x = 0 }
            out[out.count - 1].items.append((i, s))
            out[out.count - 1].height = max(out[out.count - 1].height, s.height)
            x += s.width
        }
        return out
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        let r = rows(width, subviews)
        let h = r.map(\.height).reduce(0, +) + rowSpacing * CGFloat(max(0, r.count - 1))
        let w = r.map { $0.items.map(\.1.width).reduce(0, +) }.max() ?? 0
        return CGSize(width: width.isFinite ? width : w, height: h)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for r in rows(bounds.width, subviews) {
            var x = bounds.minX
            for (i, s) in r.items {
                subviews[i].place(at: CGPoint(x: x, y: y + r.height - s.height), proposal: ProposedViewSize(s))
                x += s.width
            }
            y += r.height + rowSpacing
        }
    }
}

// MARK: - a tapped word

/// What a tapped word means, on a light card that points at it.
private struct WordCard: View {
    let lookup: ShortsModel.Lookup
    /// Where the word is, from the card's left edge.
    let pointer: CGFloat
    @Environment(ShortsModel.self) private var shorts
    @State private var side = Side.meaning

    enum Side: String, CaseIterable, Identifiable {
        case meaning, usage
        var id: String { rawValue }
        var title: LocalizedStringKey { self == .meaning ? "Meaning" : "Usage" }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            head
            sides
            ScrollView {
                Group { if side == .meaning { meaning } else { usage } }
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .scrollBounceBehavior(.basedOnSize)
            buttons
        }
        .padding(14)
        .background(.white, in: .rect(cornerRadius: 18, style: .continuous))
        .overlay(alignment: .bottomLeading) {
            GeometryReader { g in
                Pointer().fill(.white).frame(width: 20, height: 9)
                    .offset(x: min(max(16, pointer - 10), g.size.width - 36), y: g.size.height - 0.5)
            }
            .allowsHitTesting(false)
        }
        .padding(.bottom, 3)
        .environment(\.colorScheme, .light)
        .foregroundStyle(.black)
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .accessibilityElement(children: .contain)
        .accessibilityAction(.escape) { shorts.closeLookup() }
    }

    private var head: some View {
        HStack(alignment: .top, spacing: 8) {
            VStack(alignment: .leading, spacing: 1) {
                Text(lookup.word.text).font(.title2.weight(.bold)).lineLimit(1).minimumScaleFactor(0.6)
                if !lookup.reading.isEmpty { Text(lookup.reading).font(.subheadline).foregroundStyle(.secondary).lineLimit(1) }
                if !lookup.base.isEmpty, lookup.base.lowercased() != lookup.word.key { Text("from \(lookup.base)").font(.subheadline).foregroundStyle(.secondary).lineLimit(1) }
            }
            Spacer(minLength: 0)
            Menu {
                Picker("Status", selection: Binding(get: { shorts.status(lookup.word.key) }, set: { shorts.mark($0) })) {
                    ForEach(WordStatus.allCases) { s in Text(s.title).tag(s) }
                }
            } label: {
                let s = shorts.status(lookup.word.key)
                HStack(spacing: 5) {
                    Circle().fill(s.color).frame(width: 8, height: 8)
                    Text(s.title).font(.subheadline.weight(.medium))
                    Image(systemName: "chevron.down").font(.caption2.weight(.bold)).foregroundStyle(.secondary)
                }
                .frame(minHeight: 44)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("shorts.status")
            Button { shorts.speak(lookup.word.text) } label: {
                Image(systemName: "speaker.wave.2.fill").font(.callout).foregroundStyle(Color.accentColor)
                    .frame(width: 44, height: 44).background(Color.accentColor.opacity(0.12), in: .rect(cornerRadius: 11, style: .continuous))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Text("Say It"))
        }
    }

    private var sides: some View {
        HStack(spacing: 18) {
            ForEach(Side.allCases) { x in
                Button { side = x } label: {
                    Text(x.title).font(.subheadline.weight(side == x ? .bold : .medium))
                        .foregroundStyle(side == x ? Color.black : .secondary)
                        .padding(.bottom, 6)
                        .overlay(alignment: .bottom) { if side == x { Rectangle().fill(.black).frame(height: 2) } }
                        .contentShape(.rect.inset(by: -8))
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(side == x ? .isSelected : [])
            }
            Spacer(minLength: 0)
        }
        .background(alignment: .bottom) { Rectangle().fill(.black.opacity(0.1)).frame(height: 1) }
    }

    @ViewBuilder private var meaning: some View {
        if lookup.loading {
            ProgressView().controlSize(.small).frame(minHeight: 30)
        } else if let e = lookup.error {
            Text(e).font(.subheadline).foregroundStyle(.secondary)
        } else {
            VStack(alignment: .leading, spacing: 4) {
                Text(lookup.translation.isEmpty ? String(localized: "No translation found.") : lookup.translation)
                    .font(.headline)
                    .accessibilityIdentifier("shorts.meaning")
                if let r = lookup.rank { Text(Self.common(r)).font(.footnote).foregroundStyle(.secondary) }
                ForEach(Array(lookup.meanings.enumerated()), id: \.offset) { _, m in
                    (Text(m.pos).fontWeight(.medium) + Text(m.pos.isEmpty ? "" : "  ") + Text(m.terms.joined(separator: ", ")).foregroundStyle(.secondary))
                        .font(.subheadline)
                }
            }
        }
    }

    private static func common(_ rank: Int) -> LocalizedStringKey {
        switch rank {
        case 1...1000: "Very common"
        case 1001...5000: "Common"
        case 5001...20000: "Less common"
        default: "Rare"
        }
    }

    private var usage: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let line = shorts.line { example(line.text, shorts.translation ?? "") }
            if let more = lookup.examples {
                ForEach(Array(more.enumerated()), id: \.offset) { _, e in example(e.text, e.translation) }
            } else {
                ProgressView().controlSize(.small)
            }
        }
        .task { await shorts.loadExamples() }
    }

    private func example(_ t: String, _ tr: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(t).font(.subheadline.weight(.semibold))
            if !tr.isEmpty { Text(tr).font(.subheadline).foregroundStyle(.secondary) }
        }
    }

    private var buttons: some View {
        HStack(spacing: 10) {
            Button { shorts.know() } label: {
                wide(Text("I Know This")).foregroundStyle(Color.accentColor).background(Color.accentColor.opacity(0.12), in: .rect(cornerRadius: 12, style: .continuous))
            }
            .accessibilityIdentifier("shorts.know")
            Button { Task { await shorts.makeCard() } } label: {
                Group {
                    switch lookup.card {
                    case .making: wide(ProgressView().controlSize(.small).tint(.white))
                    case .made: wide(Label("Saved", systemImage: "checkmark"))
                    case .failed: wide(Text("Try Again"))
                    case .none: wide(Text("Save Word"))
                    }
                }
                .foregroundStyle(.white)
                .background(lookup.card == .made ? WordStatus.known.color : .accentColor, in: .rect(cornerRadius: 12, style: .continuous))
            }
            .disabled(lookup.loading || lookup.card == .making || lookup.card == .made)
            .sensoryFeedback(.success, trigger: lookup.card == .made)
            .accessibilityHint(Text("Makes a card to review"))
            .accessibilityIdentifier("shorts.card")
        }
        .buttonStyle(.plain)
    }

    private func wide(_ v: some View) -> some View {
        v.font(.subheadline.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8).frame(maxWidth: .infinity, minHeight: 44)
    }
}

private struct Pointer: Shape {
    func path(in r: CGRect) -> Path {
        Path { p in
            p.move(to: CGPoint(x: r.minX, y: r.minY))
            p.addLine(to: CGPoint(x: r.maxX, y: r.minY))
            p.addLine(to: CGPoint(x: r.midX, y: r.maxY))
            p.closeSubpath()
        }
    }
}

// MARK: - a quiz between clips

private struct QuizPage: View {
    let quiz: ShortsModel.Quiz
    @Environment(ShortsModel.self) private var shorts
    /// The question on screen; it moves on a moment after an answer.
    @State private var at = 0

    private var right: Int { quiz.questions.filter { $0.picked == $0.answer }.count }

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            Spacer(minLength: 0)
            if quiz.questions.indices.contains(at) {
                question(quiz.questions[at]).id(at).transition(.push(from: .trailing))
            } else {
                done
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 24)
        .frame(maxWidth: 560)
        .frame(maxWidth: .infinity)
        .animation(.snappy(duration: 0.3), value: at)
        .onAppear { at = quiz.questions.firstIndex { $0.picked == nil } ?? quiz.questions.count }
    }

    @ViewBuilder private func question(_ q: ShortsModel.Question) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("From what you just watched, \(at + 1) of \(quiz.questions.count)").font(.subheadline).foregroundStyle(.secondary)
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(q.word).font(.largeTitle.weight(.bold))
                Button { shorts.speak(q.word) } label: { Image(systemName: "speaker.wave.2.fill").frame(width: 44, height: 44) }
                    .buttonStyle(.plain).accessibilityLabel(Text("Say It"))
            }
            if !q.line.isEmpty { Text(q.line).font(.title3).foregroundStyle(.secondary) }
            VStack(spacing: 10) {
                ForEach(q.choices, id: \.self) { c in
                    Button { pick(q, c) } label: {
                        HStack {
                            Text(c).font(.body.weight(.medium)).multilineTextAlignment(.leading)
                            Spacer()
                            if q.picked != nil, c == q.answer { Image(systemName: "checkmark") } else if q.picked == c { Image(systemName: "xmark") }
                        }
                        .padding(.horizontal, 16)
                        .frame(maxWidth: .infinity, minHeight: 52)
                        .foregroundStyle(q.picked != nil && c == q.answer ? Color.black : .white)
                        .background(fill(q, c), in: .rect(cornerRadius: 14, style: .continuous))
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .disabled(q.picked != nil)
                }
            }
        }
    }

    private func fill(_ q: ShortsModel.Question, _ c: String) -> Color {
        guard let p = q.picked else { return .white.opacity(0.12) }
        if c == q.answer { return WordStatus.known.color }
        return p == c ? .red.opacity(0.55) : .white.opacity(0.06)
    }

    private func pick(_ q: ShortsModel.Question, _ c: String) {
        shorts.answer(quiz.id, q.key, c)
        let wait = c == q.answer ? 0.7 : 1.8
        Task {
            try? await Task.sleep(for: .seconds(wait))
            at += 1
        }
    }

    private var done: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("\(right) of \(quiz.questions.count) right").font(.largeTitle.weight(.bold))
            Text("Clips watched: \(quiz.clips). Words looked up: \(quiz.tapped).").font(.title3).foregroundStyle(.secondary)
            let got = quiz.questions.filter { $0.picked == $0.answer && shorts.status($0.key) != .known }
            if !got.isEmpty {
                Text("Mark as known").font(.subheadline).foregroundStyle(.secondary).padding(.top, 10)
                ForEach(got) { q in
                    Button { shorts.mark(q.key, .known) } label: {
                        HStack {
                            Text(q.word).fontWeight(.semibold)
                            Text(q.answer).foregroundStyle(.secondary)
                            Spacer()
                            Image(systemName: "checkmark.circle")
                        }
                        .padding(.horizontal, 16)
                        .frame(minHeight: 48)
                        .background(.white.opacity(0.1), in: .rect(cornerRadius: 12, style: .continuous))
                    }
                    .buttonStyle(.plain)
                }
            }
            Button { shorts.next() } label: {
                Text("Keep Watching").font(.headline).frame(maxWidth: .infinity, minHeight: 52).foregroundStyle(.black).background(.white, in: .rect(cornerRadius: 14, style: .continuous))
            }
            .buttonStyle(.plain)
            .padding(.top, 10)
        }
    }
}
