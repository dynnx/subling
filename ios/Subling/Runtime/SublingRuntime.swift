import Foundation
import NaturalLanguage
import UIKit
import WebKit

/// The extension, running inside the app.
///
/// Subling's own JavaScript runs unchanged in web views (nothing is rewritten in Swift):
/// - the **engine**: a hidden web view with the background scripts (translation, dictionaries,
///   words, bookmarks, Anki queue, GitHub sync), loaded from the bundled "Web" folder;
/// - the **Watch** browser: `content/inject.js` in each page's own world, and the content scripts
///   (the overlay) in an isolated content world called "subling";
/// - the **extension pages** (Reader, Settings, Library) in their own web views.
///
/// `web/shim.js` gives each of them `chrome.*`; this class answers the shim: one storage for all
/// (`StorageStore`), message routing between them, the Watch browser as the one tab, `fetch` for
/// other sites (`NetBridge`) and Apple's language recognizer for `i18n.detectLanguage`.
@MainActor
final class SublingRuntime: NSObject {
    static let shared = SublingRuntime()

    enum Kind: String { case engine, page, content }

    struct Scripts: Decodable {
        let version: String
        let main: [String]
        let content: [String]
        let bg: [String]
        let manifest: JSONValue
    }

    static let extensionId = "io.github.dynnx.subling.app"
    let store: StorageStore
    let net = NetBridge()
    let scheme = WebScheme()
    let world = WKContentWorld.world(name: "subling")
    let scripts: Scripts?
    /// False when the bundled web code is missing (the app was built without `npm run build:ios`).
    var hasWebCode: Bool { scripts != nil }

    private(set) var engine: WKWebView!
    private(set) var engineReady = false
    private var readyWaiters: [CheckedContinuation<Void, Never>] = []
    private let pages = NSHashTable<WKWebView>.weakObjects()
    weak var watch: WatchModel?

    /// tabs.create / tabs.update with a web address: show it in Watch.
    var openInWatch: ((URL) -> Void)?
    /// tabs.create with one of the extension's pages (Settings, Library…): show it in a sheet.
    var openPage: ((URL) -> Void)?
    /// A page asked for fullscreen video (the app turns landscape instead; see web/ios-page.js).
    var fullscreenRequest: ((Bool) -> Void)?
    /// The Cards page (cards/cards.js): play a YouTube clip natively, or hide the tab bar while studying.
    var pageEvent: ((_ name: String, _ data: [String: Any]) -> Void)?

    private let isEphemeral: Bool

    private override init() {
        let demo = LaunchOptions.demo
        isEphemeral = demo
        store = StorageStore(ephemeral: demo)
        if let data = try? Data(contentsOf: WebScheme.root.appendingPathComponent("ios/app.json")) {
            scripts = try? JSONDecoder().decode(Scripts.self, from: data)
        } else {
            scripts = nil
        }
        super.init()
        if scripts != nil { engine = makeEngine() }
    }

    // MARK: script sources

    private var cache: [String: String] = [:]
    private func source(_ path: String) -> String {
        if let s = cache[path] { return s }
        let s = (try? String(contentsOf: WebScheme.root.appendingPathComponent(path), encoding: .utf8)) ?? ""
        // Shown as the file name in Web Inspector.
        let tagged = s + "\n//# sourceURL=subling://app/\(path)\n"
        cache[path] = tagged
        return tagged
    }

    private func prelude(_ kind: Kind) -> String {
        let manifest = (try? scripts?.manifest.data()).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        return "globalThis.__SL_CTX = { kind: \(StorageStore.quote(kind.rawValue)), manifest: \(manifest) };"
    }

    private func baseConfiguration() -> WKWebViewConfiguration {
        let c = WKWebViewConfiguration()
        c.setURLSchemeHandler(scheme, forURLScheme: WebScheme.scheme)
        c.allowsInlineMediaPlayback = true
        c.mediaTypesRequiringUserActionForPlayback = []
        c.dataDetectorTypes = []
        return c
    }

