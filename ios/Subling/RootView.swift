import SwiftUI
import WebKit

enum AppTab: String, Hashable {
    case home, watch, cards, library, settings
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
    var page: PageLink?
    var clip: ClipRequest?
    /// The Cards page is in a study session: the tab bar steps aside.
    var studying = false

    init() {
        show(LaunchOptions.value("-tab").flatMap(AppTab.init(rawValue:)) ?? .home)
    }

    /// Open a tab; Words and Bookmarks open that half of Library.
    func show(_ t: AppTab) {
        switch t {
        case .words: librarySection = .words; tab = .library
        case .bookmarks: librarySection = .bookmarks; tab = .library
        default: tab = t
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
            self?.tab = .watch
            watch?.open(url)
        }
        runtime.openPage = { [weak self] url in self?.page = PageLink(url: url) }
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
            SettingsTab()
                .tabItem { Label("Settings", systemImage: "gearshape") }
                .tag(AppTab.settings)
        }
        .background { EngineHost().frame(width: 2, height: 2).allowsHitTesting(false).accessibilityHidden(true) }
        .sheet(item: $router.page) { link in ExtensionPageSheet(url: link.url) }
        .sheet(item: $router.clip) { clip in ClipSheet(clip: clip) }
        .environment(\.openTab, OpenTabAction { router.show($0) })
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
