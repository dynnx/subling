import SwiftUI

/// What fills the screen while studying.
enum StudyKind: Identifiable, Equatable {
    /// The cards that are due.
    case review
    /// Today's few new words.
    case newWords
    /// The words of a video that just ended (its recap's Practise).
    case recap(RecapWords)

    var id: String {
        switch self {
        case .review: "review"
        case .newWords: "newWords"
        case .recap(let r): "recap-\(r.id)"
        }
    }
}

struct StudyScreen: View {
    let kind: StudyKind
    @Environment(AppModel.self) private var model

    var body: some View {
        switch kind {
        case .review: ReviewView(session: StudySession(model))
        case .newWords: NewWordsView()
        case .recap(let r): NewWordsView(recap: r)
        }
    }
}

/// The words a video's recap left for practice (storage.local practiceSet), met like new words.
struct RecapWords: Equatable {
    let id = UUID()
    let title: String
    let lang: String
    let words: [AppModel.SeenWord]

    /// What the recap left, taken once and only while it is fresh (an hour).
    @MainActor
    static func fromVideo(_ runtime: SublingRuntime) -> RecapWords? {
        guard let set = runtime.store.value("local", "practiceSet"), let list = set["words"]?.arrayValue else { return nil }
        runtime.setStorage("local", ["practiceSet": "null"])
        guard Date().timeIntervalSince1970 * 1000 - (set["at"]?.doubleValue ?? 0) < 3_600_000 else { return nil }
        let lang = set["lang"]?.stringValue ?? ""
        var seen = Set<String>()
        let words = list.compactMap { w -> AppModel.SeenWord? in
            guard let word = w["word"]?.stringValue, !word.isEmpty else { return nil }
            let key = WordNormalizer.normalize(word, lang: lang)
            guard !key.isEmpty, seen.insert(key).inserted else { return nil }
            return AppModel.SeenWord(key: key, spelling: word, count: 0, example: w["sentence"]?.stringValue ?? "")
        }
        return words.isEmpty ? nil : RecapWords(title: set["title"]?.stringValue ?? "", lang: lang, words: words)
    }
}

// MARK: - the parts both share

/// Close, how far along, and a few quiet extras; the card in the middle; the answers at the bottom.
struct StudyFrame<Extras: View, Card: View, Answers: View>: View {
    let progress: Double
    @ViewBuilder let extras: Extras
    @ViewBuilder let card: Card
    @ViewBuilder let answers: Answers
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 16) {
                Button { dismiss() } label: {
                    Image(systemName: "xmark").font(.body.weight(.semibold)).frame(width: 44, height: 44).contentShape(.rect)
                }
                .accessibilityLabel(Text("Close"))
                .accessibilityIdentifier("study.close")
                GeometryReader { g in
                    Capsule().fill(Color(.tertiarySystemFill))
                        .overlay(alignment: .leading) {
                            Capsule().fill(WordStatus.known.color)
                                .frame(width: progress > 0 ? max(10, g.size.width * min(1, progress)) : 0)
                        }
                }
                .frame(height: 10)
                .animation(.snappy, value: progress)
                .accessibilityElement()
                .accessibilityLabel(Text("Progress"))
                .accessibilityValue(Text(progress, format: .percent.precision(.fractionLength(0))))
                extras.frame(minWidth: 44, minHeight: 44)
            }
            .foregroundStyle(.secondary)
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
            .padding(.horizontal, 12)
            card
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
            answers
                .padding(.horizontal, 20)
                .padding(.bottom, 12)
        }
        .frame(maxWidth: 600)
        .frame(maxWidth: .infinity)
        .background(Color(.systemGroupedBackground).ignoresSafeArea())
        .onDisappear { Speaker.shared.stop() }
    }
}

/// The paper a word is on. Long ones scroll inside it; short ones sit in its middle.
struct StudyPaper<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        GeometryReader { g in
            ScrollView {
                VStack(spacing: 18) { content }
                    .multilineTextAlignment(.center)
                    .padding(24)
                    .frame(maxWidth: .infinity, minHeight: g.size.height)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(.rect(cornerRadius: 28, style: .continuous))
    }
}

/// A full-width answer, easy to reach with a thumb.
struct StudyButton: View {
    let title: LocalizedStringKey
    var symbol: String?
    var color = Color.accentColor
    var strong = true
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if let symbol { Image(systemName: symbol) }
                Text(title).lineLimit(1).minimumScaleFactor(0.7)
            }
            .font(.headline)
            .foregroundStyle(strong ? Color.white : Color.primary)
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(strong ? AnyShapeStyle(color) : AnyShapeStyle(Color(.secondarySystemGroupedBackground)), in: .rect(cornerRadius: 18, style: .continuous))
            .contentShape(.rect)
        }
        .buttonStyle(PressDown())
        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
    }
}

/// Gives a little under the finger.
struct PressDown: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .opacity(configuration.isPressed ? 0.85 : 1)
            .animation(.snappy(duration: 0.15), value: configuration.isPressed)
    }
}

