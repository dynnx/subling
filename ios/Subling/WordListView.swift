import SwiftUI
import UIKit

/// A language's words with one status: the newest by day, or A to Z. The chips on top switch the
/// status; searching looks through all of them.
struct WordListView: View {
    let lang: String
    @Environment(AppModel.self) private var model
    @State private var filter: WordStatus
    @State private var search = ""
    @State private var sort: Sort = .recent
    @State private var selection = Set<String>()
    @State private var editMode: EditMode = .inactive
    @State private var showAdd = false
    @State private var showImport = false
    @State private var confirmReset = false
    @State private var lookUp: LookUpTerm?
    @State private var study: LookUpTerm?
    @State private var changed = 0

    init(lang: String, filter: WordStatus = .learning) {
        self.lang = lang
        _filter = State(initialValue: filter)
    }

    enum Sort: String, CaseIterable, Identifiable {
        case recent, alphabetical
        var id: String { rawValue }
    }

    private var counts: [WordStatus: Int] {
        var c: [WordStatus: Int] = [:]
        for e in model.words(in: lang).values { c[WordStatus(rawValue: e.status) ?? .new, default: 0] += 1 }
        return c
    }

    private var query: String { search.trimmingCharacters(in: .whitespaces) }

    private var groups: [WordGroup] {
        let all = model.words(in: lang)
        if !query.isEmpty {
            let found = WordGroup.matches(query, in: all, lang: lang)
            return found.isEmpty ? [] : [WordGroup(title: String(localized: "\(found.count) found"), items: found)]
        }
        let items = all.compactMap { w, e in e.status == filter.rawValue ? WordItem(word: w, entry: e) : nil }
        return sort == .recent ? WordGroup.byDay(items) : WordGroup.byLetter(items, lang: lang)
    }

