import SwiftUI

/// The words looked up lately, newest first, with the line each was in (storage.local history).
struct LookupHistoryView: View {
    @Environment(AppModel.self) private var model
    @State private var lookups: [HomeModel.Lookup] = []
    @State private var search = ""
    @State private var studying: StudyWord?
    @State private var confirmClear = false

    private var shown: [HomeModel.Lookup] {
        let q = search.trimmingCharacters(in: .whitespaces)
        guard !q.isEmpty else { return lookups }
        return lookups.filter { [$0.word, $0.sentence, $0.title].contains { $0.range(of: q, options: [.caseInsensitive, .diacriticInsensitive]) != nil } }
    }

    var body: some View {
        let shown = shown
        WideList {
            ForEach(DaySection.group(shown, by: \.date)) { day in
                Section {
                    ForEach(day.items) { l in row(l) }
                } header: {
                    Text(day.title)
                }
            }
        }
        .overlay {
            if shown.isEmpty {
                if search.isEmpty {
                    ContentUnavailableView("No Looked-Up Words", systemImage: "character.magnify", description: Text("Words you tap in subtitles and texts show here with their line."))
                } else {
                    ContentUnavailableView.search(text: search)
                }
            }
        }
        .navigationTitle("Looked-Up Words")
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .automatic), prompt: "Search words and lines")
        .toolbar {
            if !lookups.isEmpty {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Button(role: .destructive) { confirmClear = true } label: { Label("Clear History", systemImage: "trash") }
                    } label: {
                        Label("More", systemImage: "ellipsis")
                    }
                }
            }
        }
        .confirmationDialog("Clear the looked-up words?", isPresented: $confirmClear, titleVisibility: .visible) {
            Button("Clear History", role: .destructive) {
                withAnimation { lookups = [] }
                if !model.isDemo { SublingRuntime.shared.setStorage("local", ["history": "[]"]) }
            }
        } message: {
            Text("Your words and their statuses stay.")
        }
        .sheet(item: $studying) { StudySheet(title: $0.word, params: [("w", $0.word), ("l", $0.lang)]) }
        .onAppear { lookups = model.isDemo ? DemoData.lookups : HomeModel.readLookups(SublingRuntime.shared.store) }
    }

    private func row(_ l: HomeModel.Lookup) -> some View {
        let status = model.words(in: l.lang)[WordNormalizer.normalize(l.word, lang: l.lang)].flatMap { WordStatus(rawValue: $0.status) } ?? .new
        return Button { studying = StudyWord(word: l.word, lang: l.lang) } label: {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Image(systemName: status.symbol)
                    .foregroundStyle(status.color)
                    .accessibilityLabel(Text(status.title))
                VStack(alignment: .leading, spacing: 2) {
                    Text(l.word).font(.body.weight(.medium))
                    if !l.sentence.isEmpty {
                        Text(l.sentence).font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
                    }
                }
                Spacer(minLength: 0)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
    }
}

/// Things grouped by when they happened: today, yesterday, the last week, then by month.
struct DaySection<Item>: Identifiable {
    let title: String
    var items: [Item]
    var id: String { title }

    /// `items` newest first; the order is kept.
    static func group(_ items: [Item], by date: (Item) -> Date) -> [DaySection] {
        let cal = Calendar.current
        let week = cal.date(byAdding: .day, value: -6, to: cal.startOfDay(for: .now)) ?? .now
        let thisYear = cal.component(.year, from: .now)
        func title(_ d: Date) -> String {
            if cal.isDateInToday(d) { return String(localized: "Today") }
            if cal.isDateInYesterday(d) { return String(localized: "Yesterday") }
            if d >= week { return String(localized: "Last 7 Days") }
            // Words from before change times were kept.
            if d.timeIntervalSince1970 < 86_400 { return String(localized: "Earlier") }
            return d.formatted(cal.component(.year, from: d) == thisYear ? .dateTime.month(.wide) : .dateTime.month(.wide).year())
        }
        var out: [DaySection] = []
        for i in items {
            let t = title(date(i))
            if out.last?.title == t { out[out.count - 1].items.append(i) } else { out.append(DaySection(title: t, items: [i])) }
        }
        return out
    }
}
