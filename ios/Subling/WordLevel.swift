import SwiftUI

/// One band of the word level graph: words `from`–`to` of the language's frequency list, and how
/// many of them you marked known or learning (the engine's `words.levelBands`).
struct LevelBand: Identifiable, Equatable {
    let level: Int
    let from: Int
    let to: Int
    let total: Int
    let known: Int
    let learning: Int
    var id: Int { level }

    var knownShare: Double { total > 0 ? Double(known) / Double(total) : 0 }
    var learningShare: Double { total > 0 ? Double(learning) / Double(total) : 0 }

    init(level: Int, from: Int, to: Int, total: Int, known: Int, learning: Int) {
        self.level = level
        self.from = from
        self.to = to
        self.total = total
        self.known = known
        self.learning = learning
    }

    init(_ v: JSONValue) {
        func n(_ key: String) -> Int { Int(v[key]?.doubleValue ?? 0) }
        self.init(level: n("level"), from: n("from"), to: n("to"), total: n("total"), known: n("known"), learning: n("learning"))
    }
}

/// Your Level, as on the browser's Words page (and the popup's My level): the language's 10,000
/// most common words in five levels (250 / 1,000 / 2,500 / 5,000 / 10,000), with how many of each
/// you marked known or learning. Picking a level makes its words count as known (settings
/// `knownLevel`): no underline and no word translation. Nothing is marked, and words you set
/// yourself keep their status. Words the level check of earlier versions marked known can be
/// unmarked in one tap (`words.knowTop.undo`).
struct WordLevelSheet: View {
    let lang: String
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    private enum Phase: Equatable { case loading, ready, failed(String) }

    @State private var phase = Phase.loading
    @State private var bands: [LevelBand] = []
    /// The language as the engine normalised it: the key of `knownLevel`, as in the extension.
    @State private var key = ""
    /// Words the old level check marked known that can still be unmarked.
    @State private var undo = 0
    @State private var unmarking = false
    @State private var undone: String?

    /// "Level 3" or "Off".
    static func name(_ level: Int) -> String { level > 0 ? String(localized: "Level \(level)") : String(localized: "Off") }

    private var name: String { Language.displayName(lang) }
    private var level: Int { min(model.knownLevel(key.isEmpty ? lang : key), bands.count) }

