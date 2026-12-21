import SwiftUI

/// The first tab, and the place to study: a greeting over a small house, the day in up to three steps
/// with one button for the next of them, and the videos to go on with. Everything else is a tap away.
struct HomeTab: View {
    @Environment(AppModel.self) private var model
    @Environment(AppRouter.self) private var router
    @Environment(HomeModel.self) private var home
    @AppStorage("house.extras") private var extrasOn = true
    @State private var path: [HomePage] = []
    @State private var showLanguages = false

    private var lang: String { model.targetLang }
    /// No words in this language and nothing done at all.
    private var firstRun: Bool { home.untouched && model.words(in: lang).isEmpty }

    private var plan: DayPlan { home.plan(model) }

    /// One window per step of the day; while the first load is on its way, the ones shown last time.
    private var lights: [Bool] {
        if home.phase == .ready { return plan.lights }
        return HouseWidget.lastLights ?? plan.lights.map { _ in false }
    }

    var body: some View {
        NavigationStack(path: $path) {
            GeometryReader { screen in
                let bar = screen.safeAreaInsets.top
                ScrollView {
                    VStack(spacing: 0) {
                        HomeHeader(lang: lang, lights: lights, extras: HouseExtras(streak: home.streak, on: extrasOn), bar: bar)
                        VStack(alignment: .leading, spacing: 28) {
                            switch home.phase {
                            case .failed(let message): HomeProblem(message: message, retry: home.retry)
                            case .loading: DayCard(plan: plan, home: home).redacted(reason: .placeholder).disabled(true)
                            case .ready:
                                DayCard(plan: plan, home: home)
                                ContinueShelf(home: home, showAll: { path.append(.recents) })
                                if !firstRun { ProgressCard(home: home) { path.append(.activity) } }
                            }
                        }
                        .padding(.horizontal, 20)
                        // The first card sits on the hill.
                        .padding(.top, -36)
                        .padding(.bottom, 32)
                        .frame(maxWidth: 640)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Today")
            .navigationBarTitleDisplayMode(.inline)
            .refreshable {
                if model.connected { await model.sync() }
                await home.load()
            }
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    LanguageButton(code: lang) { showLanguages = true }
                }
                // The greeting is the title.
                ToolbarItem(placement: .principal) { Text(verbatim: "").accessibilityHidden(true) }
                ToolbarItem(placement: .topBarTrailing) { SettingsButton() }
            }
            .navigationDestination(for: HomePage.self) { page in
                switch page {
                case .activity: ActivityView(home: home)
                case .recents: RecentVideosView(home: home)
                }
            }
        }
        // A happy buzz when the last window lights up (the end of a session has its own).
        .sensoryFeedback(.success, trigger: plan.next == nil && home.phase == .ready) { old, new in !old && new && router.study == nil }
        .sheet(isPresented: $showLanguages) { LanguagePickerSheet() }
    }
}

/// The greeting, in the language being learned, with the house on its hill below it. The house
/// keeps its size; very large text makes the sky taller instead of running into the house.
private struct HomeHeader: View {
    let lang: String
    let lights: [Bool]
    let extras: HouseExtras
    /// The bars above, which the sky goes under.
    let bar: CGFloat

    /// The scene's height, and the room the house and its hill need below the greeting.
    private static let scene: CGFloat = 250
    private static let houseRoom: CGFloat = 166

