import Foundation

/// The extension's settings as the app shows them: which screen each is on, its wording and its
/// control. The same settings as src/ui/settings-schema.js without what an iPhone has no use for
/// (keyboard shortcuts, pointing with a mouse, recording a tab, AnkiConnect). The screens and the
/// search in Settings are both drawn from this list.
enum SettingsPage: String, CaseIterable, Identifiable, Hashable {
    case subtitles, playback, words, lookup, translation, cards

    var id: String { rawValue }

    var title: String {
        switch self {
        case .subtitles: String(localized: "Subtitles")
        case .playback: String(localized: "Playback")
        case .words: String(localized: "Words")
        case .lookup: String(localized: "Looking Up Words")
        case .translation: String(localized: "Translation")
        case .cards: String(localized: "Cards & Anki")
        }
    }
}

struct SettingChoice: Identifiable, Hashable {
    let value: JSONValue
    let title: String
    var id: JSONValue { value }

    init(_ value: String, _ title: String.LocalizationValue) { self.value = .string(value); self.title = String(localized: title) }
    init(number: Double, _ title: String) { value = .number(number); self.title = title }
}

struct SettingItem: Identifiable {
    enum Control {
        case toggle
        /// A setting with two values that is really an on and an off.
        case onOff(on: String, off: String)
        case pick([SettingChoice])
        /// On when this value is in the setting's list.
        case member(String)
        /// Play modes: a screen of their own, each with what it does.
        case playMode
        case percent(ClosedRange<Double>, step: Double, scale: Double = 100)
        case seconds(ClosedRange<Double>, step: Double, zero: String? = nil, signed: Bool = false)
        case pixels(ClosedRange<Double>, step: Double)
        case text(placeholder: String, kind: TextKind = .plain)
        case color
    }
    enum TextKind { case plain, address, secret }

    /// `customMode.x` is one field of the setting `customMode`.
    let key: String
    let title: String
    let help: String?
    let control: Control
    /// More words to find it by.
    let search: String
    /// Settings written together with this one, so every part of Subling agrees.
    let also: [String: JSONValue]
    let shown: (SettingValues) -> Bool
    var id: String { key }

    init(_ key: String, _ title: String.LocalizationValue, _ control: Control = .toggle, help: String.LocalizationValue? = nil,
         search: String = "", also: [String: JSONValue] = [:], if shown: @escaping (SettingValues) -> Bool = { _ in true }) {
        self.key = key
        self.title = String(localized: title)
        self.help = help.map { String(localized: $0) }
        self.control = control
        self.search = search
        self.also = also
        self.shown = shown
    }

    func matches(_ q: String) -> Bool {
        [title, help ?? "", search].contains { $0.range(of: q, options: [.caseInsensitive, .diacriticInsensitive]) != nil }
    }
}

struct SettingGroup: Identifiable {
    let id: String
    let title: String?
    let footer: String?
    let items: [SettingItem]

    init(_ id: String, _ title: String.LocalizationValue? = nil, footer: String.LocalizationValue? = nil, items: [SettingItem]) {
        self.id = id
        self.title = title.map { String(localized: $0) }
        self.footer = footer.map { String(localized: $0) }
        self.items = items
    }
}

/// The settings in force: what is stored, over the defaults.
struct SettingValues {
    let stored: [String: JSONValue]
    let defaults: [String: JSONValue]

    subscript(key: String) -> JSONValue {
        let path = key.split(separator: ".", maxSplits: 1).map(String.init)
        func find(_ from: [String: JSONValue]) -> JSONValue? {
            guard let v = from[path[0]] else { return nil }
            return path.count > 1 ? v[path[1]] : v
        }
        return find(stored) ?? find(defaults) ?? .null
    }

    func bool(_ key: String) -> Bool { self[key].boolValue ?? false }
    func string(_ key: String) -> String { self[key].stringValue ?? "" }
    func number(_ key: String) -> Double { self[key].doubleValue ?? 0 }
}

/// One entry of settings.madeFixes: { lang: { 'twitch:<channel>' | '*': { heard: right } } }.
struct WordFix: Identifiable, Equatable {
    let lang: String
    let key: String
    let heard: String
    let right: String
    var id: String { "\(lang)|\(key)|\(heard)" }
    var place: String { key == "*" ? String(localized: "Everywhere") : key.split(separator: ":", maxSplits: 1).last.map(String.init) ?? key }

    static func all(_ v: JSONValue) -> [WordFix] {
        (v.objectValue ?? [:]).flatMap { lang, places in
            (places.objectValue ?? [:]).flatMap { key, words in
                (words.objectValue ?? [:]).compactMap { heard, right in right.stringValue.map { WordFix(lang: lang, key: key, heard: heard, right: $0) } }
            }
        }.sorted { ($0.lang, $0.heard.lowercased(), $0.key) < ($1.lang, $1.heard.lowercased(), $1.key) }
    }

