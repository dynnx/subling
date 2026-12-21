import UIKit

/// Sample words for screenshots (`-demo`). Never written to disk or synced.
enum DemoData {
    /// The word level graph (Words → Your Level) in sample data: the same bands as `words.levelBands`.
    static let levelBands: [LevelBand] = [
        LevelBand(level: 1, from: 1, to: 250, total: 250, known: 212, learning: 14),
        LevelBand(level: 2, from: 251, to: 1000, total: 750, known: 402, learning: 61),
        LevelBand(level: 3, from: 1001, to: 2500, total: 1500, known: 388, learning: 97),
        LevelBand(level: 4, from: 2501, to: 5000, total: 2500, known: 171, learning: 64),
        LevelBand(level: 5, from: 5001, to: 10000, total: 5000, known: 42, learning: 19),
    ]
    /// Words the old level check marked known, to unmark (sample data).
    static let levelUndo = 120

    // MARK: Home

    static let cards = HomeModel.Cards(fresh: 7, learning: 3, review: 8, due: 18, total: 64, nextDue: nil)

    /// Translations for the sample words and lines, without asking a translator.
    static let meanings = [
        "madrugada": "early morning", "aprovechar": "to make the most of", "ojalá": "hopefully", "rodilla": "knee",
        "bueno": "well, good", "pues": "well, so", "entonces": "then", "hacer": "to do", "vale": "okay", "gato": "cat", "todavía": "still, yet", "cuchara": "spoon",
        "Bueno, ya veremos.": "Well, we’ll see.", "Pues no sé qué decirte.": "Well, I don’t know what to tell you.",
        "Entonces, ¿qué hacemos ahora?": "So what do we do now?", "¿Qué vas a hacer hoy?": "What are you going to do today?",
        "Vale, nos vemos mañana.": "Okay, see you tomorrow.", "El gato duerme en el sofá.": "The cat sleeps on the sofa.",
        "Todavía no lo sé.": "I don’t know yet.", "Pásame la cuchara, por favor.": "Pass me the spoon, please.",
    ]

    /// Cards to review in the sample data.
    static let studyCards: [StudyCard] = [
        ("aprovechar", "Si quieres, lo aprovechamos esta tarde. Hay que aprovechar el buen tiempo.", "to make the most of", "If you like, let’s do it this afternoon. We should make the most of the good weather."),
        ("madrugada", "Llegamos de madrugada.", "early morning", "We arrived in the early morning."),
        ("rodilla", "Me duele la rodilla.", "knee", "My knee hurts."),
        ("ojalá", "Ojalá tuviera más tiempo para cocinar.", "hopefully, I wish", "I wish I had more time to cook."),
    ].compactMap { w in
        StudyCard(.object(["id": .string("demo-" + w.0), "lang": .string("es"), "word": .string(w.0), "sentence": .string(w.1), "wordTranslation": .string(w.2), "sentenceTranslation": .string(w.3)]))
    }

    static func studyPicture(_ id: String) -> String? { id == "demo-rodilla" ? nil : picture(id == "demo-aprovechar" ? 0.58 : 0.08) }

    static var lookups: [HomeModel.Lookup] {
        let lines = [("madrugada", "Llegamos de madrugada."), ("aprovechar", "Hay que aprovechar el buen tiempo."), ("ojalá", "Ojalá tuviera más tiempo para cocinar."), ("rodilla", "Me duele la rodilla.")]
        return lines.enumerated().map { i, l in
            HomeModel.Lookup(word: l.0, lang: "es", sentence: l.1, title: "Un día en Madrid", date: .now.addingTimeInterval(-Double(i) * 30_000 - 600))
        }
    }