    var body: some View {
        let hour = Calendar.current.component(.hour, from: .now)
        let local = Greeting.local(hour: hour)
        let text = Greeting.text(lang, hour: hour) ?? local
        VStack(alignment: .leading, spacing: 2) {
            Button { Speaker.shared.say(text, lang: lang) } label: {
                Text(text).font(.largeTitle.weight(.bold)).foregroundStyle(Color.primary)
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(.isHeader)
            .accessibilityHint(Text("Says it out loud"))
            .accessibilityIdentifier("home.greeting")
            if text != local { Text(local).font(.subheadline.weight(.medium)).foregroundStyle(Color.primary.opacity(0.65)) }
        }
        .dynamicTypeSize(...DynamicTypeSize.accessibility3)
        .frame(maxWidth: 600, alignment: .leading)
        .padding(.horizontal, 24)
        .padding(.top, 8)
        .padding(.bottom, Self.houseRoom)
        .frame(maxWidth: .infinity, minHeight: Self.scene, alignment: .top)
        .background {
            GeometryReader { g in
                VStack(spacing: 0) {
                    // More sky above the scene when the greeting needs it, and when pulling down.
                    HouseScene.Above(hour: hour)
                    HouseScene(lights: lights, hour: hour, extras: extras, column: min(g.size.width, 600))
                        .frame(height: Self.scene)
                }
                .overlay(alignment: .top) {
                    HouseScene.Above(hour: hour).frame(height: 600).offset(y: -600)
                }
            }
                .mask(alignment: .bottom) {
                    // The hill fades into the page; the sky above isn't cut.
                    VStack(spacing: 0) {
                        Color.black.frame(height: 2000)
                        LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom).frame(height: 48)
                    }
                }
                .padding(.top, -bar)
        }
    }
}

enum HomePage: Hashable { case activity, recents }

/// A word to open on the Study page.
struct StudyWord: Identifiable, Hashable {
    let word: String
    let lang: String
    var id: String { lang + "|" + word }
}

/// An inset grouped list that keeps a readable width on iPad and in landscape.
struct WideList<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        List { content }
            .listStyle(.insetGrouped)
            .readableWidth()
    }
}

/// Wide margins once the screen is wider than a line of text should be.
private struct ReadableWidth: ViewModifier {
    var maxWidth: CGFloat = 720
    @State private var width: CGFloat = 0

    func body(content: Content) -> some View {
        content
            .contentMargins(.horizontal, width > maxWidth + 40 ? (width - maxWidth) / 2 : nil, for: .scrollContent)
            .background {
                GeometryReader { g in
                    Color(.systemGroupedBackground).onChange(of: g.size.width, initial: true) { _, w in width = w }
                }
                .ignoresSafeArea()
            }
    }
}

extension View {
    /// The line under the row runs along all of its content, not only from its first text.
    func fullSeparator() -> some View { alignmentGuide(.listRowSeparatorLeading) { _ in 0 } }

    func readableWidth() -> some View { modifier(ReadableWidth()) }
}

/// The language being learned, as its flag; opens the languages.
struct LanguageButton: View {
    let code: String
    let action: () -> Void

    var body: some View {
        Button(action: action) { FlagView(code: code, size: 30) }
            .buttonBorderShape(.circle)
            .accessibilityLabel(Text("Languages"))
            .accessibilityValue(Text("Learning \(Language.displayName(code))"))
            .accessibilityIdentifier("home.language")
    }
}

/// A section's title with an optional button at its end, in the size first-party apps use above a shelf.
struct SectionTitle: View {
    let title: LocalizedStringKey
    var more: LocalizedStringKey = "See All"
    var action: (() -> Void)?

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title)
                .font(.title3.weight(.bold))
                .foregroundStyle(Color.primary)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 12)
            if let action {
                Button(more, action: action)
                    .font(.subheadline)
                    .foregroundStyle(.tint)
                    .buttonStyle(.borderless)
            }
        }
        .textCase(nil)
    }
}

private struct HomeProblem: View {
    let message: String
    let retry: () -> Void

    var body: some View {
        ContentUnavailableView {
            Label("Today Didn’t Load", systemImage: Connectivity.shared.offline ? "wifi.slash" : "exclamationmark.triangle")
        } description: {
            Text(message)
        } actions: {
            Button("Try Again", action: retry).buttonStyle(.borderedProminent)
        }
    }
}

