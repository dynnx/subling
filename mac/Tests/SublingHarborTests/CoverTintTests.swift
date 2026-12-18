import AppKit
import XCTest
@testable import SublingHarbor

final class CoverTintTests: XCTestCase {
    private func cover(_ colors: [(Double, Double, Double)]) -> CGImage {
        let ctx = CGContext(data: nil, width: 64, height: 64, bitsPerComponent: 8, bytesPerRow: 0,
                            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        for (i, c) in colors.enumerated() {
            ctx.setFillColor(red: c.0, green: c.1, blue: c.2, alpha: 1)
            let h = 64 / colors.count
            ctx.fill(CGRect(x: 0, y: i * h, width: 64, height: h))
        }
        return ctx.makeImage()!
    }

    private func rgb(_ hex: String) -> (Double, Double, Double) {
        let v = Int(hex.dropFirst(), radix: 16)!
        return (Double(v >> 16 & 255) / 255, Double(v >> 8 & 255) / 255, Double(v & 255) / 255)
    }

    /// White text on it: at least 4.5 : 1, in Light and in Dark mode, whatever the cover.
    func testWhiteTextStaysReadable() {
        let covers: [[(Double, Double, Double)]] = [[(1, 1, 0)], [(1, 1, 1)], [(0, 0, 0)], [(0.1, 0.4, 1), (1, 0.2, 0.1)], [(0.5, 0.5, 0.5)]]
        for c in covers {
            for dark in [true, false] {
                let t = CoverTint.from(cover(c), dark: dark)!
                for hex in [t.top, t.bottom] {
                    let ratio = 1.05 / (CoverTint.luminance(rgb(hex)) + 0.05)
                    XCTAssertGreaterThanOrEqual(ratio, 4.5, "\(c) dark=\(dark) \(hex)")
                }
            }
        }
    }

    func testTheCoversColourIsKeptAndLightModeIsLighter() {
        let red = cover([(0.9, 0.1, 0.1)])
        let light = rgb(CoverTint.from(red, dark: false)!.top), dark = rgb(CoverTint.from(red, dark: true)!.top)
        XCTAssertGreaterThan(light.0, light.1 * 2) // still red
        XCTAssertGreaterThan(CoverTint.luminance(light), CoverTint.luminance(dark) * 2)
    }
}
