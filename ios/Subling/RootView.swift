import SwiftUI

enum AppTab: String, Hashable {
    case words, bookmarks, sync, setup, about
}

struct RootView: View {
    @State private var tab: AppTab = LaunchOptions.value("-tab").flatMap(AppTab.init(rawValue:)) ?? .words

    var body: some View {
        TabView(selection: $tab) {
            WordsTab()
                .tabItem { Label("Words", systemImage: "character.book.closed") }
                .tag(AppTab.words)
            BookmarksTab()
                .tabItem { Label("Bookmarks", systemImage: "bookmark") }
                .tag(AppTab.bookmarks)
            SyncTab()
                .tabItem { Label("Sync", systemImage: "arrow.triangle.2.circlepath") }
                .tag(AppTab.sync)
            SetupTab()
                .tabItem { Label("Setup", systemImage: "safari") }
                .tag(AppTab.setup)
            AboutTab()
                .tabItem { Label("About", systemImage: "info.circle") }
                .tag(AppTab.about)
        }
        .environment(\.openTab, OpenTabAction { tab = $0 })
    }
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
