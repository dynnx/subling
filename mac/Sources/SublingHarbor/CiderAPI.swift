import Foundation

/// Cider's local connection for apps (port 10767), with the access key the person made for Subling
/// (menu → Connect to Cider…). Besides playing, it passes on requests to Apple Music's own catalogue
/// and the person's library (`amapi`), with their subscription, as Cider's own pages do.
enum CiderAPI {
    static let base = "http://127.0.0.1:10767"

    enum Failure: LocalizedError {
        case notRunning, noKey, refused(Int)
        var errorDescription: String? {
            switch self {
            case .notRunning: "Cider isn't answering. Open Cider, and turn on WebSockets API in its Settings → Connectivity."
            case .noKey: "Cider asks for an access key: Subling's menu → Connect to Cider…"
            case .refused(let c): "Apple Music didn't answer that (\(c)). Try again in a moment."
            }
        }
    }

    static func request(_ path: String, _ body: [String: Any]? = nil, timeout: TimeInterval = 20) -> URLRequest {
        var r = URLRequest(url: URL(string: base + path)!, timeoutInterval: timeout)
        if let t = UserDefaults.standard.string(forKey: "ciderToken"), !t.isEmpty { r.setValue(t, forHTTPHeaderField: "apptoken") }
        if let body {
            r.httpMethod = "POST"
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
            r.httpBody = try? JSONSerialization.data(withJSONObject: body)
        }
        return r
    }

    @discardableResult
    static func call(_ path: String, _ body: [String: Any]? = nil, timeout: TimeInterval = 20) async throws -> Any? {
        let data: Data, res: URLResponse
        do { (data, res) = try await URLSession.shared.data(for: request(path, body, timeout: timeout)) } catch {
            if error is CancellationError || (error as? URLError)?.code == .cancelled { throw CancellationError() }
            throw Failure.notRunning
        }
        let code = (res as? HTTPURLResponse)?.statusCode ?? 0
        if code == 401 || code == 403 { throw Failure.noKey }
        guard (200..<300).contains(code) else { throw Failure.refused(code) }
        return try? JSONSerialization.jsonObject(with: data)
    }

    static func post(_ path: String, _ body: [String: Any] = [:]) async throws { try await call(path, body) }

    static func answers() async -> Bool {
        (try? await call("/api/v1/playback/active", timeout: 2)) != nil
    }

    /// A request to Apple Music's API ("/v1/me/library/playlists"), answered as Apple answers it.
    static func appleMusic(_ path: String, _ query: [String: String] = [:]) async throws -> [String: Any] {
        var c = URLComponents()
        c.path = path.split(separator: "?", maxSplits: 1).first.map(String.init) ?? path
        var items = URLComponents(string: path)?.queryItems ?? []
        items += query.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
        if !items.isEmpty { c.queryItems = items }
        // A plus in a title must not read as a space.
        let full = (c.string ?? path).replacingOccurrences(of: "+", with: "%2B")
        let obj = try await call("/api/v1/amapi/run-v3", ["path": full]) as? [String: Any]
        guard let d = obj?["data"] as? [String: Any] else { throw Failure.refused(0) }
        if let errors = d["errors"] as? [[String: Any]], d["data"] == nil, d["results"] == nil {
            throw Failure.refused(Int(errors.first?["status"] as? String ?? "") ?? 0)
        }
        return d
    }

    @MainActor private static var storefrontCache: String?
    /// The person's Apple Music country ("us").
    @MainActor static func storefront() async throws -> String {
        if let s = storefrontCache { return s }
        let d = try await appleMusic("/v1/me/storefront")
        let s = ((d["data"] as? [[String: Any]])?.first?["id"] as? String) ?? "us"
        storefrontCache = s
        return s
    }
}