    var body: some View {
        let groups = groups
        List(selection: $selection) {
            if query.isEmpty {
                Section {
                    StatusFilter(selection: $filter, counts: counts)
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                } footer: {
                    if filter == .new && !groups.isEmpty {
                        Text("Words you set back to New. They show in blue on subtitles again.")
                    }
                }
            }
            ForEach(groups) { group in
                Section(group.title) {
                    ForEach(group.items) { item in
                        WordRow(item: item, example: model.example(item.word, in: lang), showStatus: !query.isEmpty, rtl: Language.byCode[lang]?.rtl ?? false)
                            .tag(item.word)
                            .swipeActions(edge: .leading, allowsFullSwipe: true) { actions(item, [.known, .learning]) }
                            .swipeActions(edge: .trailing, allowsFullSwipe: true) { actions(item, [.ignored, .new]) }
                    }
                }
            }
        }
        // Tap a word: its lookup card (definitions, examples, audio, Anki). Hold: the status menu.
        .contextMenu(forSelectionType: String.self) { ids in
            if ids.count == 1, let w = ids.first, let e = model.words(in: lang)[w] { menu(WordItem(word: w, entry: e)) }
        } primaryAction: { ids in
            if let w = ids.first { study = LookUpTerm(term: w) }
        }
        .listStyle(.insetGrouped)
        .readableWidth()
        .overlay { emptyState(isEmpty: groups.isEmpty) }
        .environment(\.editMode, $editMode)
        .navigationTitle(Language.displayName(lang))
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .automatic), prompt: "Search words")
        .autocorrectionDisabled()
        .textInputAutocapitalization(.never)
        .toolbar { toolbar }
        .sheet(isPresented: $showAdd) { AddWordSheet(lang: lang) }
        .sheet(isPresented: $showImport) { ImportWordsSheet(lang: lang) }
        .sheet(item: $lookUp) { DictionaryView(term: $0.term).ignoresSafeArea() }
        .sheet(item: $study) { t in
            StudySheet(title: t.term, params: [("w", t.term), ("l", lang)])
                .presentationDetents([.large])
        }
        .confirmationDialog("Set every \(Language.displayName(lang)) word back to New?", isPresented: $confirmReset, titleVisibility: .visible) {
            Button("Set All Back to New", role: .destructive) {
                apply(.new, to: model.words(in: lang).filter { $0.value.status != 0 }.map(\.key))
            }
        } message: {
            Text("Learning, known and ignored words are cleared on all your synced devices.")
        }
        .animation(.default, value: filter)
        .sensoryFeedback(.impact(weight: .light), trigger: changed)
    }

    @ViewBuilder
    private func emptyState(isEmpty: Bool) -> some View {
        if isEmpty {
            if !query.isEmpty {
                ContentUnavailableView.search(text: query)
            } else {
                ContentUnavailableView {
                    Label {
                        Text("No \(filter.titleString) Words")
                    } icon: {
                        Image(systemName: filter.symbol)
                    }
                } description: {
                    Text(emptyText)
                }
                .padding(.top, 80)
            }
        }
    }

    private var emptyText: LocalizedStringKey {
        switch filter {
        case .new: "Words you set back to New show here."
        case .learning: "Tap a word on the subtitles and mark it Learning, or add one here."
        case .known: "Words you mark Known stop being highlighted."
        case .ignored: "Names and words you don't want to study."
        }
    }

    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        ToolbarItemGroup(placement: .topBarTrailing) {
            if editMode.isEditing {
                Button("Done") { withAnimation { editMode = .inactive; selection.removeAll() } }
                    .fontWeight(.semibold)
            } else {
                Menu {
                    Picker("Sort", selection: $sort) {
                        Label("Recently Changed", systemImage: "clock").tag(Sort.recent)
                        Label("A to Z", systemImage: "textformat").tag(Sort.alphabetical)
                    }
                    Divider()
                    Button { withAnimation { editMode = .active } } label: { Label("Select", systemImage: "checkmark.circle") }
                    Divider()
                    Button { showImport = true } label: { Label("Import Words", systemImage: "square.and.arrow.down") }
                    ShareLink(item: WordsCSV(lang: lang, words: model.words(in: lang)), preview: SharePreview("\(Language.displayName(lang)) words")) {
                        Label("Export Words", systemImage: "square.and.arrow.up")
                    }
                    Divider()
                    Button(role: .destructive) { confirmReset = true } label: { Label("Set All Back to New", systemImage: "arrow.uturn.backward") }
                } label: {
                    Label("More", systemImage: "ellipsis")
                }
                Button { showAdd = true } label: { Label("Add Word", systemImage: "plus") }
            }
        }
        if editMode.isEditing {
            ToolbarItemGroup(placement: .bottomBar) {
                Text(selection.isEmpty ? "Select words" : "\(selection.count) selected")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                Spacer()
                Menu {
                    ForEach([WordStatus.known, .learning, .ignored, .new]) { s in
                        Button { apply(s, to: Array(selection)) } label: { Label(s.action, systemImage: s.symbol) }
                    }
                } label: {
                    Text("Mark As")
                }
                .disabled(selection.isEmpty)
            }
        }
    }

    private func apply(_ status: WordStatus, to words: [String]) {
        withAnimation {
            model.setStatus(status, words: words, in: lang)
            changed += 1
            selection.removeAll()
            editMode = .inactive
        }
    }

    private func actions(_ item: WordItem, _ statuses: [WordStatus]) -> some View {
        ForEach(statuses.filter { $0 != item.status }) { s in
            Button { apply(s, to: [item.word]) } label: { Label(s.action, systemImage: s.actionSymbol) }
                .tint(s.color)
        }
    }

    @ViewBuilder
    private func menu(_ row: WordItem) -> some View {
        Section {
            ForEach(WordStatus.allCases) { s in
                Button { apply(s, to: [row.word]) } label: {
                    Label(s.title, systemImage: row.status == s ? "checkmark" : s.symbol)
                }
                .disabled(row.status == s)
            }
        }
        Section {
            Button { study = LookUpTerm(term: row.word) } label: { Label("Look Up", systemImage: "character.book.closed") }
            Button { lookUp = LookUpTerm(term: row.word) } label: { Label("Apple Dictionary", systemImage: "book") }
            Button { UIPasteboard.general.string = row.word } label: { Label("Copy", systemImage: "doc.on.doc") }
        }
    }
}

private struct LookUpTerm: Identifiable {
    let term: String
    var id: String { term }
}

/// The system dictionary (the same one as "Look Up" in any text).
private struct DictionaryView: UIViewControllerRepresentable {
    let term: String
    func makeUIViewController(context: Context) -> UIReferenceLibraryViewController { UIReferenceLibraryViewController(term: term) }
    func updateUIViewController(_ vc: UIReferenceLibraryViewController, context: Context) {}
}

struct WordItem: Identifiable, Hashable {
    let word: String
    let entry: WordEntry
    var id: String { word }
    var status: WordStatus { WordStatus(rawValue: entry.status) ?? .new }
    var date: Date { Date(timeIntervalSince1970: Double(entry.ts) / 1000) }
}

/// A section of the word list.
struct WordGroup: Identifiable {
    let title: String
    let items: [WordItem]
    var id: String { title }

    static func byDay(_ items: [WordItem]) -> [WordGroup] {
        let sorted = items.sorted { $0.entry.ts != $1.entry.ts ? $0.entry.ts > $1.entry.ts : $0.word < $1.word }
        return DaySection.group(sorted, by: \.date).map { WordGroup(title: $0.title, items: $0.items) }
    }

