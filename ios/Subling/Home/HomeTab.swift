import SwiftUI

/// The first tab: today's goal and cards, the videos to go on with, the words to learn next, and
/// how it is going after that. Sections with nothing in them stay away; before anything has
/// happened, Home says how to begin instead.
struct HomeTab: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase
    @State private var home = HomeModel()
    @State private var path: [HomePage] = []
    @State private var showLanguages = false
    @State private var showLevel = false
    @State private var studying: StudyWord?

    private var lang: String { model.targetLang }
    /// No words in this language and nothing done at all.
    private var firstRun: Bool { home.untouched && model.words(in: lang).isEmpty }

    var body: some View {
        NavigationStack(path: $path) {
            WideList {
                switch home.phase {
                case .failed(let message): HomeProblem(message: message, retry: home.retry)
                case .loading: TodaySection(home: home, open: { path.append(.activity) }).redacted(reason: .placeholder).disabled(true)
                case .ready:
                    if firstRun {
                        WelcomeSections(changeLanguage: { showLanguages = true }, pickLevel: { showLevel = true })
                    } else {
                        TodaySection(home: home, open: { path.append(.activity) })
                        ContinueSection(home: home, showAll: { path.append(.recents) })
                        LearnNextSection(home: home, showAll: { path.append(.learnNext) }, study: { studying = $0 })
                        ProgressSections(home: home, pickLevel: { showLevel = true }, showActivity: { path.append(.activity) })
                    }
                }
            }
            .navigationTitle("Home")
            .refreshable {
                if model.connected { await model.sync() }
                await home.load()
            }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    LanguageButton(code: lang) { showLanguages = true }
                }
            }
            .navigationDestination(for: HomePage.self) { page in
                switch page {
                case .activity: ActivityView(home: home)
                case .recents: RecentVideosView(home: home)
                case .learnNext: LearnNextView()
                }
            }
        }
        .task(id: lang) { home.start(model) }
        .onChange(of: scenePhase) { _, phase in if phase == .active { home.start(model) } }
        .sheet(isPresented: $showLanguages) { LanguagePickerSheet() }
        .sheet(isPresented: $showLevel) { WordLevelSheet(lang: lang) }
        .sheet(item: $studying) { StudySheet(title: $0.word, params: [("w", $0.word), ("l", $0.lang)]) }
    }
}

enum HomePage: Hashable { case activity, recents, learnNext }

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
            Label("Home Didn’t Load", systemImage: "exclamationmark.triangle")
        } description: {
            Text(message)
        } actions: {
            Button("Try Again", action: retry).buttonStyle(.borderedProminent)
        }
        .listRowBackground(Color.clear)
    }
}

// MARK: - before anything has happened

/// The first run: what Subling does, where to start, and the three things worth setting.
private struct WelcomeSections: View {
    let changeLanguage: () -> Void
    let pickLevel: () -> Void
    @Environment(AppModel.self) private var model
    @Environment(\.openTab) private var openTab