struct SoundButton: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: "speaker.wave.2.fill")
                .font(.title3)
                .foregroundStyle(.tint)
                .frame(width: 52, height: 52)
                .background(Color.accentColor.opacity(0.12), in: .circle)
        }
        .buttonStyle(PressDown())
        .accessibilityLabel(Text("Listen"))
    }
}

/// The line with its word in the accent colour, or with a gap where the word was.
struct MarkedLine: View {
    let line: String
    let word: String
    var gap = false

    var body: some View {
        if let r = line.range(of: word, options: .caseInsensitive), !word.isEmpty {
            if gap {
                Text(line[..<r.lowerBound]) + Text(verbatim: "＿＿＿＿").foregroundStyle(.tertiary) + Text(line[r.upperBound...])
            } else {
                Text(line[..<r.lowerBound]) + Text(line[r]).foregroundStyle(.tint).fontWeight(.semibold) + Text(line[r.upperBound...])
            }
        } else {
            Text(line)
        }
    }
}

/// The end of a session: the house with its lights, what was done, and the way back.
struct StudyDone: View {
    let title: LocalizedStringKey
    let detail: String
    /// Something was done (a happy buzz, and the house as it is now).
    var celebrate = true
    /// Takes back the last answer.
    var undo: (() -> Void)?
    @Environment(\.dismiss) private var dismiss
    @Environment(AppModel.self) private var model
    @Environment(HomeModel.self) private var home
    @AppStorage("house.extras") private var extrasOn = true
    @State private var buzz = false

    /// Today's real windows: the one just finished lights up as Today catches up.
    private var lights: [Bool] {
        let l = home.lights(model)
        return l.isEmpty ? [celebrate] : l
    }

    var body: some View {
        VStack(spacing: 24) {
            Spacer()
            HouseScene(lights: lights, extras: HouseExtras(streak: home.streak, on: extrasOn))
                .frame(height: 230)
                .clipShape(.rect(cornerRadius: 28, style: .continuous))
                .animation(.easeInOut(duration: 0.6), value: lights)
            VStack(spacing: 8) {
                Text(title).font(.title.weight(.bold)).accessibilityAddTraits(.isHeader)
                Text(detail).foregroundStyle(.secondary)
            }
            .multilineTextAlignment(.center)
            Spacer()
            VStack(spacing: 6) {
                StudyButton(title: "Done") { dismiss() }
                    .accessibilityIdentifier("study.done")
                if let undo {
                    Button(action: undo) { Label("Undo Last Answer", systemImage: "arrow.uturn.backward").font(.subheadline) }
                        .frame(minHeight: 44)
                        .accessibilityIdentifier("study.undo")
                }
            }
        }
        .sensoryFeedback(.success, trigger: buzz)
        .onAppear { if celebrate { buzz = true } }
        .padding(20)
        .frame(maxWidth: 600)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(.systemGroupedBackground).ignoresSafeArea())
    }
}

/// Getting ready, or why it can't start.
struct StudyWaiting: View {
    var message: String?
    let retry: () -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        Group {
            if let message {
                ContentUnavailableView {
                    Label("That Didn’t Load", systemImage: Connectivity.shared.offline ? "wifi.slash" : "exclamationmark.triangle")
                } description: {
                    Text(message)
                } actions: {
                    Button("Try Again", action: retry).buttonStyle(.borderedProminent)
                    Button("Close") { dismiss() }
                }
            } else {
                ProgressView()
                    .overlay(alignment: .top) { Button("Close") { dismiss() }.fixedSize().offset(y: 60) }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(.systemGroupedBackground).ignoresSafeArea())
    }
}

// MARK: - reviewing