    var body: some View {
        NavigationStack {
            content
                .navigationTitle("Your Level")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done") { dismiss() }
                            .accessibilityIdentifier("level.close")
                    }
                }
        }
        .task { await load() }
    }

    @ViewBuilder private var content: some View {
        switch phase {
        case .loading:
            ProgressView("Counting \(name) words…")
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .failed(let message):
            ContentUnavailableView {
                Label("No Word Level", systemImage: "chart.bar")
            } description: {
                Text(message)
            } actions: {
                Button("Try Again") {
                    phase = .loading
                    Task { await load() }
                }
            }
        case .ready:
            List {
                Section {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Your \(name) Level")
                            .font(.title3.weight(.semibold))
                        Text(summary)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .accessibilityIdentifier("level.summary")
                    }
                    .accessibilityElement(children: .combine)
                    Picker("Level", selection: Binding(get: { level }, set: pick)) {
                        Text("Off").tag(0)
                        ForEach(bands) { b in Text(b.level, format: .number).tag(b.level) }
                    }
                    .pickerStyle(.segmented)
                    .accessibilityIdentifier("level.picker")
                }
                Section {
                    LevelGraph(bands: bands, level: level, lang: name, pick: pick)
                        .listRowInsets(EdgeInsets(top: 12, leading: 12, bottom: 12, trailing: 12))
                } footer: {
                    FlowLayout(spacing: 14) {
                        LegendKey(fill: Color.accentColor.opacity(0.35), text: "Counted known by your level")
                        LegendKey(fill: WordStatus.known.color, text: "Marked known by you")
                        LegendKey(fill: WordStatus.learning.color, text: "Learning")
                    }
                    .padding(.top, 4)
                }
                if undo > 0 {
                    Section {
                        Button {
                            Task { await unmark() }
                        } label: {
                            HStack {
                                Text("Unmark \(undo) Words")
                                if unmarking {
                                    Spacer()
                                    ProgressView()
                                }
                            }
                        }
                        .disabled(unmarking)
                        .accessibilityIdentifier("level.undo")
                    } footer: {
                        Text("The words the level check of earlier versions (or “the most common”) marked known go back to new.")
                    }
                } else if let undone {
                    Section {
                        Label(undone, systemImage: "checkmark.circle")
                            .accessibilityIdentifier("level.undone")
                    }
                }
            }
            .listStyle(.insetGrouped)
        }
    }

    private var summary: String {
        if level > 0 {
            let n = bands[level - 1].to
            return String(localized: "The \(n.formatted()) most common \(name) words count as known: no underline, no word translation. Words you mark yourself keep their status.")
        }
        return String(localized: "Every \(name) word you haven’t marked is new. Pick the level you already know, and its words stop getting underlines and translations.")
    }

    private func pick(_ l: Int) {
        guard l != level else { return }
        Task { await model.setKnownLevel(l, for: key.isEmpty ? lang : key) }
    }

    private func load() async {
        if model.isDemo {
            bands = DemoData.levelBands
            key = lang
            if undone == nil { undo = DemoData.levelUndo }
            phase = .ready
            return
        }
        do {
            let r = try await SublingRuntime.shared.send(["type": "words.levelBands", "lang": lang])
            let list = (r?["bands"]?.arrayValue ?? []).map(LevelBand.init)
            guard !list.isEmpty else {
                throw LevelError(message: String(localized: "There is no word frequency list for \(name), or it could not be downloaded. Check the connection and try again."))
            }
            bands = list
            key = r?["lang"]?.stringValue ?? lang
            undo = Int(r?["undo"]?.doubleValue ?? 0)
            phase = .ready
        } catch {
            phase = .failed(error.localizedDescription)
        }
    }

    private func unmark() async {
        unmarking = true
        defer { unmarking = false }
        var removed = undo
        if !model.isDemo {
            let r = try? await SublingRuntime.shared.send(["type": "words.knowTop.undo", "lang": key.isEmpty ? lang : key])
            removed = Int(r?["removed"]?.doubleValue ?? 0)
        }
        undone = removed > 0 ? String(localized: "\(removed) words are new again.") : String(localized: "Nothing to unmark.")
        undo = 0
        if !model.isDemo { await load() } // the known counts changed
    }

    private struct LevelError: LocalizedError {
        let message: String
        var errorDescription: String? { message }
    }
}

/// The graph: a column per level, its words' share marked known (green) and learning (amber),
/// tinted when your level counts them as known. Tap a column to pick that level. At accessibility
/// text sizes the columns become rows with bars across.
private struct LevelGraph: View {
    let bands: [LevelBand]
    let level: Int
    let lang: String
    let pick: (Int) -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        Group {
            if typeSize.isAccessibilitySize {
                VStack(spacing: 8) {
                    ForEach(bands) { column($0, across: true) }
                }
            } else {
                HStack(alignment: .bottom, spacing: 6) {
                    ForEach(bands) { column($0, across: false) }
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("\(lang) words by how common they are"))
    }

    private func column(_ b: LevelBand, across: Bool) -> some View {
        LevelColumn(band: b, counted: b.level <= level, selected: b.level == level, across: across) {
            pick(b.level)
        }
    }
}

private struct LevelColumn: View {
    let band: LevelBand
    /// Your level counts these words as known.
    let counted: Bool
    /// The level picked: this one and the ones before it count.
    let selected: Bool
    let across: Bool
    let action: () -> Void

    @ScaledMetric(relativeTo: .body) private var barHeight: CGFloat = 104

    private var percent: Int { Int((band.knownShare * 100).rounded()) }
    private var range: String { "\(band.from.formatted())–\(band.to.formatted())" }

