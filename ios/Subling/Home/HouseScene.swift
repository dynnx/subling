import SwiftUI

/// The top of Home: hills, the sky for the time of day, and a small house. It has a window for
/// each step of the day, and a window lights up when its step is done; with all of them lit the
/// chimney smokes. With the cozy extras on, the house slowly gains a lamp, a garden and a cat as the
/// streak grows, and its tree follows the season.
struct HouseScene: View {
    let lights: [Bool]
    var hour = Calendar.current.component(.hour, from: .now)
    var extras = HouseExtras.off
    /// The width of the content the house sits over (on iPad the column is narrower than the screen).
    var column: CGFloat?
    @Environment(\.colorScheme) private var scheme

    private var dark: Bool { scheme == .dark }
    private var allLit: Bool { !lights.isEmpty && lights.allSatisfy { $0 } }

    var body: some View {
        GeometryReader { g in
            let w = g.size.width, h = g.size.height
            // The house keeps its size and stays by the hill's top, inside the content's column.
            let col = min(w, column ?? w)
            let left = (w - col) / 2
            let x = left + min(col - 92, col * 0.74)
            let y = h * 0.80 - 58
            let season = extras.season
            ZStack {
                sky
                if dark { Stars().frame(width: w, height: h * 0.6).position(x: w / 2, y: h * 0.3) }
                Circle()
                    .fill(dark ? Color(hex: 0xF3EFD9) : Color(hex: hour >= 18 || hour < 5 ? 0xFFE3B8 : 0xFFF0BC))
                    .frame(width: dark ? 30 : 44)
                    .position(x: left + col * 0.53, y: h * 0.575) // half behind the hill, clear of the greeting
                Hill(left: 0.66, crest: 0.56, right: 0.70).fill(Self.backHill(dark: dark, season: season))
                if let season { Tree(season: season, dark: dark).frame(width: 34, height: 52).position(x: x + 80, y: y + 22) }
                House(lights: lights, dark: dark, smoke: allLit, snow: season == .winter)
                    .frame(width: 124, height: 108)
                    .position(x: x, y: y)
                Hill(left: 0.90, crest: 0.72, right: 0.80).fill(Self.frontHill(dark: dark, season: season))
                if extras.garden { Garden(season: season ?? .summer).frame(width: 96, height: 14).position(x: x, y: y + 60) }
                if extras.lamp { Lamp(dark: dark || hour >= 17 || hour < 7).frame(width: 12, height: 40).position(x: x - 66, y: y + 34) }
                if extras.cat { Cat(dark: dark).frame(width: 26, height: 22).position(x: x - 104, y: h * 0.80 + 6) }
            }
        }
        .accessibilityHidden(true)
    }

    private static func backHill(dark: Bool, season: HouseExtras.Season?) -> Color {
        switch (dark, season) {
        case (false, .winter?): Color(hex: 0xE4EEF2)
        case (true, .winter?): Color(hex: 0x3A4B58)
        case (false, .autumn?): Color(hex: 0xCFD39A)
        default: dark ? Color(hex: 0x24443F) : Color(hex: 0xB5D7A4)
        }
    }

    private static func frontHill(dark: Bool, season: HouseExtras.Season?) -> Color {
        switch (dark, season) {
        case (false, .winter?): Color(hex: 0xF5F9FB)
        case (true, .winter?): Color(hex: 0x4A5C69)
        case (false, .autumn?): Color(hex: 0xB3BE79)
        default: dark ? Color(hex: 0x1A3430) : Color(hex: 0x8CC084)
        }
    }

    /// The sky's top colour, for what shows when the page is pulled down.
    struct Above: View {
        let hour: Int
        @Environment(\.colorScheme) private var scheme
        var body: some View { HouseScene.sky(dark: scheme == .dark, hour: hour).first ?? .clear }
    }

    private var sky: some View { LinearGradient(colors: Self.sky(dark: dark, hour: hour), startPoint: .top, endPoint: .bottom) }

    /// Light skies in light mode and dark ones in dark mode, so the greeting and the status bar read well.
    static func sky(dark: Bool, hour: Int) -> [Color] {
        switch (dark, hour) {
        case (true, 5..<18): [Color(hex: 0x16243E), Color(hex: 0x35547A)]
        case (true, _): [Color(hex: 0x0E1430), Color(hex: 0x3A3A68)]
        case (false, 5..<11): [Color(hex: 0xC9E4FA), Color(hex: 0xFCEBD3)]
        case (false, 11..<18): [Color(hex: 0xB9DEFA), Color(hex: 0xE6F4FD)]
        default: [Color(hex: 0xC6CBF3), Color(hex: 0xFCDCCB)]
        }
    }
}

