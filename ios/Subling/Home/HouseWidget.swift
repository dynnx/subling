import Foundation
import WidgetKit

/// Keeps the Home Screen and Lock Screen widgets in step with Today: the house's windows, the streak
/// and a word of the day (one of your own cards, with its meaning). Written only when something
/// changed, so the widgets aren't asked to redraw for nothing.
@MainActor
enum HouseWidget {
    /// The windows as the widget last had them, for Today's house while its first load is on its way.
    static var lastLights: [Bool]? {
        guard let s = HouseVault.load(), s.day == Day.key(.now), !s.lights.isEmpty else { return nil }
        return s.lights
    }

    private static var wordCache: (key: String, word: String, meaning: String)?

    static func update(model: AppModel, home: HomeModel) {
        guard !model.isDemo, home.phase == .ready else { return }
        let lang = model.targetLang
        let day = Day.key(.now)
        let (word, meaning) = wordOfTheDay(lang: lang, day: day)
        let snapshot = HouseSnapshot(day: day, lights: home.plan(model).lights, streak: home.streak, extras: HouseExtras.enabled,
                                     lang: lang, word: word, meaning: meaning)
        guard HouseVault.save(snapshot) else { return }
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// A card of this language picked by the day: the same all day, another tomorrow.
    private static func wordOfTheDay(lang: String, day: String) -> (String, String) {
        let key = "\(lang)|\(day)"
        if let c = wordCache, c.key == key, !c.word.isEmpty { return (c.word, c.meaning) }
        var pairs: [(String, String)] = []
        if let deck = SublingRuntime.shared.store.value("local", "deck")?.objectValue {
            for id in deck.keys.sorted() {
                guard let c = deck[id], c["deleted"]?.boolValue != true, c["lang"]?.stringValue == lang,
                      let w = c["word"]?.stringValue, !w.isEmpty, w.count <= 24,
                      let m = c["wordTranslation"]?.stringValue, !m.isEmpty else { continue }
                pairs.append((w, m))
            }
        }
        guard !pairs.isEmpty else { return ("", "") }
        // A steady number for the day ("2026-12-17" → 20261217), spread over the cards.
        let n = Int(day.filter(\.isNumber)) ?? 0
        let pick = pairs[(n &* 7919) % pairs.count]
        wordCache = (key, pick.0, pick.1)
        return pick
    }
}
