import Foundation

/// A connection to mpv's JSON IPC socket (https://mpv.io/manual/master/#json-ipc).
///
/// Harbor plays video with mpv inside its window. With `input-ipc-server=<path>` among Harbor's
/// extra mpv options, that mpv listens on a Unix socket: this class connects to it, follows the
/// properties Subling needs, and sends commands (seek, pause, speed…). It reconnects by itself when
/// Harbor starts, stops or restarts its player.
@MainActor
final class Mpv {
    /// Properties followed with observe_property, by observer id.
    static let observed: [String] = [
        "time-pos", "pause", "speed", "duration", "path", "media-title", "track-list", "sid",
        "sub-text", "sub-start", "sub-end", "osd-dimensions", "idle-active", "eof-reached",
        "width", "height", "sub-delay", "aid",
    ]

    enum Event {
        case connected
        case disconnected
        case property(String, Any?)
        case event(String, [String: Any])
    }

    var socketPath: String
    var onEvent: ((Event) -> Void)?
    private(set) var isConnected = false
    /// The process at the other end of the socket: Harbor itself (its mpv runs inside it), or mpv.
    private(set) var peerPid: pid_t?
    /// Last value of every followed property.
    private(set) var props: [String: Any] = [:]

    private var fd: Int32 = -1
    private var source: DispatchSourceRead?
    private var buffer = Data()
    private var outbox = Data()
    private var writer: DispatchSourceWrite?
    private var stalledSince: Date?
    private var nextId = 100
    private var pending: [Int: CheckedContinuation<Any?, Error>] = [:]
    private var retry: Timer?

    init(socketPath: String) {
        self.socketPath = socketPath
    }

