import SwiftUI

@main
struct SublingApp: App {
    @State private var model = AppModel()
    @Environment(\.scenePhase) private var scenePhase

    init() {
        #if DEBUG
        // UI checks only: store a token without asking GitHub (`-seedToken <token>`).
        if let t = LaunchOptions.value("-seedToken") { SharedConfig.setToken(t) }
        #endif
        if LaunchOptions.demo { _model = State(initialValue: { let m = AppModel(); m.loadDemo(); return m }()) }
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
        }
        .onChange(of: scenePhase) { _, phase in
            // Pull what the browsers changed whenever the app comes to the front.
            if phase == .active, !LaunchOptions.demo { model.scheduleSync(after: 0.3) }
        }
    }
}

/// Launch arguments used for screenshots and UI checks: `-demo`, `-tab words|bookmarks|sync|setup|about`, `-languages`, `-lang es`
/// (and `-seedToken` in debug builds).
enum LaunchOptions {
    static let args = ProcessInfo.processInfo.arguments
    static var demo: Bool { args.contains("-demo") }
    static func value(_ name: String) -> String? {
        guard let i = args.firstIndex(of: name), i + 1 < args.count else { return nil }
        return args[i + 1]
    }
}
