import AppKit

/// The lyrics window's background, from the song's cover, like Apple Music: its strongest colour,
/// made dark enough that the white lines stay easy to read. In Light mode it is brighter and more
/// colourful, in Dark mode deep; white text keeps a contrast of at least 4.5 : 1 on both.
enum CoverTint {
    struct Tint: Equatable {
        var top: String // CSS "#rrggbb"
        var bottom: String
        var window: NSColor
    }

    /// How light the background may be (relative luminance): white on it is 5.25 : 1 in Light mode.
    static func luminance(dark: Bool) -> Double { dark ? 0.035 : 0.15 }

    /// Without a cover: grey, as light as a cover's colour would be.
    static func plain(dark: Bool) -> Tint { make((0.5, 0.5, 0.52), dark: dark) }

    static func from(_ data: Data, dark: Bool) -> Tint? {
        guard let img = NSImage(data: data), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return nil }
        return from(cg, dark: dark)
    }

    static func from(_ cg: CGImage, dark: Bool) -> Tint? {
        let n = 16
        var px = [UInt8](repeating: 0, count: n * n * 4)
        guard let ctx = CGContext(data: &px, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4,
                                  space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        ctx.interpolationQuality = .medium
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: n, height: n))
        // Twelve hues, each colour counted by how strong it is; grey counts a little everywhere.
        var weight = [Double](repeating: 0, count: 12)
        var sum = [(Double, Double, Double)](repeating: (0, 0, 0), count: 12)
        var all = (0.0, 0.0, 0.0)
        for i in stride(from: 0, to: px.count, by: 4) {
            let r = Double(px[i]) / 255, g = Double(px[i + 1]) / 255, b = Double(px[i + 2]) / 255
            all = (all.0 + r, all.1 + g, all.2 + b)
            let hi = max(r, g, b), lo = min(r, g, b)
            let sat = hi > 0 ? (hi - lo) / hi : 0
            guard sat > 0.18, hi > 0.12 else { continue }
            var h: Double
            if hi == r { h = (g - b) / (hi - lo) } else if hi == g { h = 2 + (b - r) / (hi - lo) } else { h = 4 + (r - g) / (hi - lo) }
            h = (h / 6).truncatingRemainder(dividingBy: 1)
            if h < 0 { h += 1 }
            let k = min(11, Int(h * 12))
            let w = sat * hi
            weight[k] += w
            sum[k] = (sum[k].0 + r * w, sum[k].1 + g * w, sum[k].2 + b * w)
        }
        let count = Double(n * n)
        let order = weight.indices.sorted { weight[$0] > weight[$1] }
        let first = order[0]
        // A grey cover (or nearly): its average colour.
        guard weight[first] > count * 0.04 else { return make((all.0 / count, all.1 / count, all.2 / count), dark: dark) }
        let c1 = (sum[first].0 / weight[first], sum[first].1 / weight[first], sum[first].2 / weight[first])
        let second = order[1]
        let c2 = weight[second] > weight[first] * 0.35
            ? (sum[second].0 / weight[second], sum[second].1 / weight[second], sum[second].2 / weight[second]) : c1
        return make(c1, c2, dark: dark)
    }

    private static func make(_ c1: (Double, Double, Double), _ c2: (Double, Double, Double)? = nil, dark: Bool) -> Tint {
        let target = luminance(dark: dark)
        let a = fit(c1, to: target), b = fit(c2 ?? c1, to: target * 0.62)
        return Tint(top: hex(a), bottom: hex(b), window: NSColor(srgbRed: a.0, green: a.1, blue: a.2, alpha: 1))
    }

    /// The same colour at (at most) this luminance: scaled in linear light, so its hue stays.
    static func fit(_ c: (Double, Double, Double), to target: Double) -> (Double, Double, Double) {
        var l = (lin(c.0), lin(c.1), lin(c.2))
        let y = 0.2126 * l.0 + 0.7152 * l.1 + 0.0722 * l.2
        if y < 0.0005 { l = (target, target, target) } // black: grey of that lightness
        else {
            let k = target / y
            l = (min(1, l.0 * k), min(1, l.1 * k), min(1, l.2 * k))
        }
        return (gam(l.0), gam(l.1), gam(l.2))
    }

    static func luminance(_ c: (Double, Double, Double)) -> Double {
        0.2126 * lin(c.0) + 0.7152 * lin(c.1) + 0.0722 * lin(c.2)
    }

    private static func lin(_ v: Double) -> Double { v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4) }
    private static func gam(_ v: Double) -> Double { v <= 0.0031308 ? v * 12.92 : 1.055 * pow(v, 1 / 2.4) - 0.055 }

    static func hex(_ c: (Double, Double, Double)) -> String {
        let q = { (v: Double) in Int((max(0, min(1, v)) * 255).rounded()) }
        return String(format: "#%02x%02x%02x", q(c.0), q(c.1), q(c.2))
    }

    /// Dark mode, as the lyrics window (or the app) shows now.
    @MainActor static func isDark(_ w: NSWindow?) -> Bool {
        (w?.effectiveAppearance ?? NSApp.effectiveAppearance).bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
    }
}
