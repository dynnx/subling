import Foundation

/// GitHub Gist calls used by sync (docs/SYNC.md): find, read, create and update the secret gist.
struct GistClient: Sendable {
    let token: String
    var session: URLSession = .shared
    var base: URL = GistClient.api
    static let api = URL(string: "https://api.github.com")!

    enum GistError: LocalizedError, Equatable {
        case badToken
        case noGistAccess
        case rateLimited
        case notFound
        case http(Int, String)
        case network(String)
        case newerFormat(Int)

        var errorDescription: String? {
            switch self {
            case .badToken: return "GitHub didn't accept the token. Check that it is pasted in full and hasn't expired."
            case .noGistAccess: return "The token can't read and write gists. Give it Gists: Read and write (or the classic gist scope)."
            case .rateLimited: return "GitHub asked to slow down. Try again in a few minutes."
            case .notFound: return "The sync gist was not found."
            case .http(let code, let msg): return msg.isEmpty ? "GitHub answered with error \(code)." : "GitHub: \(msg) (\(code))"
            case .network(let msg): return msg
            case .newerFormat(let v): return "Your words were synced by a newer Subling (format \(v)). Update this app to keep syncing."
            }
        }
    }

    struct Account: Sendable, Equatable { let login: String }

    // MARK: requests

    private func request(_ path: String, method: String = "GET", body: Data? = nil, query: [URLQueryItem] = []) -> URLRequest {
        var comps = URLComponents(url: base.appendingPathComponent(path), resolvingAgainstBaseURL: false)!
        if !query.isEmpty { comps.queryItems = query }
        var r = URLRequest(url: comps.url!)
        r.httpMethod = method
        r.cachePolicy = .reloadIgnoringLocalCacheData
        r.timeoutInterval = 30
        r.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        r.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        r.setValue("2022-11-28", forHTTPHeaderField: "X-GitHub-Api-Version")
        r.setValue("Subling-iOS", forHTTPHeaderField: "User-Agent")
        if let body {
            r.httpBody = body
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        return r
    }

    private func send(_ r: URLRequest, gistCall: Bool = true) async throws -> (Data, HTTPURLResponse) {
        let data: Data, resp: URLResponse
        do {
            (data, resp) = try await session.data(for: r)
        } catch {
            throw GistError.network((error as NSError).localizedDescription)
        }
        guard let http = resp as? HTTPURLResponse else { throw GistError.network("No answer from GitHub.") }
        switch http.statusCode {
        case 200..<300: return (data, http)
        case 401: throw GistError.badToken
        case 403, 429:
            if http.value(forHTTPHeaderField: "x-ratelimit-remaining") == "0" || http.statusCode == 429 { throw GistError.rateLimited }
            throw GistError.noGistAccess
        case 404: throw gistCall ? GistError.notFound : GistError.http(404, "Not found")
        default:
            let msg = (try? JSONValue.parse(data))?["message"]?.stringValue ?? ""
            throw GistError.http(http.statusCode, msg)
        }
    }

    // MARK: calls

    func account() async throws -> Account {
        let (data, _) = try await send(request("user"), gistCall: false)
        return Account(login: (try? JSONValue.parse(data))?["login"]?.stringValue ?? "")
    }

    /// Newest gist of the user that has a file named subling-sync.json.
    func findGist() async throws -> String? {
        var best: (id: String, updated: String)?
        for page in 1...30 {
            let (data, _) = try await send(request("gists", query: [.init(name: "per_page", value: "100"), .init(name: "page", value: String(page))]))
            let list = (try? JSONValue.parse(data))?.arrayValue ?? []
            for g in list {
                guard let id = g["id"]?.stringValue, g["files"]?[SyncDocument.fileName] != nil else { continue }
                let updated = g["updated_at"]?.stringValue ?? ""
                if best == nil || updated > best!.updated { best = (id, updated) }
            }
            if list.count < 100 { break }
        }
        return best?.id
    }

    /// Reads the document; nil when the gist exists but has no sync file.
    func read(gistId: String) async throws -> SyncDocument? {
        let (data, _) = try await send(request("gists/\(gistId)"))
        guard let file = (try? JSONValue.parse(data))?["files"]?[SyncDocument.fileName] else { return nil }
        var body: Data?
        if file["truncated"]?.boolValue != true, let content = file["content"]?.stringValue {
            body = Data(content.utf8)
        } else if let raw = file["raw_url"]?.stringValue, let url = URL(string: raw) {
            var r = URLRequest(url: url)
            r.cachePolicy = .reloadIgnoringLocalCacheData
            r.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
            r.setValue("Subling-iOS", forHTTPHeaderField: "User-Agent")
            body = try await send(r).0
        }
        guard let body, !body.isEmpty else { return nil }
        return try SyncDocument(data: body)
    }

    func create(_ doc: SyncDocument) async throws -> String {
        let payload: JSONValue = .object([
            "description": .string("Subling sync"),
            "public": .bool(false),
            "files": .object([SyncDocument.fileName: .object(["content": .string(try contentString(doc))])]),
        ])
        let (data, _) = try await send(request("gists", method: "POST", body: try payload.data()))
        guard let id = (try? JSONValue.parse(data))?["id"]?.stringValue else { throw GistError.http(0, "No gist id in the answer") }
        return id
    }

    func update(gistId: String, _ doc: SyncDocument) async throws {
        let payload: JSONValue = .object([
            "files": .object([SyncDocument.fileName: .object(["content": .string(try contentString(doc))])]),
        ])
        _ = try await send(request("gists/\(gistId)", method: "PATCH", body: try payload.data()))
    }

    private func contentString(_ doc: SyncDocument) throws -> String {
        String(decoding: try doc.data(), as: UTF8.self)
    }
}
