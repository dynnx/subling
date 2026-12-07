import Foundation

/// Sample words for screenshots (`-demo`). Never written to disk or synced.
enum DemoData {
    static func document() -> SyncDocument {
        var d = SyncDocument()
        let now = SyncMerge.now()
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
        d.updated = now
        return d
    }
}