    func start() {
        guard retry == nil else { return }
        connect()
        retry = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self, !self.isConnected else { return }
                self.connect()
            }
        }
        retry?.tolerance = 0.5 // only a look for the socket file: macOS may group it with other wake-ups
    }

    func stop() {
        retry?.invalidate()
        retry = nil
        close()
    }

    /// The socket exists (mpv is, or was, listening there).
    var socketExists: Bool { FileManager.default.fileExists(atPath: socketPath) }

    private func connect() {
        guard !isConnected, socketExists else { return }
        let s = socket(AF_UNIX, SOCK_STREAM, 0)
        guard s >= 0 else { return }
        var addr = sockaddr_un()
        addr.sun_family = sa_family_t(AF_UNIX)
        let path = Array(socketPath.utf8CString)
        guard path.count <= MemoryLayout.size(ofValue: addr.sun_path) else {
            Darwin.close(s)
            return
        }
        withUnsafeMutableBytes(of: &addr.sun_path) { raw in
            path.withUnsafeBytes { raw.copyMemory(from: $0) }
        }
        let len = socklen_t(MemoryLayout<sockaddr_un>.size)
        let ok = withUnsafePointer(to: &addr) { p in
            p.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.connect(s, $0, len) }
        }
        guard ok == 0 else {
            Darwin.close(s)
            return
        }
        var one: Int32 = 1
        setsockopt(s, SOL_SOCKET, SO_NOSIGPIPE, &one, socklen_t(MemoryLayout<Int32>.size))
        var pid: pid_t = 0
        var plen = socklen_t(MemoryLayout<pid_t>.size)
        peerPid = getsockopt(s, SOL_LOCAL, LOCAL_PEERPID, &pid, &plen) == 0 && pid > 0 ? pid : nil
        let flags = fcntl(s, F_GETFL)
        _ = fcntl(s, F_SETFL, flags | O_NONBLOCK)
        fd = s
        isConnected = true
        buffer.removeAll()
        outbox.removeAll()
        stalledSince = nil
        props.removeAll()
        let src = DispatchSource.makeReadSource(fileDescriptor: s, queue: .main)
        src.setEventHandler { [weak self] in
            MainActor.assumeIsolated { self?.readAvailable() }
        }
        source = src
        src.resume()
        for (i, name) in Self.observed.enumerated() {
            write(["command": ["observe_property", i + 1, name]])
        }
        onEvent?(.connected)
    }

    private func close() {
        source?.cancel()
        source = nil
        writer?.cancel()
        writer = nil
        outbox.removeAll()
        stalledSince = nil
        if fd >= 0 { Darwin.close(fd) }
        fd = -1
        let was = isConnected
        isConnected = false
        peerPid = nil
        let waiting = pending
        pending.removeAll()
        waiting.values.forEach { $0.resume(throwing: MpvError.disconnected) }
        if was { onEvent?(.disconnected) }
    }

    enum MpvError: LocalizedError {
        case disconnected, failed(String)
        var errorDescription: String? {
            switch self {
            case .disconnected: "Harbor's player isn't connected."
            case .failed(let m): "mpv: \(m)"
            }
        }
    }

    // MARK: reading

    private func readAvailable() {
        guard fd >= 0 else { return }
        var chunk = [UInt8](repeating: 0, count: 65536)
        while true {
            let n = read(fd, &chunk, chunk.count)
            if n > 0 {
                buffer.append(chunk, count: n)
                continue
            }
            if n == 0 || (errno != EAGAIN && errno != EWOULDBLOCK) {
                close()
                return
            }
            break
        }
        while let nl = buffer.firstIndex(of: 0x0A) {
            let line = buffer[buffer.startIndex..<nl]
            buffer.removeSubrange(buffer.startIndex...nl)
            if !line.isEmpty { handle(Data(line)) }
        }
    }

    private func handle(_ line: Data) {
        guard let obj = try? JSONSerialization.jsonObject(with: line, options: [.fragmentsAllowed]) as? [String: Any] else { return }
        if let id = obj["request_id"] as? Int, id >= 100, let cont = pending.removeValue(forKey: id) {
            let err = obj["error"] as? String ?? "success"
            if err == "success" { cont.resume(returning: obj["data"]) } else { cont.resume(throwing: MpvError.failed(err)) }
            return
        }
        guard let event = obj["event"] as? String else { return }
        if event == "property-change", let name = obj["name"] as? String {
            let v = obj["data"]
            let value: Any? = v is NSNull ? nil : v
            props[name] = value
            onEvent?(.property(name, value))
        } else {
            onEvent?(.event(event, obj))
        }
    }

    // MARK: writing

    /// Never waits: what the socket can't take now waits in `outbox` and goes when mpv reads again.
    /// A player that stops reading (hung, or stopped in a debugger) must not freeze Subling: past
    /// `maxOutbox` bytes, or `stallLimit` seconds without a byte taken, the connection is dropped and
    /// the retry timer connects again once the player answers.
    private func write(_ obj: [String: Any]) {
        guard fd >= 0, var data = try? JSONSerialization.data(withJSONObject: obj) else { return }
        data.append(0x0A)
        guard outbox.count + data.count <= Self.maxOutbox else {
            EarsServer.log.error("mpv stopped reading: disconnecting")
            close()
            return
        }
        outbox.append(data)
        flush()
    }

    static let maxOutbox = 1 << 20
    static let stallLimit: TimeInterval = 3

    private func flush() {
        guard fd >= 0 else { return }
        var sent = 0
        var failed = false
        outbox.withUnsafeBytes { raw in
            while sent < raw.count {
                let n = Darwin.write(fd, raw.baseAddress! + sent, raw.count - sent)
                if n > 0 {
                    sent += n
                } else {
                    if n < 0 && errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR { failed = true }
                    break
                }
            }
        }
        if failed { return close() }
        if sent > 0 {
            outbox.removeSubrange(outbox.startIndex..<(outbox.startIndex + sent))
            stalledSince = nil
        }
        if outbox.isEmpty {
            writer?.cancel()
            writer = nil
            stalledSince = nil
            return
        }
        // The socket is full: go on when it can take more, and give up if it never does.
        if stalledSince == nil {
            stalledSince = Date()
            let fdNow = fd
            DispatchQueue.main.asyncAfter(deadline: .now() + Self.stallLimit + 0.1) { [weak self] in
                MainActor.assumeIsolated {
                    guard let self, self.fd == fdNow, let since = self.stalledSince, Date().timeIntervalSince(since) >= Self.stallLimit else { return }
                    EarsServer.log.error("mpv took nothing for \(Self.stallLimit) s: disconnecting")
                    self.close()
                }
            }
        }
        if writer == nil {
            let w = DispatchSource.makeWriteSource(fileDescriptor: fd, queue: .main)
            w.setEventHandler { [weak self] in
                MainActor.assumeIsolated { self?.flush() }
            }
            writer = w
            w.resume()
        }
    }

    /// Sends a command without waiting for its answer.
    func send(_ command: [Any]) {
        write(["command": command])
    }

    /// Sends a command and waits for mpv's answer (its `data`).
    @discardableResult
    func request(_ command: [Any], timeout: TimeInterval = 5) async throws -> Any? {
        guard isConnected else { throw MpvError.disconnected }
        nextId += 1
        let id = nextId
        return try await withCheckedThrowingContinuation { cont in
            pending[id] = cont
            write(["command": command, "request_id": id])
            Task { @MainActor [weak self] in
                try? await Task.sleep(nanoseconds: UInt64(timeout * 1e9))
                if let c = self?.pending.removeValue(forKey: id) { c.resume(throwing: MpvError.failed("no answer")) }
            }
        }
    }

    func get(_ name: String) async -> Any? {
        try? await request(["get_property", name])
    }

    func set(_ name: String, _ value: Any) {
        send(["set_property", name, value])
    }

    // MARK: values

    func double(_ name: String) -> Double? {
        (props[name] as? NSNumber)?.doubleValue
    }

    func bool(_ name: String) -> Bool? {
        (props[name] as? NSNumber)?.boolValue
    }

    func string(_ name: String) -> String? {
        props[name] as? String
    }
}