    static func byLetter(_ items: [WordItem], lang: String) -> [WordGroup] {
        let locale = Locale(identifier: lang)
        let sorted = items.sorted { $0.word.compare($1.word, options: [.caseInsensitive], locale: locale) == .orderedAscending }
        // Accents file under their letter; kanji and hanzi have no useful first letter.
        let single = ["ja", "zh-CN", "zh-TW", "yue"].contains(lang)
        return Dictionary(grouping: sorted) { i -> String in
            guard !single, let c = i.word.first, c.isLetter else { return "#" }
            return String(c).folding(options: .diacriticInsensitive, locale: locale).uppercased()
        }
        .map { WordGroup(title: $0.key == "#" && single ? String(localized: "\(sorted.count) words") : $0.key, items: $0.value) }
        .sorted { a, b in a.title == "#" ? false : b.title == "#" ? true : a.title.compare(b.title, locale: locale) == .orderedAscending }
    }

    /// Words containing the search, the ones that begin with it first, then the shortest.
    static func matches(_ q: String, in words: [String: WordEntry], lang: String) -> [WordItem] {
        let options: String.CompareOptions = [.caseInsensitive, .diacriticInsensitive]
        return words.compactMap { w, e -> (WordItem, Bool)? in
            guard let r = w.range(of: q, options: options) else { return nil }
            return (WordItem(word: w, entry: e), r.lowerBound == w.startIndex)
        }
        .sorted { a, b in
            if a.1 != b.1 { return a.1 }
            return a.0.word.count != b.0.word.count ? a.0.word.count < b.0.word.count : a.0.word < b.0.word
        }
        .map(\.0)
    }
}

/// A word, with a line it was met in when there is one.
struct WordRow: View {
    let item: WordItem
    let example: String
    let showStatus: Bool
    var rtl = false

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            if showStatus {
                Image(systemName: item.status.symbol)
                    .foregroundStyle(item.status.color)
                    .accessibilityLabel(Text(item.status.title))
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(item.word).font(.body.weight(.medium))
                if !example.isEmpty {
                    Text(example).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                }
            }
            .environment(\.layoutDirection, rtl ? .rightToLeft : .leftToRight)
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
    }
}

/// The statuses with their counts, as chips that wrap: one is on.
private struct StatusFilter: View {
    @Binding var selection: WordStatus
    let counts: [WordStatus: Int]

    var body: some View {
        FlowLayout(spacing: 6) {
            ForEach([WordStatus.learning, .known, .ignored, .new]) { s in
                let on = selection == s
                Button { selection = s } label: {
                    HStack(spacing: 5) {
                        Text(s.title)
                        Text(counts[s, default: 0], format: .number)
                            .monospacedDigit()
                            .foregroundStyle(on ? AnyShapeStyle(s.onColor.opacity(0.75)) : AnyShapeStyle(.secondary))
                    }
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(on ? s.onColor : .primary)
                    .padding(.horizontal, 10)
                    .frame(minHeight: 36)
                    .background(on ? AnyShapeStyle(s.color) : AnyShapeStyle(Color(.secondarySystemGroupedBackground)), in: .capsule)
                    // The chip is drawn small; its touch area is the full 44 points.
                    .padding(.vertical, 4)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(Text("\(s.titleString), \(counts[s, default: 0])"))
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        // Past this size the four of them fill the screen.
        .dynamicTypeSize(...DynamicTypeSize.accessibility3)
        .sensoryFeedback(.selection, trigger: selection)
    }
}

struct AddWordSheet: View {
    let lang: String
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var status: WordStatus = .learning
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Word", text: $text)
                        .focused($focused)
                        .autocorrectionDisabled()
                        .textInputAutocapitalization(.never)
                        .submitLabel(.done)
                        .onSubmit(add)
                } footer: {
                    Text("Saved in lower case, the same way Subling stores words from subtitles.")
                }
                Section {
                    Picker("Status", selection: $status) {
                        ForEach([WordStatus.learning, .known, .ignored]) { s in
                            Label(s.title, systemImage: s.symbol).tag(s)
                        }
                    }
                    .pickerStyle(.inline)
                    .labelsHidden()
                } header: {
                    Text("Mark As")
                }
            }
            .navigationTitle("Add to \(Language.displayName(lang))")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add", action: add)
                        .disabled(WordNormalizer.normalize(text, lang: lang).isEmpty)
                }
            }
            .onAppear { focused = true }
        }
        .presentationDetents([.medium, .large])
    }

    private func add() {
        if model.addWord(text, lang: lang, status: status) != nil { dismiss() }
    }
}