    private func addExtensionScripts(_ ucc: WKUserContentController, kind: Kind) {
        ucc.addUserScript(WKUserScript(source: prelude(kind), injectionTime: .atDocumentStart, forMainFrameOnly: true))
        ucc.addUserScript(WKUserScript(source: source("ios/shim.js"), injectionTime: .atDocumentStart, forMainFrameOnly: true))
        ucc.addScriptMessageHandler(Bridge(kind: kind), contentWorld: .page, name: "sl")
    }

    // MARK: engine

    private func makeEngine() -> WKWebView {
        let c = baseConfiguration()
        addExtensionScripts(c.userContentController, kind: .engine)
        let wv = WKWebView(frame: CGRect(x: 0, y: 0, width: 4, height: 4), configuration: c)
        wv.navigationDelegate = self
        wv.isUserInteractionEnabled = false
        wv.accessibilityElementsHidden = true
        #if DEBUG
        wv.isInspectable = true
        #endif
        wv.load(URLRequest(url: WebScheme.url("ios/engine.html")))
        return wv
    }

    func waitForEngine() async {
        if engineReady || engine == nil { return }
        await withCheckedContinuation { readyWaiters.append($0) }
    }

    private func engineDidStart(userAgent: String?) {
        if let ua = userAgent, !ua.isEmpty { net.userAgent = ua }
        engineReady = true
        let w = readyWaiters
        readyWaiters = []
        w.forEach { $0.resume() }
        migrateOldToken()
    }

    /// Before the app ran the extension itself, its sync token lived in the keychain. Hand it to the
    /// engine once, so sync keeps working after the update. The keychain copy goes only once the
    /// engine kept it: offline, `sync.config.set` can't check the token with GitHub and keeps
    /// nothing, so the next start tries again.
    private func migrateOldToken() {
        guard !isEphemeral, store.text("local", "syncConfig") == nil, let token = SharedConfig.token() else { return }
        Task {
            _ = try? await send(["type": "sync.config.set", "token": token])
            if store.value("local", "syncConfig")?["token"]?.stringValue == token { SharedConfig.setToken(nil) }
        }
    }

    // MARK: extension pages (Reader, Settings, Library)

    func makePage(_ url: URL) -> WKWebView {
        let c = baseConfiguration()
        if hasWebCode { addExtensionScripts(c.userContentController, kind: .page) }
        let wv = WKWebView(frame: .zero, configuration: c)
        wv.navigationDelegate = self
        wv.uiDelegate = self
        wv.allowsBackForwardNavigationGestures = true
        wv.scrollView.delaysContentTouches = false // see WatchModel: taps during load crashed in UIKit
        wv.isOpaque = false
        wv.backgroundColor = .systemBackground
        #if DEBUG
        wv.isInspectable = true
        #endif
        pages.add(wv)
        wv.load(URLRequest(url: url))
        return wv
    }

    // MARK: the Watch browser

    /// Scripts and message handler for the Watch browser (any site, and the player for your own files).
    func configureWatch(_ c: WKWebViewConfiguration) {
        c.setURLSchemeHandler(scheme, forURLScheme: WebScheme.scheme)
        c.allowsInlineMediaPlayback = true
        c.allowsPictureInPictureMediaPlayback = true
        c.mediaTypesRequiringUserActionForPlayback = []
        c.dataDetectorTypes = []
        c.preferences.isElementFullscreenEnabled = true
        c.applicationNameForUserAgent = "Version/26.0 Mobile/15E148 Safari/604.1"
        guard let scripts else { return }
        let ucc = c.userContentController
        for path in scripts.main {
            ucc.addUserScript(WKUserScript(source: source(path), injectionTime: .atDocumentStart, forMainFrameOnly: false, in: .page))
        }
        ucc.addUserScript(WKUserScript(source: prelude(.content), injectionTime: .atDocumentStart, forMainFrameOnly: false, in: world))
        ucc.addUserScript(WKUserScript(source: source("ios/shim.js"), injectionTime: .atDocumentStart, forMainFrameOnly: false, in: world))
        for path in scripts.content {
            ucc.addUserScript(WKUserScript(source: source(path), injectionTime: .atDocumentStart, forMainFrameOnly: false, in: world))
        }
        ucc.addScriptMessageHandler(Bridge(kind: .content), contentWorld: world, name: "sl")
    }

    // MARK: native → engine

