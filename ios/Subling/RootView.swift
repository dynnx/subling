import SwiftUI
import WebKit

enum AppTab: String, Hashable {
    case home, shorts, watch, library
    /// Opens as a sheet (the gear on Home).
    case settings
    /// Screens inside Library (launch arguments, debug commands, the extension's pages ask for them).
    case words, bookmarks, cards
    /// Studying the cards that are due, or new words, over everything.
    case study, newWords

    /// subling://today, subling://review… (the widget, Shortcuts).
    static func fromLink(_ host: String?) -> AppTab? {
        switch host?.lowercased() {
        case "today", "home": .home
        case "review", "study": .study
        case "newwords", "learn": .newWords
        case "shorts": .shorts
        case "words": .words
        default: nil
        }
    }
}

/// A YouTube moment the Cards page asked to play (see ClipSheet).
struct ClipRequest: Identifiable {
    let videoId: String
    let start: Int
    let end: Int
    let title: String
    var id: String { "\(videoId)@\(start)" }
}

/// Which tab is open, and the extension pages the engine asks to show (tabs.create).
@MainActor
@Observable
final class AppRouter {
    /// The app's router, for Shortcuts and Siri (AppIntents), which run outside the views.
    private(set) static weak var current: AppRouter?

    var tab: AppTab = .home
    /// The screen Library should open (it takes it and sets this back to nil).
    var libraryPage: LibraryPage?
    var showSettings = false
    var page: PageLink?
    var clip: ClipRequest?
    /// Studying, over the tabs.
    var study: StudyKind?
    /// The Cards page is reading the cards out loud: its own bar takes the tab bar's place.
    var cardsListening = false

    init() {
        show(LaunchOptions.value("-tab").flatMap(AppTab.init(rawValue:)) ?? .home)
        Self.current = self
    }

    /// Open a tab, or one of the screens inside Library.
    func show(_ t: AppTab) {
        // Settings is a sheet over the tabs: a shared link or a tapped reminder isn't left behind it.
        showSettings = false
        switch t {
        case .words: tab = .library
        case .bookmarks: open(.lines)
        case .cards: open(.cards)
        case .settings: showSettings = true
        case .study: study = .review
        case .newWords: study = .newWords
        default: tab = t
        }
    }

    private func open(_ page: LibraryPage) {
        libraryPage = page
        tab = .library
    }

    /// A page of the extension's own that Watch asks for ("All settings", "Open Subling", a recap's
    /// Practise). What the app has as a screen of its own opens there, the rest (the Reader) in a sheet.
    func open(page url: URL) {
        showSettings = false
        page = nil
        let part = url.fragment() ?? ""
        switch url.path.split(separator: "/").first.map(String.init) ?? "" {
        case "options": show(.settings)
        case "home":
            show(.home)
            // A video's recap: its words, on the same screen as every day's new words.
            if part == "practice", let recap = RecapWords.fromVideo(.shared) { study = .recap(recap) }
        case "cards" where part.isEmpty: show(.cards)
        case "library":
            if part.hasPrefix("history") { open(.lookups) } else { show(part.hasPrefix("bookmarks") ? .bookmarks : .words) }
        default: page = PageLink(url: url)
        }
    }

    struct PageLink: Identifiable {
        let url: URL
        var id: String { url.absoluteString }
    }

