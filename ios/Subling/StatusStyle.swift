import SwiftUI

extension WordStatus {
    var title: LocalizedStringKey {
        switch self {
        case .new: "New"
        case .learning: "Learning"
        case .known: "Known"
        case .ignored: "Ignored"
        }
    }

    var titleString: String {
        switch self {
        case .new: String(localized: "New")
        case .learning: String(localized: "Learning")
        case .known: String(localized: "Known")
        case .ignored: String(localized: "Ignored")
        }
    }

    /// The colours the extension gives words on subtitles: blue new, amber learning, green known.
    var color: Color {
        switch self {
        case .new: Color(red: 0x4e / 255, green: 0xa1 / 255, blue: 0xff / 255)
        case .learning: Color(red: 0xff / 255, green: 0xb0 / 255, blue: 0x2e / 255)
        case .known: Color(red: 0x30 / 255, green: 0xd1 / 255, blue: 0x58 / 255)
        case .ignored: .gray
        }
    }

    /// Text on a filled status colour (amber is too light for white text).
    var onColor: Color { self == .learning ? Color.black.opacity(0.82) : .white }

    var symbol: String {
        switch self {
        case .new: "circle.dashed"
        case .learning: "circle.lefthalf.filled"
        case .known: "checkmark.circle.fill"
        case .ignored: "eye.slash.circle.fill"
        }
    }

    /// The same for a menu or a swipe button, where the filled ones are too heavy.
    var actionSymbol: String {
        switch self {
        case .new: "arrow.uturn.backward"
        case .learning: "circle.lefthalf.filled"
        case .known: "checkmark"
        case .ignored: "eye.slash"
        }
    }

    /// Verb for buttons ("Mark as Known").
    var action: LocalizedStringKey {
        switch self {
        case .new: "Set Back to New"
        case .learning: "Learning"
        case .known: "Known"
        case .ignored: "Ignore"
        }
    }
}
