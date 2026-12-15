import AppKit
import WebKit

/// Subling's own pages, run by the same engine as the overlay. Home, Cards, Words, Reader and Settings
/// share one window, with the sidebar (ui/nav.js) to go between them; the quick menu has a small one.
@MainActor
final class PageWindows: NSObject, NSWindowDelegate {
    static let shared = PageWindows()
    private var main: NSWindow?
    private var quick: NSWindow?
    private var watching: [NSKeyValueObservation] = []

    enum Page: String, CaseIterable {
        case home = "home/home.html"
        case cards = "cards/cards.html"
        case words = "library/library.html#words"
        case bookmarks = "library/library.html#bookmarks"
        case history = "library/library.html#history"
        case reader = "reader/reader.html"
        case settings = "options/options.html"
        case sync = "options/options.html#sync"
        case guide = "options/options.html#welcome"
        case quick = "popup/popup.html"
    }

    private static let size = NSSize(width: 1240, height: 820)
    private static let minSize = NSSize(width: 640, height: 480)
    private static let quickSize = NSSize(width: 380, height: 600)
    private static let zoomKey = "pageZoom"

    /// The web page in the main window, while it is open.
    var page: WKWebView? { main?.contentView as? WKWebView }

    func open(_ page: Page) { open(WebScheme.url(page.rawValue)) }

    func open(_ url: URL) {
        if url.path.hasSuffix(Page.quick.rawValue) { return openQuick(url) }
        if let w = main, let wv = page {
            if wv.url != url { wv.load(URLRequest(url: url)) }
            return show(w)
        }
        let wv = SublingRuntime.shared.makePage(url)
        let w = makeWindow(wv, size: Self.size, name: "Subling-main")
        w.contentMinSize = Self.minSize
        // The title bar goes with the page: its sidebar's colour (ui/nav.js), in light and dark, and its name.
        w.titlebarAppearsTransparent = true
        w.tabbingMode = .disallowed
        let zoom = UserDefaults.standard.double(forKey: Self.zoomKey)
        if zoom > 0 { wv.pageZoom = zoom }
        watching = [
            wv.observe(\.title, options: [.initial, .new]) { [weak w] wv, _ in
                MainActor.assumeIsolated { w?.title = Self.windowTitle(wv.title) }
            },
            wv.observe(\.themeColor, options: [.initial, .new]) { [weak w] wv, _ in
                MainActor.assumeIsolated { if let w { Self.dress(w, like: wv.themeColor) } }
            },
        ]
        main = w
        show(w)
    }

    /// Subling's window as it is, on the page it was on; Home if it isn't open.
    func showMain() {
        if let main { show(main) } else { open(.home) }
    }

    private func openQuick(_ url: URL) {
        if let quick { return show(quick) }
        let w = makeWindow(SublingRuntime.shared.makePage(url), size: Self.quickSize, name: "Subling-quick")
        w.title = "Quick Settings"
        quick = w
        show(w)
    }

    private func makeWindow(_ wv: WKWebView, size: NSSize, name: String) -> NSWindow {
        let w = NSWindow(contentRect: NSRect(origin: .zero, size: size), styleMask: [.titled, .closable, .resizable, .miniaturizable], backing: .buffered, defer: false)
        w.contentView = wv
        w.isReleasedWhenClosed = false
        w.delegate = self
        w.center()
        w.setFrameAutosaveName(name)
        return w
    }

    /// “Home · Subling” → “Home”: the app's name is in the menu bar already.
    nonisolated static func windowTitle(_ page: String?) -> String {
        let t = (page ?? "").replacingOccurrences(of: " · Subling", with: "").trimmingCharacters(in: .whitespaces)
        if t == "Subling settings" { return "Settings" }
        return t.isEmpty ? "Subling" : t
    }

    /// The title bar in the sidebar's colour, its text and buttons light on dark pages (Subling's own
    /// light or dark look can differ from the Mac's).
    private static func dress(_ w: NSWindow, like color: NSColor?) {
        guard let c = color?.usingColorSpace(.sRGB), c.alphaComponent > 0.9 else { return }
        w.backgroundColor = c
        let light = 0.299 * c.redComponent + 0.587 * c.greenComponent + 0.114 * c.blueComponent > 0.5
        // Only the title bar: the page keeps following the Mac, or its own setting.
        w.standardWindowButton(.closeButton)?.superview?.appearance = NSAppearance(named: light ? .aqua : .darkAqua)
    }

    // MARK: the View menu

    func zoom(_ step: Double?) {
        guard let page else { return }
        page.pageZoom = step.map { min(2, max(0.7, ((page.pageZoom + $0) * 10).rounded() / 10)) } ?? 1
        UserDefaults.standard.set(Double(page.pageZoom), forKey: Self.zoomKey)
    }

    private func show(_ w: NSWindow) {
        Quiet.end()
        NSApp.activate(ignoringOtherApps: true)
        if w.isMiniaturized { w.deminiaturize(nil) }
        w.makeKeyAndOrderFront(nil)
    }

    func windowWillClose(_ notification: Notification) {
        guard let w = notification.object as? NSWindow else { return }
        if w === main {
            watching = []
            main = nil
        } else if w === quick {
            quick = nil
        }
    }
}