    func wire(watch: WatchModel) {
        let runtime = SublingRuntime.shared
        runtime.openInWatch = { [weak self, weak watch] url in
            self?.page = nil
            self?.showSettings = false
            self?.tab = .watch
            watch?.open(url)
        }
        runtime.openPage = { [weak self] url in self?.open(page: url) }
        runtime.fullscreenRequest = { [weak self] on in
            guard on else { return }
            self?.tab = .watch
            UIApplication.shared.rotate(to: .landscapeRight)
        }
        runtime.pageEvent = { [weak self] name, data in
            guard let self else { return }
            switch name {
            case "tab":
                if let t = (data["tab"] as? String).flatMap(AppTab.init(rawValue:)) { self.show(t) }
            case "study":
                // The Cards page reads the cards out loud with a bar of its own at the bottom.
                self.cardsListening = (data["on"] as? Bool) ?? ((data["on"] as? NSNumber)?.boolValue ?? false)
            case "clip":
                guard let id = data["videoId"] as? String, id.range(of: #"^[A-Za-z0-9_-]{6,20}$"#, options: .regularExpression) != nil else { return }
                let start = max(0, (data["start"] as? NSNumber)?.intValue ?? 0)
                let end = max(start + 1, (data["end"] as? NSNumber)?.intValue ?? start + 7)
                self.clip = ClipRequest(videoId: id, start: start, end: end, title: data["title"] as? String ?? "")
            default: break
            }
        }
    }
}

struct RootView: View {
    @Environment(AppRouter.self) private var router
    @Environment(AppModel.self) private var model
    @Environment(HomeModel.self) private var home
    @Environment(ShortsModel.self) private var shorts
    @Environment(WatchModel.self) private var watch
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        @Bindable var router = router
        @Bindable var model = model
        TabView(selection: $router.tab) {
            HomeTab()
                .tabItem { Label("Today", systemImage: "house") }
                .badge(home.stepsLeft(model))
                .tag(AppTab.home)
            ShortsTab()
                .tabItem { Label("Shorts", systemImage: "play.square.stack") }
                .tag(AppTab.shorts)
            WatchTab()
                .tabItem { Label("Watch", systemImage: "play.rectangle") }
                .tag(AppTab.watch)
            LibraryTab()
                .tabItem { Label("Words", systemImage: "character.book.closed") }
                .tag(AppTab.library)
        }
        .background { EngineHost().frame(width: 2, height: 2).allowsHitTesting(false).accessibilityHidden(true) }
        .sheet(isPresented: $router.showSettings) { SettingsTab() }
        .sheet(item: $router.page) { link in ExtensionPageSheet(url: link.url) }
        .sheet(item: $router.clip) { clip in ClipSheet(clip: clip) }
        .fullScreenCover(item: $router.study) { StudyScreen(kind: $0) }
        .fullScreenCover(isPresented: $model.needsFirstRun) { FirstRunView() }
        // Nothing plays under Study (it also opens from a reminder or Siri over a video).
        .onChange(of: router.study) { old, new in
            if new != nil {
                shorts.pauseForSheet()
                watch.pauseMedia()
            } else if old != nil, router.tab == .shorts {
                shorts.appear(model)
            }
        }
        // Today's steps, its badge and the widget follow the language and the day.
        .task(id: model.targetLang) { home.start(model) }
        .onChange(of: scenePhase) { _, phase in if phase == .active { home.start(model) } }
        .onChange(of: home.lights(model)) { _, _ in HouseWidget.update(model: model, home: home) }
        .onChange(of: home.streak) { _, _ in HouseWidget.update(model: model, home: home) }
        .environment(\.openTab, OpenTabAction { router.show($0) })
        .fontDesign(.rounded)
        // Appearance in Settings: the extension's own pages (Cards) follow the same choice.
        .modifier(AppAppearance(theme: model.string("theme", default: "auto")))
    }
}

/// Keeps the engine's web view in the window (a web view outside any window may be paused).
private struct EngineHost: UIViewRepresentable {
    func makeUIView(context: Context) -> UIView {
        let box = UIView(frame: CGRect(x: 0, y: 0, width: 2, height: 2))
        box.alpha = 0.011
        box.isUserInteractionEnabled = false
        if let engine = SublingRuntime.shared.engine {
            engine.removeFromSuperview()
            engine.frame = box.bounds
            box.addSubview(engine)
        }
        return box
    }

    func updateUIView(_ uiView: UIView, context: Context) {}
}

struct OpenTabAction {
    var action: (AppTab) -> Void = { _ in }
    func callAsFunction(_ tab: AppTab) { action(tab) }
}

private struct OpenTabKey: EnvironmentKey {
    static let defaultValue = OpenTabAction()
}

extension EnvironmentValues {
    var openTab: OpenTabAction {
        get { self[OpenTabKey.self] }
        set { self[OpenTabKey.self] = newValue }
    }
}

/// The gear in Home's title bar.
struct SettingsButton: View {
    @Environment(AppRouter.self) private var router

    var body: some View {
        Button { router.show(.settings) } label: { Label("Settings", systemImage: "gearshape") }
            .accessibilityIdentifier("settings.open")
    }
}

/// Set on the window, so sheets that are already open change with it (preferredColorScheme leaves
/// them as they were when going back to Automatic).
private struct AppAppearance: ViewModifier {
    let theme: String
    @Environment(\.scenePhase) private var phase

    func body(content: Content) -> some View {
        content
            .onChange(of: theme, initial: true) { apply() }
            .onChange(of: phase) { apply() }
    }

    private func apply() {
        let style: UIUserInterfaceStyle = switch theme {
        case "light": .light
        case "dark": .dark
        default: .unspecified
        }
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            for w in scene.windows where w.overrideUserInterfaceStyle != style { w.overrideUserInterfaceStyle = style }
        }
    }
}