    var body: some View {
        Button(action: action) {
            Group {
                if across {
                    HStack(spacing: 12) {
                        Text(band.level, format: .number)
                            .font(.title3.weight(.semibold))
                            .monospacedDigit()
                        VStack(alignment: .leading, spacing: 6) {
                            Text(range)
                                .font(.subheadline)
                                .monospacedDigit()
                            LevelBar(band: band, counted: counted, across: true)
                                .frame(height: 14)
                            Text("\(percent)% known")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                } else {
                    VStack(spacing: 4) {
                        Text("\(percent)%")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .monospacedDigit()
                        LevelBar(band: band, counted: counted, across: false)
                            .frame(width: 34, height: min(barHeight, 150))
                        Text(band.level, format: .number)
                            .font(.headline)
                        Text(band.to, format: .number)
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .monospacedDigit()
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            .padding(.vertical, 8)
            .padding(.horizontal, across ? 10 : 2)
            .background(counted ? Color.accentColor.opacity(0.1) : Color.clear, in: .rect(cornerRadius: 10, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .strokeBorder(selected ? Color.accentColor : Color.clear, lineWidth: 1.5)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Level \(band.level)"))
        .accessibilityValue(Text(spoken))
        .accessibilityHint(Text("Counts the words up to this level as known"))
        .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
        .accessibilityIdentifier("level.band.\(band.level)")
        .sensoryFeedback(.selection, trigger: selected)
    }

    private var spoken: String {
        let head = String(localized: "The \(band.to.formatted()) most common words.")
        let marked = band.learning > 0
            ? String(localized: "You marked \(band.known.formatted()) of these \(band.total.formatted()) known, \(band.learning.formatted()) learning.")
            : String(localized: "You marked \(band.known.formatted()) of these \(band.total.formatted()) known.")
        return head + " " + marked + (counted ? " " + String(localized: "Counted as known by your level.") : "")
    }
}

/// A band's bar: known from the bottom (or the start), learning on top of it, on a track tinted
/// with the accent colour when the level counts the band as known.
private struct LevelBar: View {
    let band: LevelBand
    let counted: Bool
    let across: Bool

    var body: some View {
        GeometryReader { g in
            let len = across ? g.size.width : g.size.height
            let k = len * band.knownShare
            let l = len * band.learningShare
            ZStack(alignment: across ? .leading : .bottom) {
                Rectangle().fill(counted ? Color.accentColor.opacity(0.35) : Color(.tertiarySystemFill))
                if across {
                    HStack(spacing: 0) {
                        Rectangle().fill(WordStatus.known.color).frame(width: k)
                        Rectangle().fill(WordStatus.learning.color).frame(width: l)
                    }
                } else {
                    VStack(spacing: 0) {
                        Rectangle().fill(WordStatus.learning.color).frame(height: l)
                        Rectangle().fill(WordStatus.known.color).frame(height: k)
                    }
                }
            }
        }
        .clipShape(.rect(cornerRadius: 6, style: .continuous))
        .animation(.default, value: band)
        .animation(.default, value: counted)
    }
}

private struct LegendKey: View {
    let fill: Color
    let text: LocalizedStringKey

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            RoundedRectangle(cornerRadius: 3).fill(fill).frame(width: 10, height: 10)
                .alignmentGuide(.firstTextBaseline) { $0[.bottom] }
            Text(text)
        }
    }
}

/// Lays its views out left to right, wrapping onto new lines.
struct FlowLayout: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, line: CGFloat = 0, widest: CGFloat = 0
        for v in subviews {
            let s = Self.size(of: v, width: width)
            if x > 0 && x + s.width > width {
                y += line + spacing
                x = 0
                line = 0
            }
            x += s.width + spacing
            line = max(line, s.height)
            widest = max(widest, x - spacing)
        }
        return CGSize(width: min(widest, width), height: y + line)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, line: CGFloat = 0
        for v in subviews {
            let s = Self.size(of: v, width: bounds.width)
            if x > bounds.minX && x + s.width > bounds.maxX {
                y += line + spacing
                x = bounds.minX
                line = 0
            }
            v.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(s))
            x += s.width + spacing
            line = max(line, s.height)
        }
    }

    /// A view's own size, but no wider than a line (a long word at a large text size wraps).
    private static func size(of v: LayoutSubview, width: CGFloat) -> CGSize {
        let s = v.sizeThatFits(.unspecified)
        guard s.width > width, width.isFinite else { return s }
        return v.sizeThatFits(ProposedViewSize(width: width, height: nil))
    }
}
