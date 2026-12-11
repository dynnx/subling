import CoreGraphics
import Foundation

/// A subtitle track in mpv's `track-list`.
struct MpvSubTrack: Equatable {
    let id: Int
    let lang: String
    let title: String
    let external: Bool
    /// The file or address of an external track (Harbor's addon and OpenSubtitles downloads).
    let externalFilename: String?
    let codec: String
    let selected: Bool

    /// Text subtitles (not pictures such as PGS or VobSub, which have no text to read).
    var isText: Bool {
        !["hdmv_pgs_subtitle", "dvd_subtitle", "dvb_subtitle", "xsub", "dvb_teletext"].contains(codec)
    }

    /// The track list from mpv's `track-list` property: subtitle tracks only.
    static func parse(_ value: Any?) -> [MpvSubTrack] {
        guard let list = value as? [[String: Any]] else { return [] }
        return list.compactMap { t in
            guard t["type"] as? String == "sub", let id = (t["id"] as? NSNumber)?.intValue else { return nil }
            return MpvSubTrack(
                id: id,
                lang: t["lang"] as? String ?? "",
                title: t["title"] as? String ?? "",
                external: (t["external"] as? NSNumber)?.boolValue ?? false,
                externalFilename: t["external-filename"] as? String,
                codec: t["codec"] as? String ?? "",
                selected: (t["selected"] as? NSNumber)?.boolValue ?? false
            )
        }
    }
}

/// The selected audio track's stream index in the file (for cutting a line's sound with ffmpeg).
enum MpvAudio {
    static func selectedStreamIndex(_ trackList: Any?) -> Int? {
        guard let list = trackList as? [[String: Any]] else { return nil }
        let t = list.first { $0["type"] as? String == "audio" && (($0["selected"] as? NSNumber)?.boolValue ?? false) }
        guard let t, !((t["external"] as? NSNumber)?.boolValue ?? false) else { return nil }
        return (t["ff-index"] as? NSNumber)?.intValue
    }
}

/// Where the picture is inside Harbor's window.
enum VideoRect {
    /// mpv's `osd-dimensions` (pixels of the surface it draws on) mapped into a window of `size`
    /// points. The surface is assumed to span the window's width and sit at its bottom (a title
    /// bar strip above it is left out). Nil when mpv has no picture yet.
    static func inWindow(osd: Any?, size: CGSize) -> CGRect? {
        guard let d = osd as? [String: Any] else { return nil }
        func n(_ k: String) -> Double { (d[k] as? NSNumber)?.doubleValue ?? 0 }
        let w = n("w"), h = n("h")
        guard w > 0, h > 0, size.width > 0, size.height > 0 else { return nil }
        let scale = size.width / w
        let surfaceH = h * scale
        let top = max(0, size.height - surfaceH)
        let x = n("ml") * scale
        let y = top + n("mt") * scale
        let vw = (w - n("ml") - n("mr")) * scale
        let vh = (h - n("mt") - n("mb")) * scale
        guard vw > 1, vh > 1 else { return nil }
        return CGRect(x: x, y: y, width: vw, height: vh)
    }
}

/// Subtitle files come in any encoding: UTF-8 first (with or without a BOM), then UTF-16 (BOM),
/// then the Windows code page most subtitle sites used before UTF-8.
enum SubtitleText {
    static func decode(_ data: Data) -> String? {
        if data.starts(with: [0xEF, 0xBB, 0xBF]) { return String(data: data.dropFirst(3), encoding: .utf8) }
        if data.starts(with: [0xFF, 0xFE]) || data.starts(with: [0xFE, 0xFF]) { return String(data: data, encoding: .utf16) }
        if let s = String(data: data, encoding: .utf8) { return s }
        return String(data: data, encoding: .windowsCP1252) ?? String(data: data, encoding: .isoLatin1)
    }
}