extension Color {
    init(hex: UInt32) {
        self.init(red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }
}

/// Ground up to a soft crest; the numbers are shares of the height, from the top.
private struct Hill: Shape {
    let left: CGFloat, crest: CGFloat, right: CGFloat

    func path(in r: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: r.minX, y: r.height * left))
        p.addCurve(to: CGPoint(x: r.maxX, y: r.height * right),
                   control1: CGPoint(x: r.width * 0.38, y: r.height * (left - 0.02)),
                   control2: CGPoint(x: r.width * 0.62, y: r.height * (crest - 0.08)))
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX, y: r.maxY))
        p.closeSubpath()
        return p
    }
}

private struct Stars: View {
    private static let spots: [(CGFloat, CGFloat, CGFloat)] = [
        (0.08, 0.62, 2), (0.17, 0.30, 1.5), (0.27, 0.78, 1.5), (0.36, 0.22, 2), (0.55, 0.34, 1.5), (0.61, 0.82, 2),
        (0.70, 0.18, 1.5), (0.80, 0.52, 2), (0.88, 0.28, 1.5), (0.95, 0.66, 2),
    ]

    var body: some View {
        Canvas { c, size in
            for (x, y, d) in Self.spots {
                c.fill(Path(ellipseIn: CGRect(x: x * size.width, y: y * size.height, width: d, height: d)), with: .color(.white.opacity(0.75)))
            }
        }
    }
}

private struct House: View {
    let lights: [Bool]
    let dark: Bool
    let smoke: Bool
    var snow = false

    var body: some View {
        ZStack(alignment: .bottom) {
            // Chimney, behind the roof.
            Rectangle()
                .fill(Color(hex: dark ? 0x6B3F3A : 0xB4624A))
                .frame(width: 13, height: 34)
                .offset(x: 30, y: -62)
            if smoke { Smoke().offset(x: 30, y: -98).transition(.opacity) }
            UnevenRoundedRectangle(bottomLeadingRadius: 3, bottomTrailingRadius: 3)
                .fill(Color(hex: dark ? 0x8D8798 : 0xFFF9EE))
                .frame(width: 100, height: 54)
            Roof()
                .fill(Color(hex: dark ? 0x86483F : 0xD2745A))
                .frame(width: 122, height: 36)
                .offset(y: -50)
            if snow {
                Capsule().fill(Color.white.opacity(dark ? 0.8 : 0.95))
                    .frame(width: 86, height: 7)
                    .offset(y: -82)
            }
            HStack(spacing: 9) {
                ForEach(Array(lights.enumerated()), id: \.offset) { _, lit in Window(lit: lit, dark: dark) }
            }
            .offset(y: -18)
        }
        .frame(maxHeight: .infinity, alignment: .bottom)
        .animation(.easeInOut(duration: 0.6), value: lights)
    }
}

private struct Roof: Shape {
    func path(in r: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: r.minX, y: r.maxY))
        p.addLine(to: CGPoint(x: r.width * 0.17, y: r.minY))
        p.addLine(to: CGPoint(x: r.width * 0.83, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY))
        p.closeSubpath()
        return p
    }
}

private struct Window: View {
    let lit: Bool
    let dark: Bool

    var body: some View {
        let frame = Color(hex: dark ? 0x5B5566 : 0xE3D6C2)
        RoundedRectangle(cornerRadius: 3, style: .continuous)
            .fill(lit ? Color(hex: 0xFFC95C) : Color(hex: dark ? 0x2B2F47 : 0xA9C1D1))
            .overlay { Rectangle().fill(frame).frame(width: 1.5) }
            .overlay { Rectangle().fill(frame).frame(height: 1.5) }
            .overlay { RoundedRectangle(cornerRadius: 3, style: .continuous).strokeBorder(frame, lineWidth: 1.5) }
            .frame(width: 20, height: 23)
            .shadow(color: lit ? Color(hex: 0xFFC14D).opacity(0.9) : .clear, radius: 7)
    }
}

private struct Smoke: View {
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var up = false

    var body: some View {
        ZStack {
            puff(9).offset(x: 0, y: 0)
            puff(13).offset(x: 6, y: -12)
            puff(17).offset(x: 2, y: -27)
        }
        .offset(y: up ? -4 : 3)
        .onAppear {
            guard !still else { return }
            withAnimation(.easeInOut(duration: 2.4).repeatForever(autoreverses: true)) { up = true }
        }
    }

    private func puff(_ d: CGFloat) -> some View { Circle().fill(.white.opacity(0.55)).frame(width: d, height: d) }
}

