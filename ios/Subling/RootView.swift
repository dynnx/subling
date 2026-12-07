import SwiftUI
import WebKit

enum AppTab: String, Hashable {
    case watch, words, bookmarks, reader, settings
}

/// Which tab is open, and the extension pages the engine asks to show (tabs.create).
@MainActor
@Observable
final class AppRouter {
    var tab: AppTab = LaunchOptions.value("-tab").flatMap(AppTab.init(rawValue:)) ?? .watch
    var page: PageLink?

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
    }
}

struct RootView: View {
    @Environment(AppRouter.self) private var router

    var body: some View {
        @Bindable var router = router
        TabView(selection: $router.tab) {
            WatchTab()
                .tabItem { Label("Watch", systemImage: "play.rectangle") }
                .tag(AppTab.watch)
            WordsTab()
                .tabItem { Label("Words", systemImage: "character.book.closed") }
                .tag(AppTab.words)
            BookmarksTab()
                .tabItem { Label("Bookmarks", systemImage: "bookmark") }
                .tag(AppTab.bookmarks)
            ReaderTab()
                .tabItem { Label("Reader", systemImage: "doc.text") }
                .tag(AppTab.reader)
            SettingsTab()
                .tabItem { Label("Settings", systemImage: "gearshape") }
                .tag(AppTab.settings)
        }
        .background { EngineHost().frame(width: 2, height: 2).allowsHitTesting(false).accessibilityHidden(true) }
        .sheet(item: $router.page) { link in ExtensionPageSheet(url: link.url) }
        .environment(\.openTab, OpenTabAction { router.tab = $0 })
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
