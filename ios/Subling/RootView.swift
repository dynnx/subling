import SwiftUI
import WebKit

enum AppTab: String, Hashable {
    case home, shorts, watch, cards, library
    /// Opens as a sheet (the gear in Library): an iPhone's tab bar has room for five.
    case settings
    /// Older names (launch arguments, debug commands): the two halves of Library.
    case words, bookmarks
}

enum LibrarySection: String, Hashable, CaseIterable {
    case words, bookmarks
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
    var tab: AppTab = .home
    var librarySection: LibrarySection = .words
    var showSettings = false
    var page: PageLink?
    var clip: ClipRequest?
    /// The Cards page is in a study session: the tab bar steps aside.
    var studying = false
    /// Goes up each time Home's Study is tapped: the Cards page starts studying.
    private(set) var studyRequests = 0
    /// Words to go through on Home (from its own button, or a video's recap).
    var practice: PracticeSet?
    /// Library shows the looked-up words on top of Words.
    var showLookups = false

    init() {
        show(LaunchOptions.value("-tab").flatMap(AppTab.init(rawValue:)) ?? .home)
    }

    /// Open a tab; Words and Bookmarks open that half of Library.
    func show(_ t: AppTab) {
        // Settings is a sheet over the tabs: a shared link or a tapped reminder isn't left behind it.
        showSettings = false
        switch t {
        case .words: librarySection = .words; tab = .library
        case .bookmarks: librarySection = .bookmarks; tab = .library
        case .settings: showSettings = true
        default: tab = t
        }
    }

    func study() {
        studyRequests += 1
        tab = .cards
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
            if part == "practice" { practice = PracticeSet.fromVideo(.shared) }
        case "cards" where part.isEmpty: show(.cards)
        case "library":
            show(part.hasPrefix("bookmarks") ? .bookmarks : .words)
            showLookups = part.hasPrefix("history")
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
            case "study":
                self.studying = data["on"] as? Bool ?? false
            case "tab":
                if let t = (data["tab"] as? String).flatMap(AppTab.init(rawValue:)) { self.show(t) }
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

    var body: some View {
        @Bindable var router = router
        TabView(selection: $router.tab) {
            HomeTab()
                .tabItem { Label("Home", systemImage: "house") }
                .tag(AppTab.home)
            ShortsTab()
                .tabItem { Label("Shorts", systemImage: "play.square.stack") }
                .tag(AppTab.shorts)
            WatchTab()
                .tabItem { Label("Watch", systemImage: "play.rectangle") }
                .tag(AppTab.watch)
            CardsTab()
                .tabItem { Label("Cards", systemImage: "rectangle.on.rectangle.angled") }
                .badge(model.cardsDue)
                .tag(AppTab.cards)
            LibraryTab()
                .tabItem { Label("Library", systemImage: "books.vertical") }
                .tag(AppTab.library)
        }
        .background { EngineHost().frame(width: 2, height: 2).allowsHitTesting(false).accessibilityHidden(true) }
        .sheet(isPresented: $router.showSettings) { SettingsTab() }
        .sheet(item: $router.page) { link in ExtensionPageSheet(url: link.url) }
        .sheet(item: $router.practice) { PracticeSheet(set: $0) }
        .sheet(item: $router.clip) { clip in ClipSheet(clip: clip) }
        .environment(\.openTab, OpenTabAction { router.show($0) })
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

/// The gear in Library's title bar.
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
