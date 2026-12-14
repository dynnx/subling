import SwiftUI

/// A word met often in videos and not known yet, with a line it was in. Tap it to look it up; swipe
/// to mark it or to make a card with its line. Shown on Home and in Library.
struct LearnNextRow: View {
    let word: AppModel.SeenWord
    let lang: String
    let study: (StudyWord) -> Void
    @Environment(AppModel.self) private var model

    private var learning: Bool { model.words(in: lang)[word.key]?.status == WordStatus.learning.rawValue }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(word.spelling).font(.body.weight(.semibold))
                    if learning {
                        Image(systemName: WordStatus.learning.symbol)
                            .font(.footnote)
                            .foregroundStyle(WordStatus.learning.color)
                            .accessibilityLabel(Text("Learning"))
                    }
                }
                if !word.example.isEmpty {
                    Text(word.example)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
            }
            Spacer(minLength: 8)
            if model.makingCards.contains(word.key) {
                ProgressView()
                    .accessibilityLabel(Text("Making a card"))
            }
            Text("\(word.count)×")
                .font(.subheadline)
                .monospacedDigit()
                .foregroundStyle(.secondary)
                .accessibilityLabel(Text("met \(word.count) times"))
        }
        .contentShape(.rect)
        .onTapGesture(perform: open)
        // One stop for VoiceOver: the word, its line and how often it came up; the swipe actions are
        // in the Actions rotor.
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
        .accessibilityAction(.default, open)
        .accessibilityIdentifier("learnNext.\(word.key)")
        .swipeActions(edge: .leading, allowsFullSwipe: true) {
            mark(.known).tint(WordStatus.known.color)
            mark(.learning).tint(WordStatus.learning.color)
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
            mark(.ignored).tint(WordStatus.ignored.color)
            makeCard.tint(.accentColor)
        }
        .contextMenu {
            Button(action: open) { Label("Look Up", systemImage: "character.book.closed") }
            makeCard
            Divider()
            mark(.learning)
            mark(.known)
            mark(.ignored)
        }
    }

    private func open() { study(StudyWord(word: word.spelling, lang: lang)) }

    private func mark(_ s: WordStatus) -> some View {
        Button { withAnimation { model.setStatus(s, words: [word.key], in: lang) } } label: { Label(s.action, systemImage: s.actionSymbol) }
    }

    private var makeCard: some View {
        Button { Task { await model.makeCard(word, in: lang) } } label: { Label("Make Card", systemImage: "rectangle.stack.badge.plus") }
    }
}

/// All of them (Home → To Learn Next → See All).
struct LearnNextView: View {
    @Environment(AppModel.self) private var model
    @State private var studying: StudyWord?

    var body: some View {
        let next = model.learnNext(in: model.targetLang, limit: 50)
        WideList {
            Section {
                ForEach(next) { w in LearnNextRow(word: w, lang: model.targetLang) { studying = $0 } }
            } footer: {
                if !next.isEmpty { Text("The words you meet most often in your videos and don’t know yet. Swipe right to mark one, or left to make a card with its line.") }
            }
        }
        .overlay {
            if next.isEmpty {
                ContentUnavailableView("Nothing to Learn Next", systemImage: "checkmark.circle", description: Text("New words from your videos show here once you have met them twice."))
            }
        }
        .navigationTitle("To Learn Next")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $studying) { StudySheet(title: $0.word, params: [("w", $0.word), ("l", $0.lang)]) }
    }
}
