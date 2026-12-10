import SwiftUI

/// Check Your Level, as on the browser's words page: 48 words from very common to rare (the
/// engine's `words.levelSample`); tick the ones you know. The engine estimates how many words of
/// the language you know and marks the common ones known (`words.levelApply`: every band you know
/// 80% or more of, and the ticked words), with an undo (`words.knowTop.undo`).
struct LevelCheckSheet: View {
    let lang: String
    let native: String
    @Environment(\.dismiss) private var dismiss

    private struct Band { let from: Int, to: Int, words: [String] }
    private enum Phase: Equatable { case loading, test, saving, result, failed(String) }

    @State private var phase = Phase.loading
    @State private var bands: [Band] = []
    @State private var order: [String] = []
    @State private var ticked: Set<String> = []
    @State private var estimate = 0
    @State private var marked = 0
    @State private var added = 0

    private var name: String { Language.displayName(lang) }

    var body: some View {
        NavigationStack {
            content
                .navigationTitle("Your Level")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        if phase != .result { Button("Cancel") { dismiss() } }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        if phase == .test {
                            Button("Done") { Task { await apply() } }
                                .accessibilityIdentifier("level.done")
                        } else if phase == .result {
                            Button("Done") { dismiss() }
                                .accessibilityIdentifier("level.close")
                        }
                    }
                }
        }
        .task { await load() }
    }

    @ViewBuilder private var content: some View {
        switch phase {
        case .loading, .saving:
            ProgressView(phase == .loading ? "Picking \(name) words…" : "Marking your words…")
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .failed(let message):
            ContentUnavailableView("No Level Check", systemImage: "character.book.closed", description: Text(message))
        case .test:
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Which of these \(name) words do you know?")
                            .font(.title3.weight(.semibold))
                        Text("Tick the ones you know the meaning of, without guessing: a word marked known loses its underline and translation. They go from very common to rare.")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                    FlowLayout(spacing: 8) {
                        ForEach(order, id: \.self) { w in
                            WordChip(word: w, on: ticked.contains(w)) {
                                if ticked.contains(w) { ticked.remove(w) } else { ticked.insert(w) }
                            }
                        }
                    }
                    Text("\(ticked.count) of \(order.count) ticked")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .monospacedDigit()
                        .accessibilityIdentifier("level.count")
                }
                .padding()
            }
            .background(Color(.systemGroupedBackground))
        case .result:
            VStack(spacing: 14) {
                Text("About \(estimate.formatted()) \(name) words")
                    .font(.title2.weight(.bold))
                    .multilineTextAlignment(.center)
                    .accessibilityIdentifier("level.estimate")
                Text(resultText)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                if added > 0 {
                    Button("Undo") { Task { await undo() } }
                        .buttonStyle(.bordered)
                        .accessibilityIdentifier("level.undo")
                }
            }
            .padding(24)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private var resultText: String {
        if marked > 0 {
            return added > 0
                ? String(localized: "The \(marked.formatted()) most common \(name) words are now marked known, with the ones you ticked.")
                : String(localized: "You had the \(marked.formatted()) most common \(name) words already.")
        }
        if added > 0 {
            return String(localized: "The words you ticked are marked known. The most common words stay new, with their translations: they are the ones to learn first.")
        }
        return String(localized: "Nothing was marked known. The most common words keep their translations: they are the ones to learn first.")
    }

    private func load() async {
        guard phase == .loading else { return }
        do {
            let r = try await SublingRuntime.shared.send(["type": "words.levelSample", "lang": lang, "native": native])
            let list = (r?["bands"]?.arrayValue ?? []).map { b in
                Band(from: Int(b["from"]?.int64Value ?? 0), to: Int(b["to"]?.int64Value ?? 0),
                     words: (b["words"]?.arrayValue ?? []).compactMap(\.stringValue))
            }
            guard !list.isEmpty else { throw LevelError(message: String(localized: "There is no word list for \(name) yet.")) }
            bands = list
            ticked = Set((r?["bands"]?.arrayValue ?? []).flatMap { ($0["known"]?.arrayValue ?? []).compactMap(\.stringValue) })
            order = list.flatMap(\.words).shuffled()
            phase = .test
        } catch {
            phase = .failed(error.localizedDescription)
        }
    }

    private func apply() async {
        phase = .saving
        let sent: [[String: Any]] = bands.map { b in
            ["from": b.from, "to": b.to, "shown": b.words.count, "known": b.words.filter { ticked.contains($0) }.count]
        }
        do {
            let r = try await SublingRuntime.shared.send(["type": "words.levelApply", "lang": lang, "bands": sent, "words": Array(ticked)])
            estimate = Int(r?["estimate"]?.int64Value ?? 0)
            marked = Int(r?["mark"]?.int64Value ?? 0)
            added = Int(r?["added"]?.int64Value ?? 0)
            phase = .result
        } catch {
            phase = .failed(error.localizedDescription)
        }
    }

    private func undo() async {
        _ = try? await SublingRuntime.shared.send(["type": "words.knowTop.undo", "lang": lang])
        dismiss()
    }

    private struct LevelError: LocalizedError {
        let message: String
        var errorDescription: String? { message }
    }
}

/// One word to tick: a capsule, filled with the accent colour when ticked.
private struct WordChip: View {
    let word: String
    let on: Bool
    let toggle: () -> Void

    var body: some View {
        Button(action: toggle) {
            Text(word)
                .font(.body)
                .padding(.horizontal, 14)
                .padding(.vertical, 7)
                .foregroundStyle(on ? Color.white : Color.primary)
                .background(on ? Color.accentColor : Color(.secondarySystemGroupedBackground), in: .capsule)
                .overlay(Capsule().strokeBorder(on ? Color.clear : Color(.separator), lineWidth: 0.5))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
        .accessibilityIdentifier("level.word")
        .sensoryFeedback(.selection, trigger: on)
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
