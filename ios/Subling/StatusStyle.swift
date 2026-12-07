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

    /// The same meaning the colours have on the subtitles: blue new, orange learning.
    var color: Color {
        switch self {
        case .new: .blue
        case .learning: .orange
        case .known: .green
        case .ignored: .gray
        }
    }

    var symbol: String {
        switch self {
        case .new: "circle.dashed"
        case .learning: "circle.lefthalf.filled"
        case .known: "checkmark.circle.fill"
        case .ignored: "eye.slash.circle.fill"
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
