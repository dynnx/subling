import SwiftUI
import UIKit

struct WordListView: View {
    let lang: String
    @Environment(AppModel.self) private var model
    @State private var filter: WordStatus = .learning
    @State private var search = ""
    @State private var sort: Sort = .recent
    @State private var selection = Set<String>()
    @State private var editMode: EditMode = .inactive
    @State private var showAdd = false
    @State private var lookUp: LookUpTerm?
    @State private var study: LookUpTerm?
    @State private var changed = 0

    enum Sort: String, CaseIterable, Identifiable {
        case recent, alphabetical
        var id: String { rawValue }
    }

    private struct Row: Identifiable, Hashable {
        let word: String
        let entry: WordEntry
        var id: String { word }
        var status: WordStatus { WordStatus(rawValue: entry.status) ?? .new }
        var date: Date { Date(timeIntervalSince1970: Double(entry.ts) / 1000) }
    }

    private var all: [String: WordEntry] { model.words(in: lang) }

    private var counts: [WordStatus: Int] {
        var c: [WordStatus: Int] = [:]
        for e in all.values { c[WordStatus(rawValue: e.status) ?? .new, default: 0] += 1 }
        return c
    }

    private var rows: [Row] {
        let q = search.trimmingCharacters(in: .whitespaces)
        var out: [Row] = []
        for (w, e) in all {
            if q.isEmpty {
                if e.status != filter.rawValue { continue }
            } else if w.range(of: q, options: [.caseInsensitive, .diacriticInsensitive]) == nil {
                continue
            }
            out.append(Row(word: w, entry: e))
        }
        switch sort {
        case .recent: out.sort { $0.entry.ts != $1.entry.ts ? $0.entry.ts > $1.entry.ts : $0.word < $1.word }
        case .alphabetical:
            let locale = Locale(identifier: lang)
            out.sort { $0.word.compare($1.word, options: [.caseInsensitive], locale: locale) == .orderedAscending }
        }
        return out
    }

    var body: some View {
        let rows = rows
        let counts = counts
        List(selection: $selection) {
            if search.isEmpty {
                Section {
                    StatusFilter(selection: $filter, counts: counts)
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                }
            }
            Section {
                ForEach(rows) { row in
                    WordRow(word: row.word, status: row.status, date: row.date, showStatus: !search.isEmpty, rtl: Language.byCode[lang]?.rtl ?? false)
                        .tag(row.word)
                        .swipeActions(edge: .leading, allowsFullSwipe: true) { leadingActions(row) }
                        .swipeActions(edge: .trailing, allowsFullSwipe: true) { trailingActions(row) }
                }
            } header: {
                if !rows.isEmpty {
                    Text(search.isEmpty ? "\(rows.count) \(filter.titleString.lowercased())" : "\(rows.count) found")
                }
            } footer: {
                if search.isEmpty && filter == .new && !rows.isEmpty {
                    Text("Words you set back to New. They show in blue on subtitles again.")
                }
            }
        }
        // Tap a word: its lookup card (definitions, examples, audio, Anki). Hold: the status menu.
        .contextMenu(forSelectionType: String.self) { ids in
            if ids.count == 1, let w = ids.first, let row = rows.first(where: { $0.word == w }) { menu(row) }
        } primaryAction: { ids in
            if let w = ids.first { study = LookUpTerm(term: w) }
        }
        .listStyle(.insetGrouped)
        .overlay { emptyState(rows: rows) }
        .environment(\.editMode, $editMode)
        .navigationTitle(Language.displayName(lang))
        .navigationBarTitleDisplayMode(.large)
        .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .automatic), prompt: "Search words")
        .autocorrectionDisabled()
        .textInputAutocapitalization(.never)
        .toolbar { toolbar }
        .sheet(isPresented: $showAdd) { AddWordSheet(lang: lang) }
        .sheet(item: $lookUp) { DictionaryView(term: $0.term).ignoresSafeArea() }
        .sheet(item: $study) { t in
            StudySheet(title: t.term, params: [("w", t.term), ("l", lang)])
                .presentationDetents([.large])
        }
        .animation(.default, value: filter)
        .sensoryFeedback(.impact(weight: .light), trigger: changed)
    }

    @ViewBuilder
    private func emptyState(rows: [Row]) -> some View {
        if rows.isEmpty {
            if !search.isEmpty {
                ContentUnavailableView.search(text: search)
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
                .padding(.top, 120)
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

    @ViewBuilder
    private func leadingActions(_ row: Row) -> some View {
        if row.status != .known {
            Button { apply(.known, to: [row.word]) } label: { Label("Known", systemImage: "checkmark") }
                .tint(WordStatus.known.color)
        }
        if row.status != .learning {
            Button { apply(.learning, to: [row.word]) } label: { Label("Learning", systemImage: "circle.lefthalf.filled") }
                .tint(WordStatus.learning.color)
        }
    }

    @ViewBuilder
    private func trailingActions(_ row: Row) -> some View {
        if row.status != .ignored {
            Button { apply(.ignored, to: [row.word]) } label: { Label("Ignore", systemImage: "eye.slash") }
                .tint(WordStatus.ignored.color)
        }
        if row.status != .new {
            Button { apply(.new, to: [row.word]) } label: { Label("New", systemImage: "arrow.uturn.backward") }
                .tint(WordStatus.new.color)
        }
    }

    @ViewBuilder
    private func menu(_ row: Row) -> some View {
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

private struct WordRow: View {
    let word: String
    let status: WordStatus
    let date: Date
    let showStatus: Bool
    let rtl: Bool

    var body: some View {
        HStack(spacing: 12) {
            if showStatus {
                Image(systemName: status.symbol)
                    .foregroundStyle(status.color)
                    .accessibilityLabel(Text(status.title))
            }
            Text(word)
                .font(.body)
                .environment(\.layoutDirection, rtl ? .rightToLeft : .leftToRight)
            Spacer(minLength: 8)
            Text(date, format: .relative(presentation: .numeric, unitsStyle: .abbreviated))
                .font(.footnote)
                .foregroundStyle(.tertiary)
                .monospacedDigit()
        }
        .accessibilityElement(children: .combine)
    }
}

/// Four tiles like the filters in Reminders: tap one to list those words.
private struct StatusFilter: View {
    @Binding var selection: WordStatus
    let counts: [WordStatus: Int]
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        // Four tiles in a row; two rows of two at accessibility text sizes, so they can grow.
        let columns = Array(repeating: GridItem(.flexible(), spacing: 8), count: typeSize.isAccessibilitySize ? 2 : 4)
        LazyVGrid(columns: columns, spacing: 8) {
            ForEach([WordStatus.learning, .known, .ignored, .new]) { s in
                let on = selection == s
                Button { selection = s } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        Image(systemName: s.symbol)
                            .font(.body.weight(.semibold))
                            .foregroundStyle(on ? s.onColor : s.color)
                        Text(counts[s, default: 0], format: .number)
                            .font(.title3.weight(.semibold))
                            .monospacedDigit()
                            .lineLimit(1)
                            .minimumScaleFactor(0.6)
                            .foregroundStyle(on ? s.onColor : .primary)
                        Text(s.title)
                            .font(.caption.weight(.medium))
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                            .foregroundStyle(on ? s.onColor.opacity(0.85) : .secondary)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 10)
                    .background(on ? AnyShapeStyle(s.color) : AnyShapeStyle(Color(.secondarySystemGroupedBackground)),
                                in: .rect(cornerRadius: 14, style: .continuous))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(Text("\(s.titleString), \(counts[s, default: 0])"))
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        // Past this size even half a row is too narrow for their labels.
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
