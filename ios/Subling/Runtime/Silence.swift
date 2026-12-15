import WebKit
#if targetEnvironment(simulator)
import ObjectiveC
#endif

/// The simulator plays through the Mac's speakers. The app is silent there unless it was started
/// with `-sound`; pages don't notice (their videos still read as not muted).
enum Silence {
    #if targetEnvironment(simulator)
    static let on = !ProcessInfo.processInfo.arguments.contains("-sound")
    #else
    static let on = false
    #endif
}

extension WKWebView {
    func silenceInSimulator() {
        #if targetEnvironment(simulator)
        let sel = NSSelectorFromString("_setPageMuted:")
        guard Silence.on, responds(to: sel), let m = class_getInstanceMethod(WKWebView.self, sel) else { return }
        typealias Mute = @convention(c) (AnyObject, Selector, UInt) -> Void
        unsafeBitCast(method_getImplementation(m), to: Mute.self)(self, sel, 1)
        #endif
    }
}
