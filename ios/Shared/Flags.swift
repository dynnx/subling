import Foundation

/// The flag shown for a language, as in the extension's language picker (SL.flagFor in
/// src/shared/flags.js): a regional-indicator emoji from the country most people associate with it.
/// Languages without one country (Esperanto, Latin, Basque, …) show their code instead.
enum Flags {
    static let country: [String: String] = [
        "af": "ZA", "sq": "AL", "am": "ET", "ar": "SA", "hy": "AM", "as": "IN", "az": "AZ",
        "be": "BY", "bn": "BD", "bs": "BA", "bg": "BG", "ceb": "PH", "zh-CN": "CN", "zh-TW": "TW",
        "yue": "HK", "hr": "HR", "cs": "CZ", "da": "DK", "nl": "NL", "en": "US", "et": "EE",
        "fil": "PH", "fi": "FI", "fr": "FR", "ka": "GE", "de": "DE", "el": "GR",
        "gu": "IN", "ht": "HT", "ha": "NG", "he": "IL", "hi": "IN", "hu": "HU",
        "is": "IS", "ig": "NG", "id": "ID", "ga": "IE", "it": "IT", "ja": "JP", "jv": "ID",
        "kn": "IN", "kk": "KZ", "km": "KH", "rw": "RW", "ko": "KR", "ky": "KG", "lo": "LA",
        "lv": "LV", "lt": "LT", "lb": "LU", "mk": "MK", "mg": "MG", "ms": "MY", "ml": "IN",
        "mt": "MT", "mi": "NZ", "mr": "IN", "mn": "MN", "my": "MM", "ne": "NP", "no": "NO",
        "ny": "MW", "or": "IN", "ps": "AF", "fa": "IR", "pl": "PL", "pt": "BR", "pa": "IN",
        "ro": "RO", "ru": "RU", "sm": "WS", "sr": "RS", "st": "LS", "sn": "ZW", "sd": "PK",
        "si": "LK", "sk": "SK", "sl": "SI", "so": "SO", "es": "ES", "su": "ID", "sw": "KE",
        "sv": "SE", "tl": "PH", "tg": "TJ", "ta": "IN", "te": "IN", "th": "TH", "ti": "ER",
        "tr": "TR", "tt": "RU", "tk": "TM", "ug": "CN", "uk": "UA", "ur": "PK", "uz": "UZ", "vi": "VN", "xh": "ZA",
        "yo": "NG", "zu": "ZA",
    ]

    /// Flags that are not a country code (Wales, Scotland).
    static let special: [String: String] = [
        "cy": "\u{1F3F4}\u{E0067}\u{E0062}\u{E0077}\u{E006C}\u{E0073}\u{E007F}",
        "gd": "\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}",
    ]

    static func emoji(for lang: String) -> String? {
        if let s = special[lang] { return s }
        let cc = country[lang] ?? country[String(lang.split(separator: "-").first ?? "")]
        guard let cc, cc.count == 2 else { return nil }
        var out = ""
        for u in cc.uppercased().unicodeScalars {
            guard let s = Unicode.Scalar(0x1F1E6 + u.value - 65) else { return nil }
            out.unicodeScalars.append(s)
        }
        return out
    }

    /// Two-letter badge text when there is no flag ("EO", "LA").
    static func code(for lang: String) -> String {
        String(lang.split(separator: "-").first ?? Substring(lang)).prefix(3).uppercased()
    }
}