/// The quiet rewards around the house: they come with the streak and stay while it lasts. Nothing
/// pops up about them; they are just there one morning. Off in Settings → Cozy House.
struct HouseExtras: Equatable {
    var streak = 0
    var month = Calendar.current.component(.month, from: .now)
    var on = true

    static let off = HouseExtras(on: false)

    /// Days in a row for each: a lamp by the door, a garden, then a cat.
    static let lampDays = 3, gardenDays = 7, catDays = 14

    var lamp: Bool { on && streak >= Self.lampDays }
    var garden: Bool { on && streak >= Self.gardenDays }
    var cat: Bool { on && streak >= Self.catDays }

    enum Season { case spring, summer, autumn, winter }

    /// The tree and the hills follow the season (as it is north of the equator, or south of it).
    var season: Season? {
        guard on else { return nil }
        let south = ["AU", "NZ", "AR", "CL", "ZA", "UY", "PY", "BR"].contains(Locale.current.region?.identifier ?? "")
        let m = south ? (month + 5) % 12 + 1 : month
        switch m {
        case 12, 1, 2: return .winter
        case 3...5: return .spring
        case 6...8: return .summer
        default: return .autumn
        }
    }

    /// Settings → Cozy House (kept on this iPhone).
    static var enabled: Bool { UserDefaults.standard.object(forKey: "house.extras") as? Bool ?? true }
}

/// A round little tree: blossom in spring, green in summer, orange in autumn, bare with snow in winter.
private struct Tree: View {
    let season: HouseExtras.Season
    let dark: Bool

    var body: some View {
        let crown: Color = switch season {
        case .spring: Color(hex: dark ? 0xB07A93 : 0xF4B6CC)
        case .summer: Color(hex: dark ? 0x2E5B45 : 0x6FAE6A)
        case .autumn: Color(hex: dark ? 0x9A5A2E : 0xE99A4C)
        case .winter: Color.white.opacity(dark ? 0.75 : 0.95)
        }
        VStack(spacing: -4) {
            ZStack {
                if season == .winter {
                    // Bare branches with snow on them.
                    Capsule().fill(Color(hex: dark ? 0x5A4036 : 0x8A5D45)).frame(width: 3, height: 24).rotationEffect(.degrees(-28)).offset(x: -6)
                    Capsule().fill(Color(hex: dark ? 0x5A4036 : 0x8A5D45)).frame(width: 3, height: 22).rotationEffect(.degrees(30)).offset(x: 6)
                    Capsule().fill(crown).frame(width: 26, height: 7).offset(y: -10)
                } else {
                    Circle().fill(crown).frame(width: 30, height: 30)
                    Circle().fill(crown.opacity(0.85)).frame(width: 18, height: 18).offset(x: -9, y: 7)
                    if season == .spring {
                        ForEach(0..<4, id: \.self) { i in
                            Circle().fill(Color.white.opacity(0.85)).frame(width: 4, height: 4)
                                .offset(x: [-7, 6, 0, 9][i], y: [-6, -2, 6, 5][i])
                        }
                    }
                }
            }
            .frame(width: 34, height: 32)
            Rectangle().fill(Color(hex: dark ? 0x5A4036 : 0x8A5D45)).frame(width: 5, height: 22)
        }
    }
}

/// A row of flowers along the front of the house.
private struct Garden: View {
    let season: HouseExtras.Season

    var body: some View {
        let colors: [UInt32] = season == .winter ? [0xFFFFFF, 0xE9F1F5] : [0xF28CA6, 0xFFD25E, 0xB59AF2, 0xF7A35C]
        HStack(spacing: 6) {
            ForEach(0..<8, id: \.self) { i in
                VStack(spacing: 0) {
                    Circle().fill(Color(hex: colors[i % colors.count])).frame(width: 7, height: 7)
                    Rectangle().fill(Color(hex: 0x5F9A58)).frame(width: 1.5, height: 6)
                }
            }
        }
    }
}

/// A lamp post by the door; it glows in the evening.
private struct Lamp: View {
    let dark: Bool

    var body: some View {
        VStack(spacing: 0) {
            RoundedRectangle(cornerRadius: 2, style: .continuous)
                .fill(Color(hex: dark ? 0xFFD36B : 0xFFF2C6))
                .frame(width: 10, height: 10)
                .shadow(color: dark ? Color(hex: 0xFFC14D).opacity(0.9) : .clear, radius: 6)
            Rectangle().fill(Color(hex: 0x4A4A55)).frame(width: 3, height: 30)
        }
    }
}

