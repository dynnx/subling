import SafariServices
import os.log

/// Answers `browser.runtime.sendNativeMessage(…)` from the Subling web extension.
///   { type: 'sync.config' } → { token, gistId }   (docs/SYNC.md)
///   { type: 'sync.gist', gistId } → { ok: true }  (the extension found or made the gist first)
///   { type: 'jump.take', url } → { time } | { time: null }  (the app opened a bookmark in Safari)
///   { type: 'ping' }        → { ok: true, version }
final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    private let log = Logger(subsystem: "io.github.dynnx.subling.Extension", category: "native")

    func beginRequest(with context: NSExtensionContext) {
        let item = context.inputItems.first as? NSExtensionItem
        let message = item?.userInfo?[SFExtensionMessageKey] as? [String: Any]
        let type = message?["type"] as? String ?? ""

        var reply: [String: Any]
        switch type {
        case "sync.config":
            SharedConfig.extensionLastSeen = Date()
            reply = ["token": SharedConfig.token() ?? "", "gistId": SharedConfig.gistId ?? ""]
        case "sync.gist":
            // The extension found or made the gist first: remember it for the app.
            if let id = message?["gistId"] as? String, !id.isEmpty { SharedConfig.gistId = id }
            reply = ["ok": true]
        case "jump.take":
            let url = message?["url"] as? String ?? ""
            let time = url.isEmpty ? nil : SharedConfig.takeJump(forKey: VideoKey.of(url))
            reply = ["time": time.map { $0 as Any } ?? NSNull()]
        case "ping":
            SharedConfig.extensionLastSeen = Date()
            reply = ["ok": true, "version": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""]
        default:
            log.debug("Unknown native message type: \(type, privacy: .public)")
            reply = ["error": "unknown message"]
        }

        let response = NSExtensionItem()
        response.userInfo = [SFExtensionMessageKey: reply]
        context.completeRequest(returningItems: [response], completionHandler: nil)
    }
}
