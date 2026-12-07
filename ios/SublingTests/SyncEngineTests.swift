import XCTest

/// A tiny in-memory GitHub Gist API.
final class MockGitHub: URLProtocol {
    struct Gist { var id: String; var content: String; var updated: String; var description: String }
    nonisolated(unsafe) static var gists: [Gist] = []
    nonisolated(unsafe) static var calls: [String] = []
    nonisolated(unsafe) static var truncate = false
    nonisolated(unsafe) static var status: Int? = nil

    static func reset() { gists = []; calls = []; truncate = false; status = nil }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    private func body() -> Data {
        if let b = request.httpBody { return b }
        guard let s = request.httpBodyStream else { return Data() }
        s.open(); defer { s.close() }
        var d = Data(); var buf = [UInt8](repeating: 0, count: 4096)
        while s.hasBytesAvailable { let n = s.read(&buf, maxLength: buf.count); if n <= 0 { break }; d.append(buf, count: n) }
        return d
    }

    private func reply(_ code: Int, _ json: Any) {
        let data = (try? JSONSerialization.data(withJSONObject: json)) ?? Data()
        let r = HTTPURLResponse(url: request.url!, statusCode: code, httpVersion: nil, headerFields: ["Content-Type": "application/json"])!
        client?.urlProtocol(self, didReceive: r, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: data)
        client?.urlProtocolDidFinishLoading(self)
    }

    private func fileJSON(_ g: Gist) -> [String: Any] {
        var f: [String: Any] = ["filename": SyncDocument.fileName, "raw_url": "https://gist.example/raw/\(g.id)"]
        if MockGitHub.truncate { f["truncated"] = true; f["content"] = String(g.content.prefix(10)) } else { f["truncated"] = false; f["content"] = g.content }
        return ["id": g.id, "updated_at": g.updated, "description": g.description, "files": [SyncDocument.fileName: f]]
    }

    override func startLoading() {
        let method = request.httpMethod ?? "GET"
        let url = request.url!
        let path = url.path
        MockGitHub.calls.append("\(method) \(path)")
        if let code = MockGitHub.status { return reply(code, ["message": "nope"]) }
        if url.host == "gist.example", let g = MockGitHub.gists.first(where: { path.hasSuffix($0.id) }) {
            let r = HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: nil)!
            client?.urlProtocol(self, didReceive: r, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data(g.content.utf8))
            return client!.urlProtocolDidFinishLoading(self)
        }
        switch (method, path) {
        case ("GET", "/user"): reply(200, ["login": "tester"])
        case ("GET", "/gists"):
            let page = Int(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "page" }?.value ?? "1") ?? 1
            let other: [[String: Any]] = [["id": "unrelated", "updated_at": "2026-12-31T00:00:00Z", "files": ["notes.txt": [:]]]]
            reply(200, page == 1 ? other + MockGitHub.gists.map { ["id": $0.id, "updated_at": $0.updated, "files": [SyncDocument.fileName: [:]]] } : [])
        case ("POST", "/gists"):
            let j = try! JSONSerialization.jsonObject(with: body()) as! [String: Any]
            XCTAssertEqual(j["public"] as? Bool, false)
            XCTAssertEqual(j["description"] as? String, "Subling sync")
            let content = ((j["files"] as! [String: Any])[SyncDocument.fileName] as! [String: Any])["content"] as! String
            let g = Gist(id: "g\(MockGitHub.gists.count + 1)", content: content, updated: "2026-12-07T10:00:00Z", description: "Subling sync")
            MockGitHub.gists.append(g)
            reply(201, fileJSON(g))
        default:
            let id = String(path.dropFirst("/gists/".count))
            guard path.hasPrefix("/gists/"), let i = MockGitHub.gists.firstIndex(where: { $0.id == id }) else { return reply(404, ["message": "Not Found"]) }
            if method == "PATCH" {
                let j = try! JSONSerialization.jsonObject(with: body()) as! [String: Any]
                MockGitHub.gists[i].content = ((j["files"] as! [String: Any])[SyncDocument.fileName] as! [String: Any])["content"] as! String
            }
            reply(200, fileJSON(MockGitHub.gists[i]))
        }
    }
}

final class SyncEngineTests: XCTestCase {
    let now: Int64 = 1_765_100_000_000

    private var client: GistClient {
        let cfg = URLSessionConfiguration.ephemeral
        cfg.protocolClasses = [MockGitHub.self]
        return GistClient(token: "t", session: URLSession(configuration: cfg))
    }