    /// Sends a message to the background (like `SL.send`), returning its `data` or throwing its `error`.
    @discardableResult
    func send(_ message: [String: Any]) async throws -> JSONValue? {
        guard engine != nil else { throw RuntimeError.noWebCode }
        await waitForEngine()
        let text = String(data: try JSONSerialization.data(withJSONObject: message), encoding: .utf8) ?? "null"
        let sender = #"{"id":"\#(Self.extensionId)","url":"subling://app/native"}"#
        guard let raw = await dispatch(engine, world: .page, msg: text, sender: sender),
              let reply = try? JSONValue.parse(Data(raw.utf8)) else { throw RuntimeError.noAnswer }
        guard reply["has"]?.boolValue == true, let value = reply["value"] else { throw RuntimeError.noAnswer }
        if value["ok"]?.boolValue == true { return value["data"] }
        throw RuntimeError.failed(value["error"]?.stringValue ?? String(localized: "Something went wrong."))
    }

    enum RuntimeError: LocalizedError {
        case noWebCode, noAnswer, failed(String)
        var errorDescription: String? {
            switch self {
            case .noWebCode: String(localized: "Subling's web code is missing from this build. Run “npm run build:ios” and build again.")
            case .noAnswer: String(localized: "Subling didn't answer. Try again.")
            case .failed(let m): m
            }
        }
    }

