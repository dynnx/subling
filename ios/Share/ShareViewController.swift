import UIKit
import UniformTypeIdentifiers

/// "Subling" in the share sheet: a video link shared from YouTube, Safari or any app opens in
/// Subling's Watch tab, with the subtitles on (subling://watch?url=…, read by `SharedPage.target`).
final class ShareViewController: UIViewController {
    private let label = UILabel()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        label.text = String(localized: "Opening in Subling…")
        label.font = .preferredFont(forTextStyle: .headline)
        label.adjustsFontForContentSizeCategory = true
        label.textAlignment = .center
        label.numberOfLines = 0
        label.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(label)
        NSLayoutConstraint.activate([
            label.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            label.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            label.leadingAnchor.constraint(greaterThanOrEqualTo: view.layoutMarginsGuide.leadingAnchor),
            label.trailingAnchor.constraint(lessThanOrEqualTo: view.layoutMarginsGuide.trailingAnchor),
        ])
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        Task { await handle() }
    }

    private func handle() async {
        let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
        guard let link = await Self.sharedLink(in: items), let target = Self.appURL(for: link) else {
            return fail(String(localized: "There’s no web link in what you shared."))
        }
        if openApp(target) {
            extensionContext?.completeRequest(returningItems: nil)
        } else {
            fail(String(localized: "Couldn’t open Subling. Open it and paste the link in Watch."))
        }
    }

    private func fail(_ message: String) {
        label.text = message
        Task {
            try? await Task.sleep(for: .seconds(2))
            extensionContext?.completeRequest(returningItems: nil)
        }
    }

    /// The host app's address for a shared page.
    static func appURL(for link: URL) -> URL? {
        var c = URLComponents()
        c.scheme = "subling"
        c.host = "watch"
        c.queryItems = [URLQueryItem(name: "url", value: link.absoluteString)]
        return c.url
    }

    /// The first http(s) link: a shared URL, or one inside shared text (the YouTube app shares both).
    static func sharedLink(in items: [NSExtensionItem]) async -> URL? {
        let providers = items.flatMap { $0.attachments ?? [] }
        for p in providers where p.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
            if let u = try? await p.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL, isWeb(u) { return u }
        }
        for p in providers where p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
            if let s = try? await p.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String, let u = firstLink(in: s) { return u }
        }
        for item in items {
            if let s = item.attributedContentText?.string, let u = firstLink(in: s) { return u }
        }
        return nil
    }

    static func firstLink(in text: String) -> URL? {
        guard let d = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return nil }
        let matches = d.matches(in: text, range: NSRange(text.startIndex..., in: text))
        return matches.lazy.compactMap(\.url).first(where: isWeb)
    }

    static func isWeb(_ u: URL) -> Bool {
        let s = u.scheme?.lowercased()
        return (s == "http" || s == "https") && u.host() != nil
    }

    /// A share extension has no `openURL` of its own: the app object up the responder chain opens
    /// Subling. `open(_:options:completionHandler:)` is off limits to extension code at compile
    /// time, so it is called through the runtime.
    private func openApp(_ url: URL) -> Bool {
        let sel = NSSelectorFromString("openURL:options:completionHandler:")
        var r: UIResponder? = self
        while let cur = r {
            if let app = cur as? UIApplication, app.responds(to: sel) {
                typealias Open = @convention(c) (NSObject, Selector, NSURL, NSDictionary, AnyObject?) -> Void
                let fn = unsafeBitCast(app.method(for: sel), to: Open.self)
                fn(app, sel, url as NSURL, NSDictionary(), nil)
                return true
            }
            r = cur.next
        }
        return false
    }
}
