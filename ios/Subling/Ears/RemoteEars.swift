#if DEBUG
import Foundation
import Network

/// The simulator has no speech recognition. With `-ears <port>` a debug build sends the sound to the
/// same recognizer running on the Mac instead: `ios/scripts/ears-tool/run.sh serve <port>`.
final class RemoteEars: EarsListener, @unchecked Sendable {
    private let c: NWConnection
    private let emit: @Sendable (EarsEvent) -> Void
    private let head: Data
    private let lock = NSLock()
    private var _given = 0.0
    private var _heard = 0.0
    private var forced = 0.0
    private var done: CheckedContinuation<Void, Error>?

    init(port: UInt16, lang: String, hints: [String], emit: @escaping @Sendable (EarsEvent) -> Void) {
        c = NWConnection(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: port)!, using: .tcp)
        self.emit = emit
        head = ((try? JSONSerialization.data(withJSONObject: ["lang": lang, "hints": hints])) ?? Data()) + Data([10])
        c.start(queue: .global())
        send(head)
        read(Data())
    }

    var given: Double { lock.withLock { _given } }
    var heard: Double { lock.withLock { _heard } }
    func setHints(_ h: [String]) {}

    private func send(_ d: Data) { c.send(content: d, completion: .contentProcessed { _ in }) }
    private func number(_ n: UInt32) -> Data { withUnsafeBytes(of: n) { Data($0) } }

    func push(_ pcm: [Int16]) {
        guard !pcm.isEmpty else { return }
        lock.withLock { _given += Double(pcm.count) / 16000 }
        send(number(UInt32(pcm.count * 2)) + pcm.withUnsafeBytes { Data($0) })
    }
    func finish() { send(number(0)) }
    func hurry(through t: Double) {
        let go = lock.withLock { () -> Bool in
            guard t > forced + 1, t > _heard + 0.5, t <= _given else { return false }
            forced = t
            return true
        }
        if go { send(number(.max) + number(UInt32(t * 1000))) }
    }
    func run() async throws {
        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { k in lock.withLock { done = k } }
        } onCancel: { self.end(CancellationError()) }
    }
    private func end(_ e: Error?) {
        let k = lock.withLock { () -> CheckedContinuation<Void, Error>? in defer { done = nil }; return done }
        if let e { k?.resume(throwing: e) } else { k?.resume() }
        c.cancel()
    }
    private func read(_ rest: Data) {
        c.receive(minimumIncompleteLength: 1, maximumLength: 1 << 20) { [weak self] d, _, over, e in
            guard let self else { return }
            var all = rest + (d ?? Data())
            while let i = all.firstIndex(of: 10) {
                self.line(all[all.startIndex..<i])
                all = all[(i + 1)...]
            }
            if over || e != nil { return self.end(EarsFailure(code: "mac", message: "ears-tool isn’t running on the Mac.")) }
            self.read(Data(all))
        }
    }
    private func line(_ d: Data) {
        guard let o = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] else { return }
        if let p = o["loading"] as? Double { emit(.loading(p)) }
        if let l = o["ready"] as? String { emit(.ready(locale: l)) }
        if let w = o["words"] as? [[Any]] {
            let to = o["to"] as? Double ?? 0
            lock.withLock { _heard = max(_heard, to) }
            emit(.words(w.compactMap { $0.count == 3 ? EarsWord(text: $0[0] as? String ?? "", start: $0[1] as? Double ?? 0, end: $0[2] as? Double ?? 0) : nil }, to: to))
        }
        if o["done"] != nil { end(nil) }
        if let code = o["code"] as? String { end(EarsFailure(code: code, message: o["message"] as? String ?? "")) }
    }
}
#endif