    /// A picture for a video that doesn't exist: a sky, a sun and some hills in its own colour.
    static func picture(_ hue: CGFloat) -> String {
        let size = CGSize(width: 480, height: 270)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let img = UIGraphicsImageRenderer(size: size, format: format).image { c in
            func color(_ h: CGFloat, _ s: CGFloat, _ b: CGFloat) -> UIColor { UIColor(hue: h.truncatingRemainder(dividingBy: 1), saturation: s, brightness: b, alpha: 1) }
            let sky = CGGradient(colorsSpace: nil, colors: [color(hue, 0.55, 0.62).cgColor, color(hue + 0.08, 0.35, 0.97).cgColor] as CFArray, locations: nil)!
            c.cgContext.drawLinearGradient(sky, start: .zero, end: CGPoint(x: 0, y: 270), options: [])
            UIColor(white: 1, alpha: 0.85).setFill()
            c.cgContext.fillEllipse(in: CGRect(x: 330, y: 50, width: 56, height: 56))
            for (i, y) in [CGFloat(170), 205].enumerated() {
                color(hue + 0.02, 0.6, i == 0 ? 0.45 : 0.28).setFill()
                let p = UIBezierPath()
                p.move(to: CGPoint(x: 0, y: 270))
                p.addLine(to: CGPoint(x: 0, y: y))
                p.addCurve(to: CGPoint(x: 480, y: y - 10), controlPoint1: CGPoint(x: 140, y: y - 90 + CGFloat(i) * 120), controlPoint2: CGPoint(x: 320, y: y + 90 - CGFloat(i) * 130))
                p.addLine(to: CGPoint(x: 480, y: 270))
                p.fill()
            }
        }
        return "data:image/jpeg;base64," + (img.jpegData(compressionQuality: 0.8) ?? Data()).base64EncodedString()
    }

    @MainActor
    static func fill(_ home: HomeModel) {
        // Busier towards today, with quiet days: the same every time, so screenshots compare.
        var days: [String: HomeModel.Counts] = [:]
        let pattern = [18, 22, 0, 15, 31, 9, 24, 16, 0, 27, 12, 19, 35, 8]
        for (i, date) in Day.last(200).reversed().enumerated() {
            var c = HomeModel.Counts()
            let m = i == 0 ? 9 : i < 6 ? [0, 21, 16, 7, 18, 25][i] : i > 120 && i % 3 != 0 ? 0 : pattern[i % pattern.count]
            c.watch = Double(m * 60)
            if m > 0 {
                c.lookups = m / 2; c.cards = m / 6; c.known = m / 5; c.reviews = m / 2; c.lines = m * 9
            }
            days[Day.key(date)] = c
        }
        func recent(_ id: String, _ title: String, _ site: String, _ time: Double, _ duration: Double, _ known: Int, _ hue: CGFloat) -> HomeModel.Recent {
            HomeModel.Recent(key: id, url: URL(string: "https://www.youtube.com/watch?v=\(id)")!, title: title, site: site, lang: "es", time: time, duration: duration, known: known, thumb: picture(hue))
        }
        home.fill(days: days, streak: 8, best: 23, recents: [
            recent("demo-street1", "Un día en Madrid — paseo por el centro", "youtube", 402, 1124, 88, 0.58),
            recent("demo-cocina2", "Cocina española fácil: tortilla de patatas", "youtube", 318, 640, 91, 0.08),
            recent("demo-casa3", "La casa de los sueños · E3", "netflix", 1261, 2890, 74, 0.78),
            recent("demo-viaje4", "Viajar por Andalucía en tren", "youtube", 95, 905, 82, 0.42),
        ], cards: cards, lookups: lookups)
    }

