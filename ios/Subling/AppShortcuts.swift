import AppIntents

/// "Learn five words with Subling": today's new words, from Siri, Spotlight or the Shortcuts app.
struct LearnWordsIntent: AppIntent {
    static let title: LocalizedStringResource = "Learn New Words"
    static let description = IntentDescription("Opens Subling to today’s few new words.")
    static let openAppWhenRun = true

    @MainActor
    func perform() async throws -> some IntentResult {
        AppRouter.current?.show(.newWords)
        return .result()
    }
}

/// "Review my cards in Subling": the cards that are due.
struct ReviewCardsIntent: AppIntent {
    static let title: LocalizedStringResource = "Review My Cards"
    static let description = IntentDescription("Opens Subling to the cards that are due.")
    static let openAppWhenRun = true

    @MainActor
    func perform() async throws -> some IntentResult {
        AppRouter.current?.show(.study)
        return .result()
    }
}

struct SublingShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: LearnWordsIntent(), phrases: [
            "Learn five words with \(.applicationName)",
            "Learn new words with \(.applicationName)",
            "Learn words in \(.applicationName)",
        ], shortTitle: "Learn 5 Words", systemImageName: "leaf")
        AppShortcut(intent: ReviewCardsIntent(), phrases: [
            "Review my cards in \(.applicationName)",
            "Review cards with \(.applicationName)",
            "Study my \(.applicationName) cards",
        ], shortTitle: "Review My Cards", systemImageName: "rectangle.stack")
    }
}