/// A cat sitting on the hill, tail curled.
private struct Cat: View {
    let dark: Bool

    var body: some View {
        let fur = Color(hex: dark ? 0x1E1B22 : 0x3B3540)
        ZStack {
            Ellipse().fill(fur).frame(width: 14, height: 13).offset(x: 0, y: 4)
            Circle().fill(fur).frame(width: 10, height: 10).offset(x: 3, y: -5)
            Triangle().fill(fur).frame(width: 4, height: 5).offset(x: 0, y: -11)
            Triangle().fill(fur).frame(width: 4, height: 5).offset(x: 6, y: -11)
            Capsule().fill(fur).frame(width: 12, height: 3).rotationEffect(.degrees(-20)).offset(x: -9, y: 8)
        }
    }
}

private struct Triangle: Shape {
    func path(in r: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: r.midX, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX, y: r.maxY))
        p.closeSubpath()
        return p
    }
}

/// "Good morning" and its friends in the language being learned: the first thing to read on Home.
enum Greeting {
    private static let all: [String: (String, String, String)] = [
        "ar": ("صباح الخير", "مساء الخير", "مساء الخير"),
        "ca": ("Bon dia", "Bona tarda", "Bon vespre"),
        "cs": ("Dobré ráno", "Dobrý den", "Dobrý večer"),
        "da": ("Godmorgen", "God eftermiddag", "Godaften"),
        "de": ("Guten Morgen", "Guten Tag", "Guten Abend"),
        "el": ("Καλημέρα", "Καλησπέρα", "Καλησπέρα"),
        "en": ("Good morning", "Good afternoon", "Good evening"),
        "es": ("Buenos días", "Buenas tardes", "Buenas noches"),
        "fi": ("Hyvää huomenta", "Hyvää päivää", "Hyvää iltaa"),
        "fr": ("Bonjour", "Bonjour", "Bonsoir"),
        "he": ("בוקר טוב", "צהריים טובים", "ערב טוב"),
        "hi": ("नमस्ते", "नमस्ते", "नमस्ते"),
        "hu": ("Jó reggelt", "Jó napot", "Jó estét"),
        "id": ("Selamat pagi", "Selamat siang", "Selamat malam"),
        "it": ("Buongiorno", "Buon pomeriggio", "Buonasera"),
        "ja": ("おはよう", "こんにちは", "こんばんは"),
        "ko": ("안녕하세요", "안녕하세요", "안녕하세요"),
        "nl": ("Goedemorgen", "Goedemiddag", "Goedenavond"),
        "no": ("God morgen", "God dag", "God kveld"),
        "pl": ("Dzień dobry", "Dzień dobry", "Dobry wieczór"),
        "pt": ("Bom dia", "Boa tarde", "Boa noite"),
        "ro": ("Bună dimineața", "Bună ziua", "Bună seara"),
        "ru": ("Доброе утро", "Добрый день", "Добрый вечер"),
        "sv": ("God morgon", "God eftermiddag", "God kväll"),
        "th": ("สวัสดี", "สวัสดี", "สวัสดี"),
        "tr": ("Günaydın", "İyi günler", "İyi akşamlar"),
        "uk": ("Доброго ранку", "Добрий день", "Добрий вечір"),
        "vi": ("Xin chào", "Xin chào", "Xin chào"),
        "yue": ("早晨", "你好", "你好"),
        "zh-CN": ("早上好", "下午好", "晚上好"),
        "zh-TW": ("早安", "午安", "晚上好"),
    ]

    /// nil for a language without one here.
    static func text(_ lang: String, hour: Int) -> String? {
        guard let g = all[lang] ?? all[String(lang.prefix(while: { $0 != "-" }))] else { return nil }
        return switch hour {
        case 5..<12: g.0
        case 12..<18: g.1
        default: g.2
        }
    }

    static func local(hour: Int) -> String {
        switch hour {
        case 5..<12: String(localized: "Good morning")
        case 12..<18: String(localized: "Good afternoon")
        default: String(localized: "Good evening")
        }
    }
}

#Preview("Morning") { HouseScene(lights: [true, false, false], hour: 9).frame(height: 300) }
#Preview("Night, all done") { HouseScene(lights: [true, true, true], hour: 21).frame(height: 300).preferredColorScheme(.dark) }
#Preview("Two weeks, winter") { HouseScene(lights: [true, true], hour: 10, extras: HouseExtras(streak: 15, month: 12)).frame(height: 250) }
#Preview("Autumn evening") { HouseScene(lights: [false, true, true], hour: 19, extras: HouseExtras(streak: 8, month: 10)).frame(height: 250).preferredColorScheme(.dark) }