    override func setUp() { MockGitHub.reset() }

    private func words(_ d: SyncDocument, _ lang: String = "es") -> [String: Int] { (d.words[lang] ?? [:]).mapValues(\.status) }

    func testFirstDeviceCreatesGistThenSecondFindsIt() async throws {
        var phone = SyncDocument()
        phone.setStatus(1, of: "perro", in: "es", at: now)
        let r1 = try await SyncEngine.run(local: phone, gistId: nil, client: client, now: now)
        XCTAssertTrue(r1.wrote)
        XCTAssertEqual(MockGitHub.gists.count, 1)
        XCTAssertEqual(r1.gistId, "g1")

        // Another device with its own words, no gist id yet: finds g1 by listing, merges, writes.
        var desktop = SyncDocument()
        desktop.setStatus(2, of: "gato", in: "es", at: now + 1)
        desktop.settings = ["_ts": .number(Double(now)), "targetLang": .string("es")]
        let r2 = try await SyncEngine.run(local: desktop, gistId: nil, client: client, now: now + 2)
        XCTAssertEqual(r2.gistId, "g1")
        XCTAssertEqual(MockGitHub.gists.count, 1, "no second gist")
        XCTAssertEqual(words(r2.doc), ["perro": 1, "gato": 2])
        XCTAssertEqual(r2.pulled, 1)
        XCTAssertEqual(r2.pushed, 1)

        let stored = try SyncDocument(data: Data(MockGitHub.gists[0].content.utf8))
        XCTAssertEqual(words(stored), ["perro": 1, "gato": 2])
        XCTAssertEqual(stored.updated, now + 2)
        XCTAssertEqual(stored.settings["targetLang"], .string("es"))

        // Nothing changed: read only, no PATCH.
        MockGitHub.calls = []
        let r3 = try await SyncEngine.run(local: r2.doc, gistId: "g1", client: client, now: now + 3)
        XCTAssertFalse(r3.wrote)
        XCTAssertEqual(MockGitHub.calls, ["GET /gists/g1"])
    }

    func testTruncatedFileIsReadFromRawURL() async throws {
        var d = SyncDocument()
        d.setStatus(2, of: "casa", in: "es", at: now)
        MockGitHub.gists = [.init(id: "big", content: String(decoding: try d.data(), as: UTF8.self), updated: "2026-12-01T00:00:00Z", description: "Subling sync")]
        MockGitHub.truncate = true
        let r = try await SyncEngine.run(local: SyncDocument(), gistId: "big", client: client, now: now)
        XCTAssertEqual(words(r.doc), ["casa": 2])
        XCTAssertFalse(r.wrote)
    }

    func testDeletedGistIsFoundAgainOrRecreated() async throws {
        var d = SyncDocument()
        d.setStatus(1, of: "luz", in: "es", at: now)
        let r = try await SyncEngine.run(local: d, gistId: "gone", client: client, now: now)
        XCTAssertEqual(r.gistId, "g1")
        XCTAssertEqual(MockGitHub.calls.first, "GET /gists/gone")
    }

    func testNewestGistWins() async throws {
        let empty = String(decoding: try SyncDocument().data(), as: UTF8.self)
        MockGitHub.gists = [
            .init(id: "old", content: empty, updated: "2026-01-01T00:00:00Z", description: ""),
            .init(id: "new", content: empty, updated: "2026-06-01T00:00:00Z", description: ""),
        ]
        let found = try await client.findGist()
        XCTAssertEqual(found, "new")
    }

    func testErrors() async {
        MockGitHub.status = 401
        do { _ = try await client.account(); XCTFail() } catch { XCTAssertEqual(error as? GistClient.GistError, .badToken) }
        MockGitHub.status = 403
        do { _ = try await client.findGist(); XCTFail() } catch { XCTAssertEqual(error as? GistClient.GistError, .noGistAccess) }
    }

    func testRefusesToOverwriteNewerFormat() async throws {
        MockGitHub.gists = [.init(id: "v2", content: #"{"format":"subling-sync","version":2,"words":{}}"#, updated: "2026-01-01T00:00:00Z", description: "")]
        do {
            _ = try await SyncEngine.run(local: SyncDocument(), gistId: "v2", client: client, now: now)
            XCTFail("should refuse")
        } catch {
            XCTAssertEqual(error as? GistClient.GistError, .newerFormat(2))
        }
        XCTAssertFalse(MockGitHub.calls.contains { $0.hasPrefix("PATCH") })
    }
}