/// The cards that are due. Two answers are enough for the schedule: Forgot and Got It; Hard and
/// Easy are in the menu for those who want them.
struct ReviewView: View {
    @State var session: StudySession
    @State private var about: StudyWord?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        Group {
            switch session.phase {
            case .loading: StudyWaiting {}
            case .failed(let m): StudyWaiting(message: m) { Task { await session.start() } }
            case .done:
                StudyDone(title: session.answered > 0 ? "Nicely done" : "Nothing to review", detail: summary, celebrate: session.answered > 0,
                          undo: session.canUndo ? { Task { await session.undo() } } : nil)
            case .card:
                if let card = session.card { study(card) }
            }
        }
        .task { await session.start() }
        // One tick when the meaning shows (not again when the next card hides it).
        .sensoryFeedback(.selection, trigger: session.revealed) { old, new in !old && new }
        .sheet(item: $about) { StudySheet(title: $0.word, params: [("w", $0.word), ("l", $0.lang)]) }
    }

    private func study(_ card: StudyCard) -> some View {
        StudyFrame(progress: session.progress) {
            menu(card)
        } card: {
            StudyPaper {
                if let p = session.picture {
                    VideoThumb(source: p).frame(maxWidth: 320)
                }
                front(card)
                if session.revealed { back(card) }
            }
            .environment(\.layoutDirection, Language.byCode[card.lang]?.rtl == true ? .rightToLeft : .leftToRight)
            .contentShape(.rect)
            .onTapGesture { show() }
            .id(card.id)
            .transition(.opacity)
        } answers: {
            VStack(spacing: 10) {
                if let note = session.note {
                    Text(note).font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
                }
                if session.revealed {
                    HStack(spacing: 12) {
                        StudyButton(title: "Forgot", symbol: "arrow.counterclockwise", strong: false) { answer(.again) }
                            .accessibilityIdentifier("study.again")
                        StudyButton(title: "Got It", symbol: "checkmark") { answer(.good) }
                            .accessibilityIdentifier("study.good")
                    }
                    .disabled(session.busy)
                } else {
                    StudyButton(title: "Show Meaning") { show() }
                        .accessibilityIdentifier("study.show")
                }
            }
        }
    }

    @ViewBuilder private func front(_ c: StudyCard) -> some View {
        let hidden = !session.revealed
        switch session.front {
        case .listen where hidden:
            SoundButton { session.play() }
            Text("Listen. What does it mean?").font(.headline).foregroundStyle(.secondary)
        case .say where hidden:
            Text(c.sentenceTranslation.isEmpty ? c.wordTranslation : c.sentenceTranslation).font(.title2.weight(.semibold))
            Text("How do you say it in \(Language.displayName(c.lang))?").font(.subheadline).foregroundStyle(.secondary)
        case .gap where hidden:
            MarkedLine(line: c.sentence, word: c.word, gap: true).font(.title2)
            Text(c.wordTranslation.isEmpty ? String(localized: "Which word is missing?") : c.wordTranslation).font(.subheadline).foregroundStyle(.secondary)
        default:
            if !c.word.isEmpty {
                VStack(spacing: 4) {
                    Text(c.word).font(.system(.largeTitle, weight: .bold)).minimumScaleFactor(0.6)
                    if !c.reading.isEmpty, c.reading != c.word { Text(c.reading).font(.title3).foregroundStyle(.secondary) }
                }
            }
            if !c.sentence.isEmpty, c.sentence != c.word {
                MarkedLine(line: c.sentence, word: c.word).font(c.word.isEmpty ? .title2 : .title3)
            }
            SoundButton { session.play() }
        }
    }

    @ViewBuilder private func back(_ c: StudyCard) -> some View {
        Divider().frame(maxWidth: 120)
        VStack(spacing: 10) {
            if !c.wordTranslation.isEmpty { Text(c.wordTranslation).font(.title2.weight(.semibold)) }
            if !c.sentenceTranslation.isEmpty, c.sentenceTranslation != c.wordTranslation {
                Text(c.sentenceTranslation).foregroundStyle(c.wordTranslation.isEmpty ? .primary : .secondary)
            }
            if c.wordTranslation.isEmpty, c.sentenceTranslation.isEmpty {
                Text(c.definition.isEmpty ? String(localized: "No meaning was saved on this card.") : c.definition).foregroundStyle(.secondary)
            }
            if !c.notes.isEmpty { Text(c.notes).font(.subheadline).foregroundStyle(.secondary) }
        }
        .transition(.opacity.combined(with: .offset(y: 8)))
    }

    private func menu(_ c: StudyCard) -> some View {
        Menu {
            if session.revealed {
                Section("Or Answer") {
                    Button { answer(.hard) } label: { Label("Hard", systemImage: "tortoise") }
                    Button { answer(.easy) } label: { Label("Easy", systemImage: "hare") }
                }
            }
            Button { Task { await session.undo() } } label: { Label("Undo", systemImage: "arrow.uturn.backward") }
                .disabled(!session.canUndo)
            if !c.word.isEmpty {
                Button { about = StudyWord(word: c.word, lang: c.lang) } label: { Label("Look Up", systemImage: "character.book.closed") }
            }
            if c.hasVideo {
                Button {
                    dismiss()
                    session.watch()
                } label: { Label("Watch This Moment", systemImage: "play.rectangle") }
            }
            Button { Task { await session.pause() } } label: { Label("Pause This Card", systemImage: "pause.circle") }
        } label: {
            Image(systemName: "ellipsis").font(.body.weight(.semibold)).frame(width: 44, height: 44).contentShape(.rect)
        }
        .accessibilityLabel(Text("More"))
        .accessibilityIdentifier("study.more")
    }

    private func show() { withAnimation(.snappy) { session.reveal() } }

    private func answer(_ g: StudySession.Grade) {
        Task { await session.answer(g) }
    }

    private var summary: String {
        guard session.answered > 0 else { return String(localized: "No cards are waiting. New words you learn come back here.") }
        var s = String(localized: "You answered \(session.answered) and knew \(session.remembered).")
        if let d = session.comingBack, d > .now {
            s += " " + String(localized: "A few come back \(d.formatted(.relative(presentation: .named))).")
        }
        return s
    }
}