/// The daily goal: minutes of watching a day (settings.goalMinutes, the ring here and in Shorts).
struct GoalPicker<Title: View>: View {
    @ViewBuilder let title: Title
    @Environment(AppModel.self) private var model

    var body: some View {
        Picker(selection: Binding(
            get: { model.goalMinutes },
            set: { m in Task { await model.set("goalMinutes", .number(Double(m))) } }
        )) {
            ForEach(AppModel.goals(with: model.goalMinutes), id: \.self) { m in
                (m == 0 ? Text("Off") : Text("\(m) min")).tag(m)
            }
        } label: {
            title
        }
        .accessibilityIdentifier("goal.picker")
    }
}

extension GoalPicker where Title == Label<Text, Image> {
    init() { self.init { Label("Daily Goal", systemImage: "target") } }
}

// MARK: - today

/// A rounded card on Home.
struct HomeCard<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        VStack(spacing: 0) { content }
            .frame(maxWidth: .infinity)
            .background(Color(.secondarySystemGroupedBackground))
            .clipShape(.rect(cornerRadius: 26, style: .continuous))
    }
}

struct HomeTitle: View {
    let title: LocalizedStringKey
    init(_ title: LocalizedStringKey) { self.title = title }

    var body: some View {
        Text(title).font(.title3.weight(.bold)).accessibilityAddTraits(.isHeader)
    }
}

/// The day's steps. The next one is open with its button; the others are a line each, and can be
/// tapped in any order.
private struct DayCard: View {
    let plan: DayPlan
    let home: HomeModel
    @Environment(AppModel.self) private var model
    @Environment(AppRouter.self) private var router
    @Environment(\.openTab) private var openTab

