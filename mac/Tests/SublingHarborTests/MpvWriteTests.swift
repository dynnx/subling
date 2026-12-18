import XCTest
@testable import SublingHarbor

/// A player that stops reading must not freeze Subling (it used to spin on the main thread).
final class MpvWriteTests: XCTestCase {
    private func listen(_ path: String) -> Int32 {
        unlink(path)
        let s = socket(AF_UNIX, SOCK_STREAM, 0)
        var addr = sockaddr_un()
        addr.sun_family = sa_family_t(AF_UNIX)
        let bytes = Array(path.utf8CString)
        withUnsafeMutableBytes(of: &addr.sun_path) { raw in bytes.withUnsafeBytes { raw.copyMemory(from: $0) } }
        let ok = withUnsafePointer(to: &addr) { p in
            p.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.bind(s, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
        }
        XCTAssertEqual(ok, 0)
        XCTAssertEqual(Darwin.listen(s, 4), 0)
        return s
    }

    @MainActor func testAPlayerThatStopsReadingIsDroppedWithoutWaiting() {
        let path = "/tmp/sl-mpv-test-\(getpid()).sock"
        let server = listen(path)
        defer {
            Darwin.close(server)
            unlink(path)
        }
        let mpv = Mpv(socketPath: path)
        mpv.start()
        defer { mpv.stop() }
        XCTAssertTrue(mpv.isConnected)
        // Nobody reads: far more than the socket holds.
        let big = String(repeating: "x", count: 64 * 1024)
        let t0 = Date()
        for _ in 0..<40 where mpv.isConnected { mpv.send(["show-text", big]) }
        XCTAssertLessThan(Date().timeIntervalSince(t0), 1, "send must never wait for the player")
        XCTAssertFalse(mpv.isConnected, "past the outbox's limit the connection is dropped")
    }

    @MainActor func testWhatTheSocketCantTakeNowGoesLater() {
        let path = "/tmp/sl-mpv-test2-\(getpid()).sock"
        let server = listen(path)
        defer {
            Darwin.close(server)
            unlink(path)
        }
        let mpv = Mpv(socketPath: path)
        mpv.start()
        defer { mpv.stop() }
        let peer = accept(server, nil, nil)
        XCTAssertGreaterThanOrEqual(peer, 0)
        defer { Darwin.close(peer) }
        let big = String(repeating: "y", count: 200 * 1024) // more than the socket's buffer, less than the outbox
        mpv.send(["show-text", big])
        XCTAssertTrue(mpv.isConnected)
        // Read everything on another thread while the main run loop lets the outbox drain.
        let got = expectation(description: "all of it arrives")
        DispatchQueue.global().async {
            var ys = 0
            var buf = [UInt8](repeating: 0, count: 65536)
            while ys < 200 * 1024 {
                let n = read(peer, &buf, buf.count)
                if n <= 0 { return }
                ys += buf[..<n].reduce(0) { $0 + ($1 == 0x79 ? 1 : 0) }
            }
            got.fulfill()
        }
        wait(for: [got], timeout: 5)
        XCTAssertTrue(mpv.isConnected)
    }
}