    static func document() -> SyncDocument {
        var d = SyncDocument()
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let minute: Int64 = 60_000
        func add(_ lang: String, _ list: [(String, Int)], spacing: Int64) {
            for (i, (w, s)) in list.enumerated() {
                // Known words spread over the last weeks, so Home's chart has something to draw.
                let ago = s == 2 ? Int64(i - (list.firstIndex { $0.1 == 2 } ?? 0)) * 41 * 60 * minute : Int64(i) * spacing
                d.setStatus(s, of: w, in: lang, at: now - ago - 3 * minute)
            }
        }
        add("es", [
            ("madrugada", 1), ("aprovechar", 1), ("desarrollar", 1), ("sin embargo", 1), ("acaso", 1), ("echar de menos", 1),
            ("ojalá", 1), ("quizás", 1), ("alcanzar", 1), ("rodilla", 1), ("despistado", 1), ("enterarse", 1),
            ("perro", 2), ("cocina", 2), ("hablar", 2), ("tiempo", 2), ("ciudad", 2), ("verdad", 2), ("siempre", 2),
            ("trabajo", 2), ("ahora", 2), ("noche", 2), ("libro", 2), ("pequeño", 2), ("mañana", 2), ("ventana", 2),
            ("también", 2), ("luego", 2), ("después", 2), ("gente", 2), ("calle", 2), ("dinero", 2), ("mundo", 2),
            ("lucía", 3), ("madrid", 3), ("pablo", 3), ("gato", 0), ("cuchara", 0),
        ], spacing: 47 * minute)
        add("ja", [
            ("勉強", 1), ("気持ち", 1), ("大丈夫", 1), ("やっぱり", 1), ("約束", 1),
            ("食べる", 2), ("学校", 2), ("先生", 2), ("友達", 2), ("時間", 2), ("今日", 2), ("映画", 2), ("天気", 2),
            ("田中", 3),
        ], spacing: 5 * 60 * minute)
        add("fr", [("d'ailleurs", 1), ("bouquin", 1), ("bonjour", 2), ("maison", 2), ("toujours", 2)], spacing: 26 * 60 * minute)
        d.settings = [
            "_ts": .number(Double(now - 86_400_000)),
            "targetLang": .string("es"),
            "nativeLang": .string("en"),
            "ankiDeck": .string("Subling"),
            "ankiDeckByLang": .object(["es": .string("Spanish::Mining"), "ja": .string("日本語::Sentences")]),
        ]
        d.cards = [
            .object(["id": .string("demo1"), "ts": .number(Double(now - 3_600_000)), "from": .string("iphone"), "note": .object([:])]),
            .object(["id": .string("demo2"), "ts": .number(Double(now - 1_800_000)), "from": .string("iphone"), "note": .object([:])]),
        ]
        let pictures = ["https://www.youtube.com/watch?v=demo-street1": picture(0.58), "https://www.youtube.com/watch?v=demo-cocina2": picture(0.08), "https://www.netflix.com/watch/81234567": picture(0.78)]
        func mark(_ id: String, _ url: String, _ title: String, _ site: String, _ time: Double, _ text: String, _ tr: String, _ lang: String, ago: Int64) {
            d.bookmarks[id] = .object([
                "id": .string(id), "ts": .number(Double(now - ago * minute)), "key": .string(VideoKey.of(url)), "url": .string(url),
                "title": .string(title), "site": .string(site), "time": .number(time), "end": .number(time + 3),
                "text": .string(text), "translation": .string(tr), "lang": .string(lang),
                "thumb": .string(pictures[url] ?? ""),
            ])
        }
        let v1 = "https://www.youtube.com/watch?v=demo-street1"
        mark("b1", v1, "Un día en Madrid — paseo por el centro", "youtube", 83.2, "¿Dónde está la biblioteca?", "Where is the library?", "es", ago: 12)
        mark("b2", v1, "Un día en Madrid — paseo por el centro", "youtube", 141.6, "Echo de menos los domingos en casa de mi abuela.", "I miss Sundays at my grandmother's house.", "es", ago: 9)
        mark("b3", v1, "Un día en Madrid — paseo por el centro", "youtube", 402.0, "Si quieres, lo aprovechamos esta tarde.", "If you like, we can make the most of it this afternoon.", "es", ago: 5)
        let v2 = "https://www.youtube.com/watch?v=demo-cocina2"
        mark("b4", v2, "Cocina española fácil: tortilla de patatas", "youtube", 37.5, "Ojalá tuviera más tiempo para cocinar.", "I wish I had more time to cook.", "es", ago: 60 * 26)
        mark("b5", "https://www.netflix.com/watch/81234567", "La casa de los sueños · E3", "netflix", 1261.0, "Sin embargo, nadie se dio cuenta.", "However, nobody noticed.", "es", ago: 60 * 50)
        mark("b6", "https://www3.nhk.or.jp/news/easy/k10014.html", "NHK News Web Easy", "", 12.0, "今日は天気がいいですね。", "The weather is nice today, isn't it?", "ja", ago: 60 * 72)
        d.bookmarks["gone"] = Bookmark.tombstone(id: "gone", ts: now - 10 * minute)
        d.updated = now
        return d
    }
}