    var body: some View {
        HomeCard {
            if plan.next == nil {
                VStack(spacing: 4) {
                    Text("That’s today done").font(.title2.weight(.bold))
                    Text("All the lights are on. See you tomorrow, or stay for a video.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                .multilineTextAlignment(.center)
                .padding(.horizontal, 20)
                .padding(.vertical, 22)
                .accessibilityElement(children: .combine)
                Divider().padding(.leading, 60)
            }
            ForEach(plan.entries) { e in
                if e.step == plan.next { open(e) } else { line(e) }
                if e != plan.entries.last { Divider().padding(.leading, 60) }
            }
        }
        .animation(.snappy, value: plan)
    }

    private func open(_ e: DayPlan.Entry) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .firstTextBaseline, spacing: 14) {
                icon(e)
                VStack(alignment: .leading, spacing: 3) {
                    Text(title(e.step)).font(.title3.weight(.bold))
                    Text(detail(e.step)).font(.subheadline).foregroundStyle(.secondary)
                }
                .fixedSize(horizontal: false, vertical: true)
            }
            .accessibilityElement(children: .combine)
            StudyButton(title: button(e.step)) { go(e.step) }
                .accessibilityIdentifier("home.next")
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func line(_ e: DayPlan.Entry) -> some View {
        Button { go(e.step) } label: {
            HStack(spacing: 14) {
                icon(e)
                Text(title(e.step)).foregroundStyle(e.done ? .secondary : .primary)
                Spacer(minLength: 8)
                if !e.done { Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary) }
            }
            .padding(.horizontal, 20)
            .frame(minHeight: 56)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityValue(e.done ? Text("Done") : Text(verbatim: ""))
    }

    private func icon(_ e: DayPlan.Entry) -> some View {
        Image(systemName: e.done ? "checkmark.circle.fill" : symbol(e.step))
            .font(.title3)
            .foregroundStyle(e.done ? AnyShapeStyle(WordStatus.known.color) : AnyShapeStyle(.tint))
            .frame(width: 26)
            .accessibilityHidden(true)
    }

    private func symbol(_ s: DayPlan.Step) -> String {
        switch s {
        case .newWords: "leaf.fill"
        case .review: "rectangle.on.rectangle.angled.fill"
        case .watch: "play.circle.fill"
        }
    }

    private func title(_ s: DayPlan.Step) -> String {
        let done = plan.entries.first { $0.step == s }?.done ?? false
        switch s {
        case .newWords: return done ? String(localized: "New words learned") : String(localized: "Learn a few new words")
        case .review:
            if done { return String(localized: "Cards reviewed") }
            return inflected("Review ^[\(home.cards.due) card](inflect: true)")
        case .watch:
            let m = Int(home.today.watch / 60)
            if done { return inflected("Watched ^[\(m) minute](inflect: true)") }
            return inflected("Watch for ^[\(max(1, model.goalMinutes - m)) minute](inflect: true)")
        }
    }

    private func detail(_ s: DayPlan.Step) -> String {
        switch s {
        case .newWords:
            let n = max(1, DayPlan.wordsADay - model.newWordsToday(in: model.targetLang))
            let fromVideos = !model.learnNext(in: model.targetLang, limit: 1).isEmpty
            if n == 1 { return fromVideos ? String(localized: "One word you keep hearing in your videos") : String(localized: "One word you’ll hear everywhere") }
            return fromVideos ? String(localized: "\(n) words you keep hearing in your videos") : String(localized: "\(n) words you’ll hear everywhere")
        case .review:
            // About ten seconds a card.
            let minutes = max(1, Int((Double(home.cards.due) / 6).rounded()))
            return minutes == 1 ? String(localized: "About a minute") : String(localized: "About \(minutes) minutes")
        case .watch: return String(localized: "Shorts in \(Language.displayName(model.targetLang)), with words you can tap. Videos in Watch count too.")
        }
    }

    private func button(_ s: DayPlan.Step) -> LocalizedStringKey {
        switch s {
        case .newWords: "Start"
        case .review: "Review"
        case .watch: "Watch Shorts"
        }
    }

    private func go(_ s: DayPlan.Step) {
        switch s {
        case .newWords: router.study = .newWords
        case .review: router.study = .review
        case .watch: openTab(.shorts)
        }
    }
}

/// How it is going, in one line; the charts are behind it.
private struct ProgressCard: View {
    let home: HomeModel
    let open: () -> Void
    @Environment(AppModel.self) private var model

    var body: some View {
        let known = model.languages.first { $0.code == model.targetLang }?.known ?? 0
        Button(action: open) {
            HomeCard {
                HStack(spacing: 0) {
                    // Side by side, or one above the other when the text is very large.
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 0) { numbers(known) }
                        VStack(alignment: .leading, spacing: 14) { numbers(known) }
                    }
                    Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary).padding(.trailing, 20)
                }
                .padding(.vertical, 18)
            }
            .contentShape(.rect)
        }
        .buttonStyle(PressDown())
        .accessibilityElement(children: .combine)
        .accessibilityHint(Text("Shows your progress"))
        .accessibilityIdentifier("home.progress")
    }

    @ViewBuilder private func numbers(_ known: Int) -> some View {
        number(known, "words known", symbol: "checkmark.circle.fill", color: WordStatus.known.color)
        number(home.streak, "days in a row", symbol: "flame.fill", color: .orange)
    }

    private func number(_ n: Int, _ label: LocalizedStringKey, symbol: String, color: Color) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 6) {
                Image(systemName: symbol).font(.subheadline).foregroundStyle(color)
                Text(n, format: .number).font(.title2.weight(.bold)).monospacedDigit().foregroundStyle(Color.primary)
            }
            Text(label).font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.leading, 20)
    }
}

/// A day's minutes against the goal: the accent colour on the way, green once it is reached.
struct GoalRing<Center: View>: View {
    let progress: Double
    let width: CGFloat
    @ViewBuilder let center: Center