    var body: some View {
        let name = Language.displayName(model.targetLang)
        Section {
            VStack(alignment: .leading, spacing: 14) {
                FlagView(code: model.targetLang, size: 56)
                VStack(alignment: .leading, spacing: 6) {
                    Text("Learn \(name) from videos")
                        .font(.title2.weight(.bold))
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    Text("Tap a word in the subtitles to see what it means. The words you save and the videos you watch show up here.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Button { openTab(.shorts) } label: {
                    // (Not a Label: a list tints its icon, blue on blue here.)
                    HStack { Image(systemName: "play.fill"); Text("Watch Shorts") }.frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .accessibilityIdentifier("home.start")
                Button {
                    if let url = HomeModel.findVideos(in: model.targetLang) { SublingRuntime.shared.openInWatch?(url) }
                } label: {
                    HStack { Image(systemName: "magnifyingglass"); Text("Find \(name) Videos") }.frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
            }
            .controlSize(.large)
            .padding(.vertical, 8)
        }
        Section {
            SettingRow(title: "I'm learning", value: name) {
                Image(systemName: "character.bubble").foregroundStyle(.tint)
            } action: { changeLanguage() }
            SettingRow(title: "Your Level", value: WordLevelSheet.name(model.knownLevel(model.targetLang))) {
                Image(systemName: "chart.bar.fill").foregroundStyle(.tint)
            } action: { pickLevel() }
            GoalPicker()
        } header: {
            SectionTitle(title: "Set Up")
        } footer: {
            Text("Know some \(name) already? Pick your level, and its most common words count as known.")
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

/// The goal ring with the last seven days, and the cards to review.
private struct TodaySection: View {
    let home: HomeModel
    let open: () -> Void

    var body: some View {
        Section {
            Button(action: open) {
                VStack(spacing: 18) {
                    TodayGoal(seconds: home.today.watch, active: home.today.active, streak: home.streak)
                    WeekStrip(days: home.days)
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .padding(.vertical, 8)
            .fullSeparator()
            .accessibilityHint(Text("Shows your activity"))
            .accessibilityIdentifier("home.today")
            CardsRow(cards: home.cards)
        }
    }
}

private struct TodayGoal: View {
    let seconds: Double
    /// Something counted today already (a lookup, a review), so the streak is safe.
    let active: Bool
    let streak: Int
    @Environment(AppModel.self) private var model
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .title3) private var ring: CGFloat = 68

    var body: some View {
        let minutes = Int(seconds / 60)
        let goal = model.goalMinutes
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
            : AnyLayout(HStackLayout(spacing: 16))
        layout {
            GoalRing(progress: goal > 0 ? seconds / Double(goal * 60) : 0, width: 8) {
                Text(minutes, format: .number)
                    .font(.title2.weight(.bold))
                    .monospacedDigit()
                    .minimumScaleFactor(0.5)
                    .contentTransition(.numericText())
            }
            .frame(width: min(ring, 110), height: min(ring, 110))
            VStack(alignment: .leading, spacing: 3) {
                Text(headline(minutes, goal))
                    .font(.headline)
                Text(detail(minutes, goal))
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            if streak > 0 {
                HStack(spacing: 4) {
                    Image(systemName: "flame.fill").foregroundStyle(.orange)
                    Text(streak, format: .number).monospacedDigit()
                }
                .font(.headline)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text("\(streak) day streak"))
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func headline(_ minutes: Int, _ goal: Int) -> String {
        if goal == 0 { return String(localized: "\(minutes) minutes today") }
        return minutes >= goal ? String(localized: "Goal reached") : String(localized: "\(minutes) of \(goal) minutes")
    }

    private func detail(_ minutes: Int, _ goal: Int) -> String {
        if goal == 0 { return String(localized: "No daily goal set") }
        if minutes >= goal { return String(localized: "\(minutes) minutes watched today") }
        if minutes == 0 && !active { return streak > 0 ? String(localized: "Watch today to keep your streak") : String(localized: "Watch a video to start the day") }
        return String(localized: "\(goal - minutes) more to reach today’s goal")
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

/// The last seven days: a ring for each day's minutes, filled in when the goal was reached.
private struct WeekStrip: View {
    let days: [String: HomeModel.Counts]
    @Environment(AppModel.self) private var model

    var body: some View {
        HStack(spacing: 0) {
            ForEach(Day.last(7), id: \.self) { date in
                let counts = days[Day.key(date)] ?? HomeModel.Counts()
                let today = Calendar.current.isDateInToday(date)
                VStack(spacing: 6) {
                    Text(date, format: .dateTime.weekday(.narrow))
                        .font(.caption.weight(today ? .bold : .medium))
                        .foregroundStyle(today ? .primary : .secondary)
                    DayMark(counts: counts, goal: model.goalMinutes)
                        .frame(width: 26, height: 26)
                }
                .frame(maxWidth: .infinity)
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Active on \(Day.last(7).filter { days[Day.key($0)]?.active == true }.count) of the last 7 days"))
    }
}

private struct DayMark: View {
    let counts: HomeModel.Counts
    let goal: Int

    var body: some View {
        // Without a goal, any activity fills the day.
        let done = goal > 0 ? counts.watch >= Double(goal * 60) : counts.active
        if done {
            Circle().fill(WordStatus.known.color)
                .overlay { Image(systemName: "checkmark").font(.system(size: 11, weight: .bold)).foregroundStyle(.white) }
        } else {
            // A day with lookups or cards but few minutes still shows that something happened.
            let share = goal > 0 ? counts.watch / Double(goal * 60) : 0
            GoalRing(progress: counts.active ? max(0.08, share) : 0, width: 4) { EmptyView() }
                .saturation(counts.active ? 1 : 0)
        }
    }
}

/// How many cards wait, with the way into studying them.
private struct CardsRow: View {
    let cards: HomeModel.Cards
    @Environment(AppRouter.self) private var router
    @Environment(\.openTab) private var openTab
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        if cards.due > 0 {
            let layout = typeSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
                : AnyLayout(HStackLayout(spacing: 12))
            layout {
                VStack(alignment: .leading, spacing: 2) {
                    Text("^[\(cards.due) card](inflect: true) to review").font(.headline)
                    Text(parts).font(.subheadline).foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)
                Button("Study") { router.study() }
                    .buttonStyle(.borderedProminent)
                    .buttonBorderShape(.capsule)
                    .fontWeight(.semibold)
                    .accessibilityIdentifier("home.study")
            }
            .padding(.vertical, 6)
        } else {
            // Nothing due: the quickest way to some minutes.
            let layout = typeSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
                : AnyLayout(HStackLayout(spacing: 12))
            layout {
                VStack(alignment: .leading, spacing: 2) {
                    Text(cards.total > 0 ? "No cards to review" : "Short videos").font(.headline)
                    Text(nothingDue).font(.subheadline).foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)
                Button("Watch Shorts") { openTab(.shorts) }
                    .buttonStyle(.borderedProminent)
                    .buttonBorderShape(.capsule)
                    .fontWeight(.semibold)
                    .accessibilityIdentifier("home.shorts")
            }
            .padding(.vertical, 6)
        }
    }

    private var parts: String {
        [(cards.fresh, String(localized: "\(cards.fresh) new")), (cards.learning, String(localized: "\(cards.learning) learning")), (cards.review, String(localized: "\(cards.review) review"))]
            .filter { $0.0 > 0 }.map(\.1).joined(separator: " · ")
    }

    private var nothingDue: String {
        guard cards.total > 0 else { return String(localized: "With subtitles you can tap") }
        guard let next = cards.nextDue, next > .now else { return String(localized: "All done for now") }
        return String(localized: "Next one \(next.formatted(.relative(presentation: .named)))")
    }
}

// MARK: - continue watching

private struct ContinueSection: View {
    let home: HomeModel
    let showAll: () -> Void
    @Environment(AppModel.self) private var model

    private func find() {
        if let url = HomeModel.findVideos(in: model.targetLang) { SublingRuntime.shared.openInWatch?(url) }
    }

    var body: some View {
        if home.recents.isEmpty {
            Section {
                Button(action: find) {
                    Label("Find \(Language.displayName(model.targetLang)) Videos", systemImage: "magnifyingglass")
                }
            } footer: {
                Text("Videos you look up words in show here, ready to go on from where you stopped.")
            }
        } else {
            // In the header: a row would clip the shelf to the rounded card it doesn't have.
            Section {
            } header: {
                VStack(alignment: .leading, spacing: 12) {
                    SectionTitle(title: "Continue Watching", action: home.recents.count > 3 ? showAll : nil)
                    ScrollView(.horizontal) {
                        HStack(alignment: .top, spacing: 14) {
                            ForEach(home.recents.prefix(8)) { r in
                                RecentCard(video: r, home: home)
                            }
                            FindVideosCard(action: find)
                        }
                        .scrollTargetLayout()
                    }
                    .scrollTargetBehavior(.viewAligned)
                    .scrollIndicators(.hidden)
                    .scrollClipDisabled()
                }
                .foregroundStyle(Color.primary)
                .textCase(nil)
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
                    .clipShape(.rect(cornerRadius: 12, style: .continuous))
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
            .clipShape(.rect(cornerRadius: 12, style: .continuous))
            .overlay { RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Color.primary.opacity(0.06), lineWidth: 0.5) }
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
            guard let comma = source.firstIndex(of: ","), let d = Data(base64Encoded: String(source[source.index(after: comma)...])) else { return }
            image = UIImage(data: d)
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
        .navigationTitle("Continue Watching")
        .navigationBarTitleDisplayMode(.inline)
    }
}

// MARK: - words to learn next

private struct LearnNextSection: View {
    let home: HomeModel
    let showAll: () -> Void
    let study: (StudyWord) -> Void
    @Environment(AppModel.self) private var model
    @Environment(AppRouter.self) private var router

    var body: some View {
        let lang = model.targetLang
        let next = model.learnNext(in: lang)
        let pool = PracticeSet.recent(home.lookups, model: model)
        if !next.isEmpty || !pool.items.isEmpty {
            Section {
                ForEach(next.prefix(4)) { w in LearnNextRow(word: w, lang: lang, study: study) }
                if !pool.items.isEmpty {
                    Button { router.practice = pool } label: {
                        Label("Practise Recent Words", systemImage: "brain.head.profile")
                    }
                    .accessibilityIdentifier("home.practice")
                }
            } header: {
                SectionTitle(title: next.isEmpty ? "Practice" : "To Learn Next", action: next.count > 4 ? showAll : nil)
            } footer: {
                if !next.isEmpty { Text("Words you often meet in your videos and don’t know yet.") }
            }
        }
    }
}