    /// The setting without it, and without the empty lists it leaves.
    static func remove(_ f: WordFix, from v: JSONValue) -> JSONValue {
        var all = v.objectValue ?? [:]
        var places = all[f.lang]?.objectValue ?? [:]
        var words = places[f.key]?.objectValue ?? [:]
        words[f.heard] = nil
        places[f.key] = words.isEmpty ? nil : .object(words)
        all[f.lang] = places.isEmpty ? nil : .object(places)
        return .object(all)
    }
}

extension SettingsPage {
    /// Apple's recognizer for long sound came with iOS 26.
    private static var hears: Bool { if #available(iOS 26, *) { true } else { false } }
    private static let readingLanguages: Set<String> = ["ja", "zh-CN", "zh-TW", "yue"]

    var groups: [SettingGroup] {
        switch self {
        case .subtitles: Self.subtitlesGroups
        case .playback: Self.playbackGroups
        case .words: Self.wordsGroups
        case .lookup: Self.lookupGroups
        case .translation: Self.translationGroups
        case .cards: Self.cardsGroups
        }
    }

    private static let subtitlesGroups: [SettingGroup] = [
        SettingGroup("show", footer: "Pick subtitle tracks, or import a file, with Subling’s button on the video.", items: [
            SettingItem("subsEnabled", "Show Subtitles"),
            SettingItem("hideNativeSubs", "Hide the Site’s Subtitles"),
            SettingItem("stripBrackets", "Remove Bracketed Text", help: "[music], (laughs), ♪", search: "sounds noises"),
            SettingItem("hideTarget", "Hide the Original Line", search: "learning language"),
        ]),
        // What isn't here means nothing on an iPhone: what listens, the delay, voices, and how lines look
        // while they are being said (here they are ready before that).
        SettingGroup("made", "Subtitles Made From the Sound", footer: "For videos without subtitles, like most Twitch streams. The iPhone listens by itself and sends no sound out. It loads the stream’s sound a second time: about 90 MB an hour.", items: [
            SettingItem("madeSites", "Start by Themselves on Twitch", .member("m.twitch.tv"), search: "live auto generate captions transcribe speech always", if: { _ in hears }),
            SettingItem("madeAutoLang", "Follow the Stream’s Language", help: "A stream in another language you learn is heard and looked up in that language", search: "twitch captions switch", if: { _ in hears }),
            SettingItem("madeHints", "Expect the Stream’s Words", help: "The channel, the game and what chat writes, so names come out right", search: "twitch captions hints recognition", if: { _ in hears }),
        ]),
        SettingGroup("translation", "Translation Line", items: [
            // (hideSecondary is the older switch for the same thing.)
            SettingItem("translationMode", "Translation", .pick([SettingChoice("show", "Show"), SettingChoice("blur", "Blur Until Tapped"), SettingChoice("hide", "Hide")]),
                        also: ["hideSecondary": .bool(false)]),
        ]),
        SettingGroup("readings", "Readings", items: [
            SettingItem("showReadings", "Readings Above Words", help: "Furigana and pinyin", search: "japanese chinese", if: { readingLanguages.contains($0.string("targetLang")) }),
            SettingItem("showRomanization", "Romanization Line", search: "latin letters romaji"),
        ]),
        SettingGroup("size", "Size and Position", items: [
            SettingItem("subtitleScale", "Text Size", .percent(0.5...2.5, step: 0.05), search: "font"),
            SettingItem("secondaryScale", "Translation Size", .percent(0.5...1.5, step: 0.05), search: "font"),
            SettingItem("subtitleBottom", "Height on the Video", .percent(1...90, step: 1, scale: 1), search: "position distance bottom"),
            SettingItem("subShade", "Shade Behind Text", search: "background"),
            SettingItem("subShadeOpacity", "Shade Strength", .percent(0.1...1, step: 0.02), search: "background opacity", if: { $0.bool("subShade") }),
        ]),
        SettingGroup("timing", "Timing", footer: "Use these when the subtitles come too early or too late.", items: [
            SettingItem("subtitleDelay", "Both Lines", .seconds(-30...30, step: 0.1, signed: true), search: "delay offset sync timing"),
            SettingItem("secondaryDelay", "Translation Only", .seconds(-30...30, step: 0.1, signed: true), search: "delay offset sync timing"),
        ]),
        SettingGroup("controls", "Controls on the Video", footer: "The bar has buttons for subtitles, translation, cards and these settings.", items: [
            SettingItem("toolbar", "Bar on the Video", .pick([SettingChoice("top", "Top"), SettingChoice("folded", "Folded"), SettingChoice("hidden", "Off")]), search: "toolbar"),
            SettingItem("cornerButton", "Button in the Corner", if: { $0.string("toolbar") == "hidden" }),
        ]),
    ]

    private static let playbackGroups: [SettingGroup] = [
        SettingGroup("mode", footer: "You can also change the mode on a video, with Subling’s button.", items: [
            SettingItem("playMode", "Play Mode", .playMode, search: "pause auto-pause stop listen read"),
        ]),
        SettingGroup("custom", "Custom Mode", items: {
            let custom: (SettingValues) -> Bool = { $0.string("playMode") == "custom" }
            return [
                SettingItem("customMode.pauseBefore", "Stop Before Each Line", if: custom),
                SettingItem("customMode.beforeShow", "While Stopped, Show", .pick([SettingChoice("target", "The Line"), SettingChoice("secondary", "Translation")]),
                            if: { custom($0) && $0.bool("customMode.pauseBefore") }),
                SettingItem("customMode.pauseAfter", "Stop After Each Line", if: custom),
                SettingItem("customMode.hidePlaying", "Hide While Playing", if: custom),
                SettingItem("customMode.showOnPause", "Show Only While Paused", if: custom),
                SettingItem("customMode.onlyI1", "Only Lines With One New Word", if: custom),
                SettingItem("customMode.onlyNew", "Stop Only at New Words", if: custom),
            ]
        }()),
        SettingGroup("pacing", "Pacing", footer: "Play modes pause the video. With a time set, it goes on by itself.", items: [
            SettingItem("skipSilence", "Parts Without Speech", .pick([
                SettingChoice("off", "Normal Speed"), SettingChoice("2", "2×"), SettingChoice("4", "4×"), SettingChoice("6", "6×"), SettingChoice("8", "8×"), SettingChoice("jump", "Skip"),
            ]), search: "silence speed dialogue"),
            SettingItem("unpauseAfter", "Go On After", .seconds(0...60, step: 1, zero: String(localized: "Stay Paused")), search: "unpause resume"),
        ]),
        SettingGroup("repeat", "Repeating a Line", items: [
            SettingItem("loopGap", "Pause Between Loops", .seconds(0...5, step: 0.5, zero: String(localized: "None")), search: "loop repeat"),
            SettingItem("slowRate", "Slower Replay", .pick([0.5, 0.6, 0.7, 0.8, 0.9].map { SettingChoice(number: $0, $0.formatted(.percent)) }), search: "speed dictation"),
        ]),
        SettingGroup("end", footer: "Minutes watched, words looked up and cards made, with the words to practise.", items: [
            SettingItem("videoRecap", "Recap After a Video", search: "summary end"),
        ]),
        SettingGroup("light", footer: "Translates only the line on screen, and leaves out readings and the colours on web pages.", items: [
            SettingItem("renderMode", "Do Less in the Background", .onOff(on: "light", off: "full"), search: "battery data slow light mode"),
        ]),
    ]

    private static let wordsGroups: [SettingGroup] = [
        SettingGroup("colour", footer: "New and learning words stand out in the subtitles. Known words look like the rest.", items: [
            SettingItem("colorWords", "Colour Words", search: "color highlight"),
            SettingItem("highlightStyle", "Style", .pick([SettingChoice("underline", "Underline"), SettingChoice("text", "Text Colour"), SettingChoice("background", "Background")]),
                        search: "color highlight", if: { $0.bool("colorWords") }),
            SettingItem("colorNew", "New Words", .color, search: "color", if: { $0.bool("colorWords") }),
            SettingItem("colorLearning", "Learning Words", .color, search: "color", if: { $0.bool("colorWords") }),
        ]),
        SettingGroup("glosses", "Word Translations", footer: "A short meaning next to each word in the subtitles.", items: [
            SettingItem("wordGlosses", "Show For", .pick([SettingChoice("none", "Off"), SettingChoice("unknown", "Unknown Words"), SettingChoice("all", "All Words")]), search: "gloss word translations meaning"),
            SettingItem("glossPosition", "Position", .pick([SettingChoice("below", "Under the Word"), SettingChoice("above", "Above")]), search: "gloss word translations", if: { $0.string("wordGlosses") != "none" }),
        ]),
        SettingGroup("gender", footer: "Where the dictionary knows it, in languages like German, French and Spanish.", items: [
            SettingItem("genderColors", "Colour Nouns by Gender", .onOff(on: "color", off: "none"), search: "color masculine feminine neuter"),
        ]),
        SettingGroup("families", footer: "Mark one form of a word known, and its other forms are known too.", items: [
            SettingItem("wordFamilies", "Word Forms Share a Status", search: "lemma base form family inflection conjugation"),
        ]),
        SettingGroup("pages", items: [
            SettingItem("showComprehension", "Show How Much I Understand", help: "The share of a video’s words you know", search: "comprehension percent"),
            SettingItem("pageHighlight", "Colour Words on Web Pages", search: "color highlight"),
        ]),
    ]

    private static let lookupGroups: [SettingGroup] = [
        SettingGroup("pause", items: [
            SettingItem("pauseOnLookup", "Pause the Video"),
            SettingItem("resumeAfterLookup", "Play Again After", help: "When you close the word’s card", if: { $0.bool("pauseOnLookup") }),
        ]),
        SettingGroup("auto", items: [
            SettingItem("autoLookupOnPause", "Look Up When I Pause", help: "Opens the first word you don’t know"),
            SettingItem("ttsOnLookup", "Say the Word", search: "sound speech pronounce audio"),
        ]),
        SettingGroup("dictionaries", "Dictionaries", items: [
            SettingItem("dictWiktionary", "Wiktionary"),
            SettingItem("dictJisho", "Jisho", help: "Readings and JLPT level", search: "japanese", if: { $0.string("targetLang") == "ja" }),
            SettingItem("slang", "Slang and Gaming Words", help: "What they mean where a dictionary doesn’t say", search: "twitch chat"),
            SettingItem("externalLinks", "Links to Other Dictionaries"),
        ]),
        SettingGroup("examples", "Example Sentences", items: [
            SettingItem("exTatoeba", "Tatoeba"),
            SettingItem("exGoogle", "Google"),
        ]),
    ]

    private static let translationGroups: [SettingGroup] = [
        SettingGroup("source", footer: "Many videos come with subtitles in your language. Otherwise the lines are translated by the service below.", items: [
            SettingItem("translationSource", "Source", .pick([SettingChoice("auto", "Site, Then Service"), SettingChoice("track", "Site Only"), SettingChoice("machine", "Service Only")]), search: "machine track comes from"),
        ]),
        SettingGroup("service", "Service", footer: "Keys stay on this iPhone. They are never synced or saved in a backup.", items: [
            SettingItem("translator", "Translate With", .pick([
                SettingChoice("google", "Google Translate"), SettingChoice("deepl", "DeepL"), SettingChoice("libre", "LibreTranslate"), SettingChoice("mymemory", "MyMemory"),
            ]), search: "translator"),
            SettingItem("deeplKey", "DeepL Key", .text(placeholder: String(localized: "Required"), kind: .secret), help: "A free key covers 500,000 characters a month", if: { $0.string("translator") == "deepl" }),
            SettingItem("libreUrl", "Server Address", .text(placeholder: "https://libretranslate.example.com", kind: .address), search: "libretranslate", if: { $0.string("translator") == "libre" }),
            SettingItem("libreKey", "Server Key", .text(placeholder: String(localized: "If needed"), kind: .secret), search: "libretranslate", if: { $0.string("translator") == "libre" }),
        ]),
    ]

    private static let cardsGroups: [SettingGroup] = [
        SettingGroup("making", "New Cards", items: [
            SettingItem("markLearningOnAdd", "Mark the Word Learning"),
            SettingItem("ankiScreenshot", "Picture From the Video", search: "screenshot image"),
            SettingItem("ankiImageWidth", "Picture Width", .pixels(240...1920, step: 80), search: "screenshot image size", if: { $0.bool("ankiScreenshot") }),
            SettingItem("ankiWordAudio", "Spoken Word", search: "audio sound pronunciation"),
        ]),
        SettingGroup("anki", "Anki", footer: "Your cards are always in Cards too. Anki cards wait in sync until your computer, with Anki open, adds them.", items: {
            let on: (SettingValues) -> Bool = { $0.string("ankiUse") != "off" }
            return [
                SettingItem("ankiUse", "Send Cards to Anki", .pick([SettingChoice("auto", "If Anki Is Set Up"), SettingChoice("on", "Always"), SettingChoice("off", "Never")])),
                SettingItem("ankiDeck", "Default Deck", .text(placeholder: "Subling"), if: on),
                SettingItem("ankiTags", "Tags", .text(placeholder: "subling"), if: on),
                SettingItem("ankiWordCard", "Also Make a Word Card", help: "The word on the front, its meaning on the back", if: on),
                SettingItem("ankiAllowDuplicates", "Allow Duplicates", if: on),
            ]
        }()),
    ]
}
