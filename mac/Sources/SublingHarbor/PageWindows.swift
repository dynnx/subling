import AppKit
import WebKit

/// Subling's own pages (Home, Cards, Words, Settings, the quick menu) in ordinary windows, one per
/// page, run by the same engine as the overlay.
@MainActor
final class PageWindows: NSObject, NSWindowDelegate {
    static let shared = PageWindows()
    private var windows: [String: NSWindow] = [:]

    enum Page: String, CaseIterable {
        case home = "home/home.html"
        case cards = "cards/cards.html"
        case words = "library/library.html"
        case settings = "options/options.html"
        case quick = "popup/popup.html"
        case reader = "reader/reader.html"

        var title: String {
            switch self {
            case .home: "Subling"
            case .cards: "Subling — Cards"
            case .words: "Subling — Words"
            case .settings: "Subling — Settings"
            case .quick: "Subling"
            case .reader: "Subling — Reader"
            }
        }

        var size: NSSize {
            switch self {
            case .quick: NSSize(width: 380, height: 600)
            case .settings: NSSize(width: 860, height: 760)
            default: NSSize(width: 1080, height: 780)
            }
        }
    }

    func open(_ page: Page) {
        open(WebScheme.url(page.rawValue), title: page.title, size: page.size)
    }

    func open(_ url: URL, title: String? = nil, size: NSSize? = nil) {
        let key = url.path
        let page = Page.allCases.first { url.path.hasSuffix($0.rawValue) }
        if let w = windows[key] {
            if let wv = w.contentView as? WKWebView, wv.url != url { wv.load(URLRequest(url: url)) }
            show(w)
            return
        }
        let wv = SublingRuntime.shared.makePage(url)
        let s = size ?? page?.size ?? NSSize(width: 1000, height: 760)
        let w = NSWindow(contentRect: NSRect(origin: .zero, size: s), styleMask: [.titled, .closable, .resizable, .miniaturizable], backing: .buffered, defer: false)
        w.title = title ?? page?.title ?? "Subling"
        w.contentView = wv
        w.isReleasedWhenClosed = false
        w.delegate = self
        w.center()
        w.setFrameAutosaveName("Subling-" + (page?.rawValue ?? key))
        windows[key] = w
        show(w)
    }

    private func show(_ w: NSWindow) {
        NSApp.setActivationPolicy(.accessory)
        NSApp.activate(ignoringOtherApps: true)
        w.makeKeyAndOrderFront(nil)
    }

    func windowWillClose(_ notification: Notification) {
        guard let w = notification.object as? NSWindow else { return }
        windows = windows.filter { $0.value !== w }
    }
}