    var body: some View {
        let color = progress >= 1 ? WordStatus.known.color : Color.accentColor
        ZStack {
            Circle().stroke(color.opacity(0.18), lineWidth: width)
            Circle().trim(from: 0, to: min(1, max(0, progress)))
                .stroke(color, style: StrokeStyle(lineWidth: width, lineCap: .round))
                .rotationEffect(.degrees(-90))
                .animation(.easeOut(duration: 0.4), value: progress)
            center
        }
        .padding(width / 2)
    }
}

// MARK: - continue watching

private struct ContinueShelf: View {
    let home: HomeModel
    let showAll: () -> Void
    @Environment(AppModel.self) private var model

    private func find() {
        if let url = HomeModel.findVideos(in: model.targetLang) { SublingRuntime.shared.openInWatch?(url) }
    }

    var body: some View {
        if home.recents.isEmpty {
            Button(action: find) {
                HomeCard {
                    HStack(spacing: 14) {
                        Image(systemName: "magnifyingglass").font(.title3).foregroundStyle(.tint).frame(width: 26)
                        Text("Find \(Language.displayName(model.targetLang)) Videos").foregroundStyle(Color.primary)
                        Spacer(minLength: 8)
                        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                    }
                    .padding(.horizontal, 20)
                    .frame(minHeight: 56)
                }
            }
            .buttonStyle(PressDown())
        } else {
            VStack(alignment: .leading, spacing: 12) {
                SectionTitle(title: "Keep Watching", action: home.recents.count > 3 ? showAll : nil)
                ScrollView(.horizontal) {
                    HStack(alignment: .top, spacing: 14) {
                        ForEach(home.recents.prefix(8)) { r in RecentCard(video: r, home: home) }
                        FindVideosCard(action: find)
                    }
                    .scrollTargetLayout()
                }
                .scrollTargetBehavior(.viewAligned)
                .scrollIndicators(.hidden)
                .scrollClipDisabled()
            }
        }
    }
}

/// The end of the shelf: something new to watch.
private struct FindVideosCard: View {
    let action: () -> Void
    @Environment(AppModel.self) private var model
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 8) {
                Color(.secondarySystemGroupedBackground)
                    .aspectRatio(16 / 9, contentMode: .fit)
                    .overlay { Image(systemName: "magnifyingglass").font(.title2).foregroundStyle(.tint) }
                    .clipShape(.rect(cornerRadius: 18, style: .continuous))
                Text("Find \(Language.displayName(model.targetLang)) Videos")
                    .font(.subheadline.weight(.semibold))
                    .multilineTextAlignment(.leading)
            }
            .frame(width: RecentCard.width(typeSize), alignment: .leading)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
    }
}

private struct RecentCard: View {
    let video: HomeModel.Recent
    let home: HomeModel
    @Environment(\.openTab) private var openTab
    @Environment(\.dynamicTypeSize) private var typeSize

    static func width(_ size: DynamicTypeSize) -> CGFloat { size.isAccessibilitySize ? 300 : 232 }

    var body: some View {
        Button {
            openTab(.watch)
            home.open(video)
        } label: {
            VStack(alignment: .leading, spacing: 8) {
                VideoThumb(source: video.thumb, badge: video.left, progress: video.progress)
                VStack(alignment: .leading, spacing: 2) {
                    Text(video.title.isEmpty ? video.siteName : video.title)
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                    Text(video.detail)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }
            .frame(width: Self.width(typeSize), alignment: .leading)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(video.spoken))
        .accessibilityAddTraits(.isButton)
        .contextMenu {
            Button(role: .destructive) { withAnimation { home.remove(video) } } label: { Label("Remove from List", systemImage: "minus.circle") }
        }
    }
}

extension HomeModel.Recent {
    /// "YouTube · 84% known"
    var detail: String {
        [siteName, known.map { String(localized: "\($0)% known") }].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
    }