    /// Asks the content scripts of the Watch browser (like `tabs.sendMessage`).
    func sendToWatch(_ message: [String: Any]) async -> JSONValue? {
        guard let text = try? JSONSerialization.data(withJSONObject: message).utf8String else { return nil }
        let raw = await deliverToTab(msg: text, sender: #"{"id":"\#(Self.extensionId)"}"#, frameId: nil)
        guard let r = try? JSONValue.parse(Data(raw.utf8)), r["has"]?.boolValue == true else { return nil }
        return r["value"]
    }

    // MARK: routing

    private func dispatch(_ wv: WKWebView, frame: WKFrameInfo? = nil, world: WKContentWorld, msg: String, sender: String) async -> String? {
        let js = "return globalThis.__slShim ? await globalThis.__slShim.dispatch(m, s) : '{\"has\":false}';"
        do {
            let r = try await wv.callAsyncJavaScript(js, arguments: ["m": msg, "s": sender], in: frame, contentWorld: world)
            return r as? String
        } catch {
            return nil
        }
    }

    private static func answered(_ r: String?) -> Bool { r?.hasPrefix(#"{"has":true"#) == true }
    private static let noAnswer = #"{"has":false}"#

    /// runtime.sendMessage: to the engine first (unless it sent it), then the other extension pages.
    private func routeRuntime(msg: String, sender: String, from kind: Kind, source: WKWebView?) async -> String {
        if kind != .engine, let engine {
            await waitForEngine()
            let r = await dispatch(engine, world: .page, msg: msg, sender: sender)
            if Self.answered(r) { return r! }
        }
        for page in pages.allObjects where page !== source {
            let r = await dispatch(page, world: .page, msg: msg, sender: sender)
            if Self.answered(r) { return r! }
        }
        return Self.noAnswer
    }

    /// tabs.sendMessage to the Watch browser: its top frame, then the frames that said hello.
    private func deliverToTab(msg: String, sender: String, frameId: Int?) async -> String {
        guard let watch else { return Self.noAnswer }
        if frameId == nil || frameId == 0 {
            let r = await dispatch(watch.webView, world: world, msg: msg, sender: sender)
            if Self.answered(r) || frameId == 0 { return r ?? Self.noAnswer }
        }
        for f in watch.frames {
            let r = await dispatch(watch.webView, frame: f, world: world, msg: msg, sender: sender)
            if Self.answered(r) { return r! }
        }
        return Self.noAnswer
    }

    /// storage.onChanged everywhere.
    private func broadcast(area: String, changes: String) {
        let js = "if (globalThis.__slShim) globalThis.__slShim.changed(a, JSON.parse(c)); return 1;"
        let args: [String: Any] = ["a": area, "c": changes]
        if let engine { engine.callAsyncJavaScript(js, arguments: args, in: nil, in: .page, completionHandler: nil) }
        for p in pages.allObjects { p.callAsyncJavaScript(js, arguments: args, in: nil, in: .page, completionHandler: nil) }
        if let watch {
            watch.webView.callAsyncJavaScript(js, arguments: args, in: nil, in: world, completionHandler: nil)
            for f in watch.frames { watch.webView.callAsyncJavaScript(js, arguments: args, in: f, in: world, completionHandler: nil) }
        }
    }

    /// Native screens change storage through the engine; this is for the few app-only keys.
    func setStorage(_ area: String, _ items: [String: String]) {
        if let changes = store.set(area, items: items) { broadcast(area: area, changes: changes) }
    }

    private func tabJSON() -> [String: Any]? {
        guard let watch else { return nil }
        return [
            "id": 1, "index": 0, "windowId": 1, "active": true, "highlighted": true, "pinned": false, "incognito": false,
            "url": watch.webView.url?.absoluteString ?? "about:blank",
            "title": watch.webView.title ?? "",
            "status": watch.webView.isLoading ? "loading" : "complete",
            "lastAccessed": Date().timeIntervalSince1970 * 1000,
        ]
    }

    private func senderJSON(kind: Kind, message: WKScriptMessage) -> String {
        var s: [String: Any] = ["id": Self.extensionId]
        let frame = message.frameInfo
        s["url"] = frame.request.url?.absoluteString ?? ""
        let o = frame.securityOrigin
        s["origin"] = o.protocol + "://" + o.host + (o.port != 0 ? ":\(o.port)" : "")
        if kind == .content {
            s["frameId"] = frame.isMainFrame ? 0 : 1
            if let t = tabJSON() { s["tab"] = t }
        }
        return (try? JSONSerialization.data(withJSONObject: s).utf8String) ?? "{}"
    }

    // MARK: the shim's requests

    fileprivate func handle(_ raw: String, kind: Kind, message: WKScriptMessage) async throws -> String? {
        guard let obj = try JSONSerialization.jsonObject(with: Data(raw.utf8)) as? [String: Any], let op = obj["op"] as? String else {
            throw RuntimeError.noAnswer
        }
        // Extension APIs answer only Subling's own pages in the page world; content scripts have their own world.
        if kind != .content, message.frameInfo.securityOrigin.protocol != WebScheme.scheme { throw RuntimeError.noAnswer }
        let area = obj["area"] as? String ?? "local"
        switch op {
        case "storage.get":
            return store.getJSON(area, keys: obj["keys"] as? [String])
        case "storage.set":
            if let items = obj["items"] as? [String: String], let changes = store.set(area, items: items) {
                broadcast(area: area, changes: changes)
            }
            return nil
        case "storage.remove":
            if let changes = store.remove(area, keys: obj["keys"] as? [String] ?? []) { broadcast(area: area, changes: changes) }
            return nil
        case "storage.clear":
            if let changes = store.clear(area) { broadcast(area: area, changes: changes) }
            return nil
        case "storage.keys":
            return try JSONSerialization.data(withJSONObject: store.keys(area)).utf8String
        case "runtime.sendMessage":
            let msg = obj["msg"] as? String ?? "null"
            return await routeRuntime(msg: msg, sender: senderJSON(kind: kind, message: message), from: kind, source: message.webView)
        case "tabs.query":
            return try JSONSerialization.data(withJSONObject: tabJSON().map { [$0] } ?? []).utf8String
        case "tabs.get":
            guard (obj["tabId"] as? Int) == 1, let t = tabJSON() else { return "null" }
            return try JSONSerialization.data(withJSONObject: t).utf8String
        case "tabs.create", "tabs.update":
            let props = obj["props"] as? [String: Any] ?? [:]
            if let s = props["url"] as? String, let url = URL(string: s) { open(url) }
            return try JSONSerialization.data(withJSONObject: tabJSON() ?? ["id": 1]).utf8String
        case "tabs.reload":
            watch?.webView.reload()
            return nil
        case "tabs.sendMessage":
            let msg = obj["msg"] as? String ?? "null"
            return await deliverToTab(msg: msg, sender: senderJSON(kind: kind, message: message), frameId: obj["frameId"] as? Int)
        case "tabs.capture":
            guard let watch else { throw RuntimeError.failed("No tab to capture.") }
            let q = (obj["quality"] as? Double ?? 92) / 100
            let img = try await watch.webView.takeSnapshot(configuration: nil)
            guard let data = img.jpegData(compressionQuality: q) else { throw RuntimeError.failed("Could not capture the page.") }
            return StorageStore.quote("data:image/jpeg;base64," + data.base64EncodedString())
        case "fetch":
            let req = try JSONDecoder().decode(NetBridge.Request.self, from: Data(raw.utf8))
            return await withCheckedContinuation { cont in net.fetch(req) { cont.resume(returning: $0) } }
        case "fetch.abort":
            if let id = obj["id"] as? String { net.abort(id) }
            return nil
        case "i18n.detect":
            return Self.detect(obj["text"] as? String ?? "")
        case "hello":
            if kind == .content, !message.frameInfo.isMainFrame, let watch, message.webView === watch.webView {
                watch.frames.append(message.frameInfo)
                if watch.frames.count > 24 { watch.frames.removeFirst(watch.frames.count - 24) }
            }
            return nil
        case "engine.ready":
            if kind == .engine { engineDidStart(userAgent: obj["ua"] as? String) }
            return nil
        case "app.event":
            let name = obj["name"] as? String ?? ""
            if name == "fullscreen", kind == .content { fullscreenRequest?(obj["on"] as? Bool ?? true) }
            // Shadowing is about to record: Subling's own request, so WebKit needn't ask again.
            if name == "mic", kind == .content, let watch, message.webView === watch.webView { watch.micAllowedUntil = Date().addingTimeInterval(4) }
            if kind == .page, ["clip", "study", "tab"].contains(name) { pageEvent?(name, obj) }
            return nil
        default:
            throw RuntimeError.failed("Not available in the app: \(op)")
        }
    }

    private func open(_ url: URL) {
        switch url.scheme?.lowercased() {
        case "http", "https", "file": openInWatch?(url)
        case WebScheme.scheme: openPage?(url)
        default: break // chrome://, about: … have no place here
        }
    }

    /// chrome.i18n.detectLanguage with Apple's recognizer.
    static func detect(_ text: String) -> String {
        let rec = NLLanguageRecognizer()
        rec.processString(text)
        let hyps = rec.languageHypotheses(withMaximum: 3).sorted { $0.value > $1.value }
        let langs: [[String: Any]] = hyps.map { lang, p in
            var code = lang.rawValue
            if code == "zh-Hans" { code = "zh-CN" } else if code == "zh-Hant" { code = "zh-TW" }
            return ["language": code, "percentage": Int((p * 100).rounded())]
        }
        let reliable = (hyps.first?.value ?? 0) >= 0.6 && text.count >= 8
        return (try? JSONSerialization.data(withJSONObject: ["isReliable": reliable, "languages": langs]).utf8String) ?? "null"
    }
}

// MARK: - WebKit delegates (engine and extension pages)

extension SublingRuntime: WKNavigationDelegate, WKUIDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        if url.scheme == WebScheme.scheme || url.scheme == "about" || url.scheme == "blob" || url.scheme == "data" { return .allow }
        // A link to the web from Reader, Settings or Library: open it in Watch.
        if action.targetFrame?.isMainFrame != false || action.targetFrame == nil { open(url) }
        return .cancel
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { open(url) }
        return nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView === engine {
            engineReady = false
            webView.reload()
        } else {
            webView.reload()
        }
    }
}

/// The `sl` message handler the shim talks to (one per context kind).
private final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
    let kind: SublingRuntime.Kind
    init(kind: SublingRuntime.Kind) { self.kind = kind }

    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        guard let raw = message.body as? String else {
            replyHandler(nil, "Bad message")
            return
        }
        let kind = kind
        MainActor.assumeIsolated {
            _ = Task { @MainActor in
                do {
                    let r = try await SublingRuntime.shared.handle(raw, kind: kind, message: message)
                    replyHandler(r, nil)
                } catch {
                    replyHandler(nil, (error as? LocalizedError)?.errorDescription ?? error.localizedDescription)
                }
            }
        }
    }
}

extension Data {
    var utf8String: String? { String(data: self, encoding: .utf8) }
}
