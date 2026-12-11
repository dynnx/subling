import AppKit
import Foundation

/// Pictures and sound for Subling's cards, cut from what Harbor plays.
///
/// - The frame on screen comes from mpv itself (`screenshot-to-file`): exactly what is showing,
///   with mpv's own colour handling (HDR included).
/// - A frame at another moment, and a line's audio, come from the file or stream mpv plays, cut
///   with ffmpeg (Harbor ships one; Homebrew's works too). The video in Harbor doesn't move.
@MainActor
final class MediaCapture {
    let mpv: Mpv
    init(mpv: Mpv) { self.mpv = mpv }

    enum CaptureError: LocalizedError {
        case noMedia, noFFmpeg, failed(String)
        var errorDescription: String? {
            switch self {
            case .noMedia: "Nothing is playing in Harbor."
            case .noFFmpeg: "ffmpeg wasn't found (Harbor's own, or Homebrew's)."
            case .failed(let m): m
            }
        }
    }

    static var ffmpegPath: String? {
        let candidates = [
            "/Applications/Harbor.app/Contents/MacOS/ffmpeg",
            "/opt/homebrew/bin/ffmpeg",
            "/usr/local/bin/ffmpeg",
        ]
        return candidates.first { FileManager.default.isExecutableFile(atPath: $0) }
    }

    /// A JPEG of the picture at `time` (seconds), at most `maxW` pixels wide, as base64.
    func frame(at time: Double, maxW: Int) async throws -> String {
        let now = mpv.double("time-pos") ?? -1000
        if abs(now - time) < 0.6, let shot = try? await mpvScreenshot(maxW: maxW) { return shot }
        let input = try await inputArgs()
        let w = max(160, min(maxW, 1920))
        let args = ["-hide_banner", "-loglevel", "error", "-nostdin", "-ss", String(format: "%.3f", max(0, time))] + input + [
            "-frames:v", "1", "-an", "-sn",
            "-vf", "scale='min(\(w),iw)':-2",
            "-q:v", "3", "-f", "image2", "-c:v", "mjpeg", "pipe:1",
        ]
        let data = try await Self.run(args, timeout: 25)
        guard data.count > 500 else { throw CaptureError.failed("No picture at that moment.") }
        return data.base64EncodedString()
    }

    /// The sound from `start` to `end` (seconds) as Ogg Opus, base64.
    func audio(from start: Double, to end: Double) async throws -> (data: String, ext: String) {
        let dur = max(0.3, min(60, end - start))
        let input = try await inputArgs()
        var map: [String] = ["-map", "0:a:0?"]
        if let idx = MpvAudio.selectedStreamIndex(mpv.props["track-list"]) { map = ["-map", "0:\(idx)"] }
        let args = ["-hide_banner", "-loglevel", "error", "-nostdin", "-ss", String(format: "%.3f", max(0, start))] + input + map + [
            "-t", String(format: "%.3f", dur), "-vn", "-sn", "-ac", "2", "-ar", "48000",
            "-c:a", "libopus", "-b:a", "64k", "-f", "ogg", "pipe:1",
        ]
        let data = try await Self.run(args, timeout: 40)
        guard data.count > 1000 else { throw CaptureError.failed("No sound at that moment.") }
        return (data.base64EncodedString(), "ogg")
    }

    // MARK: -

    private func mpvScreenshot(maxW: Int) async throws -> String {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("subling-shot-\(UUID().uuidString).jpg")
        defer { try? FileManager.default.removeItem(at: file) }
        _ = try await mpv.request(["screenshot-to-file", file.path, "video"], timeout: 8)
        guard let img = NSImage(contentsOf: file) else { throw CaptureError.failed("No screenshot.") }
        return try Self.jpegBase64(img, maxW: maxW)
    }

    static func jpegBase64(_ img: NSImage, maxW: Int, quality: Double = 0.85) throws -> String {
        guard let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { throw CaptureError.failed("No picture.") }
        let w = min(maxW, cg.width)
        let h = max(1, Int((Double(cg.height) * Double(w) / Double(cg.width)).rounded()))
        guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else {
            throw CaptureError.failed("No picture.")
        }
        ctx.interpolationQuality = .high
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
        guard let out = ctx.makeImage(),
              let jpeg = NSBitmapImageRep(cgImage: out).representation(using: .jpeg, properties: [.compressionFactor: quality]) else {
            throw CaptureError.failed("No picture.")
        }
        return jpeg.base64EncodedString()
    }

    /// ffmpeg's input arguments for what mpv plays: the file or address, with the stream's headers.
    private func inputArgs() async throws -> [String] {
        let path = (await mpv.get("stream-open-filename") as? String) ?? mpv.string("path") ?? ""
        guard !path.isEmpty else { throw CaptureError.noMedia }
        var args: [String] = []
        if path.hasPrefix("http://") || path.hasPrefix("https://") {
            if let ua = await mpv.get("user-agent") as? String, !ua.isEmpty { args += ["-user_agent", ua] }
            if let fields = await mpv.get("http-header-fields") as? [String], !fields.isEmpty {
                args += ["-headers", fields.joined(separator: "\r\n") + "\r\n"]
            }
            args += ["-rw_timeout", "15000000"]
        }
        return args + ["-i", path]
    }

    static func run(_ args: [String], timeout: TimeInterval) async throws -> Data {
        guard let ffmpeg = ffmpegPath else { throw CaptureError.noFFmpeg }
        return try await withCheckedThrowingContinuation { cont in
            DispatchQueue.global(qos: .userInitiated).async {
                let p = Process()
                p.executableURL = URL(fileURLWithPath: ffmpeg)
                p.arguments = args
                let out = Pipe(), err = Pipe()
                p.standardOutput = out
                p.standardError = err
                p.standardInput = FileHandle.nullDevice
                do {
                    try p.run()
                } catch {
                    cont.resume(throwing: error)
                    return
                }
                let killer = DispatchWorkItem { if p.isRunning { p.terminate() } }
                DispatchQueue.global().asyncAfter(deadline: .now() + timeout, execute: killer)
                var data = Data()
                let errData = DispatchGroup()
                var errText = Data()
                errData.enter()
                DispatchQueue.global().async {
                    errText = err.fileHandleForReading.readDataToEndOfFile()
                    errData.leave()
                }
                data = out.fileHandleForReading.readDataToEndOfFile()
                p.waitUntilExit()
                errData.wait()
                killer.cancel()
                if p.terminationStatus == 0 || data.count > 1000 {
                    cont.resume(returning: data)
                } else {
                    let msg = String(data: errText, encoding: .utf8)?.split(separator: "\n").last.map(String.init) ?? "ffmpeg failed"
                    cont.resume(throwing: CaptureError.failed(msg))
                }
            }
        }
    }
}
