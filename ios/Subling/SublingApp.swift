import AVFoundation
import SwiftUI

@main
struct SublingApp: App {
    @State private var model: AppModel
    @State private var watch: WatchModel
    @State private var router = AppRouter()
    @State private var shorts = ShortsModel()
    @State private var home = HomeModel()
    @Environment(\.scenePhase) private var scenePhase

    init() {
        // Videos play with sound when the ring/silent switch is on silent, like in a video app.
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        Self.roundTitles()
        _ = SublingRuntime.shared
        // Before launching ends: a tap on a reminder that starts the app goes to its delegate.
        _ = Reminders.shared
        _model = State(initialValue: AppModel())
        _watch = State(initialValue: WatchModel())
    }

    /// The navigation bar's titles in the same rounded letters as the rest (RootView's fontDesign).
    private static func roundTitles() {
        func font(_ style: UIFont.TextStyle, _ weight: UIFont.Weight) -> UIFont {
            let size = UIFont.preferredFont(forTextStyle: style).pointSize
            let f = UIFont.systemFont(ofSize: size, weight: weight)
            return f.fontDescriptor.withDesign(.rounded).map { UIFont(descriptor: $0, size: size) } ?? f
        }
        UINavigationBar.appearance().largeTitleTextAttributes = [.font: font(.largeTitle, .bold)]
        UINavigationBar.appearance().titleTextAttributes = [.font: font(.headline, .semibold)]
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .environment(watch)
                .environment(router)
                .environment(shorts)
                .environment(home)
                // A page shared to Subling from another app (ios/Share): play it in Watch. The widget
                // opens subling://today.
                .onOpenURL { url in
                    if url.scheme?.lowercased() == "subling", let t = AppTab.fromLink(url.host()) {
                        router.show(t)
                        return
                    }
                    guard let page = SharedPage.target(url) else { return }
                    router.wire(watch: watch)
                    router.page = nil
                    // A shared Short plays in the feed.
                    if let id = ShortsModel.shortID(page) {
                        shorts.open(ShortsModel.Clip(id: id))
                        router.show(.shorts)
                        return
                    }
                    router.show(.watch)
                    watch.open(page)
                }
                .onAppear {
                    router.wire(watch: watch)
                    Reminders.shared.open = { router.show($0) }
                    Reminders.shared.wordsDoneToday = { model.newWordsToday(in: model.targetLang) >= DayPlan.wordsADay }
                    #if DEBUG
                    DebugHooks.start(watch: watch, router: router, shorts: shorts)
                    #endif
                }
                // The reminders name the language and count its cards; a new time zone or day moves them.
                .onChange(of: model.targetLang) { _, lang in
                    Task { await Reminders.shared.reschedule(lang: lang) }
                }
                .onReceive(NotificationCenter.default.publisher(for: UIApplication.significantTimeChangeNotification)) { _ in
                    Task { await Reminders.shared.reschedule(lang: model.targetLang) }
                }
        }
        .onChange(of: scenePhase) { _, phase in
            switch phase {
            case .active:
                model.syncIfStale()
                Task { await Reminders.shared.reschedule(lang: model.targetLang) }
            case .background:
                SublingRuntime.shared.store.save()
                HouseWidget.update(model: model, home: home)
                // The counts change as cards are studied: the reminders follow.
                Task { await Reminders.shared.reschedule(lang: model.targetLang) }
            default: break
            }
        }
    }
}

/// Launch arguments used for screenshots and UI checks: `-demo`, `-tab shorts|watch|words|bookmarks|cards|study|newWords|settings`,
/// `-languages`, `-lang es`, `-open <url>` (debug builds).
enum LaunchOptions {
    static let args = ProcessInfo.processInfo.arguments
    static var demo: Bool { args.contains("-demo") }
    static func value(_ name: String) -> String? {
        guard let i = args.firstIndex(of: name), i + 1 < args.count else { return nil }
        return args[i + 1]
    }
}
