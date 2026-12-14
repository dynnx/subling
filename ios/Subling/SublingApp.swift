import AVFoundation
import SwiftUI

@main
struct SublingApp: App {
    @State private var model: AppModel
    @State private var watch: WatchModel
    @State private var router = AppRouter()
    @State private var shorts = ShortsModel()
    @Environment(\.scenePhase) private var scenePhase

    init() {
        // Videos play with sound when the ring/silent switch is on silent, like in a video app.
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        _ = SublingRuntime.shared
        // Before launching ends: a tap on a reminder that starts the app goes to its delegate.
        _ = Reminders.shared
        _model = State(initialValue: AppModel())
        _watch = State(initialValue: WatchModel())
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .environment(watch)
                .environment(router)
                .environment(shorts)
                // A page shared to Subling from another app (ios/Share): play it in Watch.
                .onOpenURL { url in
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
                    Reminders.shared.openCards = { router.show(.cards) }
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
                // The counts change as cards are studied: the reminders follow.
                Task { await Reminders.shared.reschedule(lang: model.targetLang) }
            default: break
            }
        }
    }
}

/// Launch arguments used for screenshots and UI checks: `-demo`, `-tab shorts|watch|words|bookmarks|reader|settings`,
/// `-languages`, `-lang es`, `-open <url>` (debug builds).
enum LaunchOptions {
    static let args = ProcessInfo.processInfo.arguments
    static var demo: Bool { args.contains("-demo") }
    static func value(_ name: String) -> String? {
        guard let i = args.firstIndex(of: name), i + 1 < args.count else { return nil }
        return args[i + 1]
    }
}
