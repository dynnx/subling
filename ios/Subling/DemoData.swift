import Foundation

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

    static func document() -> SyncDocument {
        var d = SyncDocument()
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let minute: Int64 = 60_000
        func add(_ lang: String, _ list: [(String, Int)], spacing: Int64) {
            for (i, (w, s)) in list.enumerated() {
                d.setStatus(s, of: w, in: lang, at: now - Int64(i) * spacing - 3 * minute)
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
        func mark(_ id: String, _ url: String, _ title: String, _ site: String, _ time: Double, _ text: String, _ tr: String, _ lang: String, ago: Int64) {
            d.bookmarks[id] = .object([
                "id": .string(id), "ts": .number(Double(now - ago * minute)), "key": .string(VideoKey.of(url)), "url": .string(url),
                "title": .string(title), "site": .string(site), "time": .number(time), "end": .number(time + 3),
                "text": .string(text), "translation": .string(tr), "lang": .string(lang),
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