    var spoken: String { [title, detail, left ?? ""].filter { !$0.isEmpty }.joined(separator: ", ") }
}

/// A video's picture with what is left of it and how far it got.
struct VideoThumb: View {
    /// An https address or the data: URL the extension saved.
    let source: String
    var badge: String?
    var progress = 0.0

    var body: some View {
        Color(white: 0.17)
            .aspectRatio(16 / 9, contentMode: .fit)
            .overlay { picture }
            .overlay(alignment: .bottomTrailing) {
                if let badge {
                    Text(badge)
                        .font(.caption2.weight(.semibold))
                        .monospacedDigit()
                        .foregroundStyle(.white)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 3)
                        .background(.black.opacity(0.72), in: .rect(cornerRadius: 5, style: .continuous))
                        .padding(8)
                        .padding(.bottom, progress > 0 ? 3 : 0)
                        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                }
            }
            .overlay(alignment: .bottomLeading) {
                if progress > 0 {
                    GeometryReader { g in
                        Rectangle().fill(.white.opacity(0.35))
                            .overlay(alignment: .leading) { Rectangle().fill(Color.accentColor).frame(width: g.size.width * max(0.02, progress)) }
                    }
                    .frame(height: 4)
                }
            }
            .clipShape(.rect(cornerRadius: 18, style: .continuous))
            .overlay { RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Color.primary.opacity(0.06), lineWidth: 0.5) }
            .accessibilityHidden(true)
    }

    @ViewBuilder private var picture: some View {
        if source.hasPrefix("data:image/") {
            DataImage(source: source)
        } else if let url = URL(string: source), url.scheme == "https" {
            AsyncImage(url: url, transaction: Transaction(animation: .easeOut(duration: 0.2))) { phase in
                if let img = phase.image { img.resizable().scaledToFill() } else { blank }
            }
        } else {
            blank
        }
    }

    private var blank: some View {
        Image(systemName: "play.fill").font(.title2).foregroundStyle(.white.opacity(0.7))
    }
}

/// A data: URL's picture, decoded once and not on every redraw.
private struct DataImage: View {
    let source: String
    @State private var image: UIImage?

    var body: some View {
        ZStack {
            if let image { Image(uiImage: image).resizable().scaledToFill() }
        }
        .task(id: source) {
            // Decoded away from the main thread: a page of thumbnails would stutter the scroll.
            let source = source
            let decoded = await Task.detached(priority: .userInitiated) { () -> UIImage? in
                guard let comma = source.firstIndex(of: ","), let d = Data(base64Encoded: String(source[source.index(after: comma)...])) else { return nil }
                return UIImage(data: d)?.preparingForDisplay()
            }.value
            guard !Task.isCancelled else { return }
            image = decoded
        }
    }
}

/// Every video to go on with.
private struct RecentVideosView: View {
    let home: HomeModel
    @Environment(\.openTab) private var openTab

    var body: some View {
        WideList {
            ForEach(home.recents) { r in
                Button {
                    openTab(.watch)
                    home.open(r)
                } label: {
                    HStack(spacing: 12) {
                        VideoThumb(source: r.thumb, progress: r.progress).frame(width: 120)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(r.title.isEmpty ? r.siteName : r.title).font(.subheadline.weight(.semibold)).lineLimit(3)
                            Text(r.detail).font(.footnote).foregroundStyle(.secondary)
                            if let left = r.left { Text(left).font(.footnote).foregroundStyle(.secondary).monospacedDigit() }
                        }
                        Spacer(minLength: 0)
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text(r.spoken))
                .accessibilityAddTraits(.isButton)
                .swipeActions {
                    Button(role: .destructive) { withAnimation { home.remove(r) } } label: { Label("Remove", systemImage: "minus.circle") }
                }
            }
        }
        .overlay { if home.recents.isEmpty { ContentUnavailableView("No Videos", systemImage: "play.rectangle") } }
        .navigationTitle("Keep Watching")
        .navigationBarTitleDisplayMode(.inline)
    }
}
