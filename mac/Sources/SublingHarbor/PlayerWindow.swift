import AppKit
import CoreGraphics

/// Finds the window of the app whose mpv Subling is connected to (Harbor, or IINA / mpv itself),
/// and where it is on screen. Window positions are readable without any permission.
@MainActor
enum PlayerWindow {
    /// Apps that play with mpv and can share its socket, in the order they are looked for.
    static let bundleIds = ["app.harbor", "com.colliderli.iina", "io.mpv"]

    struct Info: Equatable {
        let windowId: CGWindowID
        let pid: pid_t
        /// Frame in AppKit screen coordinates (origin at the bottom left of the main screen).
        let frame: CGRect
    }

    static func runningPlayer() -> NSRunningApplication? {
        for id in bundleIds {
            if let app = NSRunningApplication.runningApplications(withBundleIdentifier: id).first(where: { !$0.isTerminated }) { return app }
        }
        return nil
    }

    /// The player's main window: its largest normal window on screen.
    static func find(pid: pid_t) -> Info? {
        guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return nil }
        var best: (Info, CGFloat)?
        for w in list {
            guard (w[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == pid,
                  (w[kCGWindowLayer as String] as? NSNumber)?.intValue == 0,
                  let id = (w[kCGWindowNumber as String] as? NSNumber)?.uint32Value,
                  let b = w[kCGWindowBounds as String] as? [String: Any],
                  let rect = CGRect(dictionaryRepresentation: b as CFDictionary),
                  rect.width >= 320, rect.height >= 200 else { continue }
            if let alpha = (w[kCGWindowAlpha as String] as? NSNumber)?.doubleValue, alpha < 0.05 { continue }
            let area = rect.width * rect.height
            if best == nil || area > best!.1 {
                best = (Info(windowId: id, pid: pid, frame: toAppKit(rect)), area)
            }
        }
        return best?.0
    }

    /// Core Graphics window bounds (origin top left of the main screen) → AppKit (bottom left).
    static func toAppKit(_ r: CGRect) -> CGRect {
        let mainH = NSScreen.screens.first?.frame.height ?? r.maxY
        return CGRect(x: r.minX, y: mainH - r.maxY, width: r.width, height: r.height)
    }
}
