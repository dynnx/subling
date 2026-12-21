import SwiftUI
import UIKit

/// Words → Saved Lines: subtitle lines, grouped by video. Tap one to study it (every word opens
/// the lookup card), then watch it again from that line in Watch.
struct BookmarksTab: View {
    @State private var search = ""
    @Environment(AppModel.self) private var model
    @Environment(\.openTab) private var openTab
    @State private var deleted = 0
    @State private var opened = 0
    @State private var studying: Bookmark?

    private var query: String { search.trimmingCharacters(in: .whitespaces) }

    private var groups: [AppModel.VideoGroup] {
        let q = query
        let all = model.bookmarkGroups
        guard !q.isEmpty else { return all }
        return all.compactMap { g in
            let titleHit = g.title.localizedCaseInsensitiveContains(q)
            let items = titleHit ? g.items : g.items.filter {
                $0.text.range(of: q, options: [.caseInsensitive, .diacriticInsensitive]) != nil
                    || $0.translation.range(of: q, options: [.caseInsensitive, .diacriticInsensitive]) != nil
            }
            return items.isEmpty ? nil : AppModel.VideoGroup(key: g.key, title: g.title, site: g.site, items: items)
        }
    }

    var body: some View {
        let groups = groups
        WideList {
            ForEach(groups) { g in
                Section {
                    VideoHeader(group: g)
                    ForEach(g.items) { b in
                        BookmarkRow(bookmark: b)
                            .contentShape(.rect)
                            .onTapGesture { studying = b }
                            .accessibilityAddTraits(.isButton)
                            // The menu's main items, for VoiceOver's Actions rotor.
                            .accessibilityAction(named: Text("Watch from \(Bookmark.clock(b.time))")) { open(b) }
                            .accessibilityAction(named: Text("Copy Line")) { UIPasteboard.general.string = b.text }
                            .swipeActions(edge: .leading, allowsFullSwipe: true) {
                                Button { open(b) } label: { Label("Watch", systemImage: "play.fill") }.tint(.accentColor)
                            }
                            .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                                Button(role: .destructive) { remove([b.id]) } label: { Label("Delete", systemImage: "trash") }
                            }
                            .contextMenu { menu(b) } preview: { BookmarkPreview(bookmark: b) }
                    }
                }
            }
            if groups.isEmpty { emptyState.listRowBackground(Color.clear) }
        }
        .listSectionSpacing(.compact)
        .contentMargins(.top, 8, for: .scrollContent)
        .navigationTitle("Saved Lines")
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .automatic), prompt: "Search saved lines")
        .autocorrectionDisabled()
        .textInputAutocapitalization(.never)
        .sensoryFeedback(.success, trigger: deleted)
        .sensoryFeedback(.impact(weight: .light), trigger: opened)
        .sheet(item: $studying) { b in
            StudySheet(
                title: b.title.isEmpty ? String(localized: "Saved Line") : b.title,
                params: [("s", b.text), ("t", b.translation), ("l", b.lang), ("title", b.title), ("time", String(b.time)), ("url", b.url.absoluteString)],
                watchLabel: String(localized: "Watch from \(Bookmark.clock(b.time))"),
                watch: { open(b) }
            )
        }
    }

    @ViewBuilder
    private var emptyState: some View {
        if !query.isEmpty {
            ContentUnavailableView.search(text: query)
        } else {
            ContentUnavailableView {
                Label("No Saved Lines", systemImage: "bookmark")
            } description: {
                Text("Tap the bookmark next to a subtitle line to save it. Saved lines show here, ready to play again from that moment.")
            } actions: {
                Button("Start Watching") { openTab(.watch) }
                    .buttonStyle(.borderedProminent)
            }
        }
    }

    @ViewBuilder
    private func menu(_ b: Bookmark) -> some View {
        Button { open(b) } label: { Label("Watch from \(Bookmark.clock(b.time))", systemImage: "play") }
        Button { studying = b } label: { Label("Look Up Words", systemImage: "character.book.closed") }
        Button { UIPasteboard.general.string = b.text } label: { Label("Copy Line", systemImage: "doc.on.doc") }
        if !b.translation.isEmpty {
            Button { UIPasteboard.general.string = b.translation } label: { Label("Copy Translation", systemImage: "text.bubble") }
        }
        ShareLink(item: b.openURL, subject: Text(b.title), message: Text(b.text)) {
            Label("Share", systemImage: "square.and.arrow.up")
        }
        Divider()
        Button(role: .destructive) { remove([b.id]) } label: { Label("Delete", systemImage: "trash") }
    }

    private func open(_ b: Bookmark) {
        opened += 1
        openTab(.watch)
        model.open(b)
    }

    private func remove(_ ids: [String]) {
        withAnimation { model.removeBookmarks(ids) }
        deleted += 1
    }
}

/// The video its lines are from, as the first row of its section.
private struct VideoHeader: View {
    let group: AppModel.VideoGroup
    @Environment(\.dynamicTypeSize) private var typeSize

    private var siteName: String { VideoSite.name(group.site, url: group.items.first?.url) }

    var body: some View {
        HStack(spacing: 12) {
            // The newest line with a frame of its own stands for the video.
            if !typeSize.isAccessibilitySize, let b = group.items.last(where: { $0.thumb != nil }) ?? group.items.first {
                BookmarkThumb(bookmark: b).frame(width: 80, height: 45)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(group.title.isEmpty ? siteName : group.title)
                    .font(.headline)
                    .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
                Text([group.title.isEmpty ? "" : siteName, group.items.count == 1 ? String(localized: "1 line") : String(localized: "\(group.items.count) lines")].filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 2)
        .fullSeparator()
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

struct BookmarkRow: View {
    let bookmark: Bookmark
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        // At accessibility text sizes the time goes above the line, which then has the full width.
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 12))
        layout {
            Text(Bookmark.clock(bookmark.time))
                .font(.footnote.weight(.medium))
                .monospacedDigit()
                .foregroundStyle(.tint)
                .frame(minWidth: 40, alignment: .leading)
            VStack(alignment: .leading, spacing: 2) {
                Text(bookmark.text.isEmpty ? String(localized: "Line at \(Bookmark.clock(bookmark.time))") : bookmark.text)
                    .lineLimit(typeSize.isAccessibilitySize ? nil : 3)
                    .environment(\.layoutDirection, Language.byCode[bookmark.lang]?.rtl == true ? .rightToLeft : .leftToRight)
                if !bookmark.translation.isEmpty {
                    Text(bookmark.translation)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(Text(spoken))
        .accessibilityHint(Text("Opens the line to look up its words"))
    }

    /// The line, its translation and its time, leaving out what is empty.
    private var spoken: String {
        let at = String(localized: "At \(Bookmark.clock(bookmark.time))")
        return [bookmark.text, bookmark.translation, at].filter { !$0.isEmpty }.joined(separator: ". ")
    }
}

/// The frame saved with the line; YouTube's still for videos saved without one; else a plain tile.
private struct BookmarkThumb: View {
    let bookmark: Bookmark

    var body: some View {
        Color(white: 0.17)
            .overlay {
                if let data = bookmark.thumbData, let img = UIImage(data: data) {
                    Image(uiImage: img).resizable().scaledToFill()
                } else if let still = bookmark.youTubeStill, !LaunchOptions.demo {
                    AsyncImage(url: still, transaction: Transaction(animation: .easeOut(duration: 0.2))) { phase in
                        if let img = phase.image { img.resizable().scaledToFill() } else { placeholder }
                    }
                } else {
                    placeholder
                }
            }
            .clipShape(.rect(cornerRadius: 8, style: .continuous))
            .overlay { RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(Color.primary.opacity(0.06), lineWidth: 0.5) }
            .accessibilityHidden(true)
    }

    private var placeholder: some View {
        Image(systemName: "play.fill")
            .font(.body)
            .dynamicTypeSize(...DynamicTypeSize.xLarge)
            .foregroundStyle(.white.opacity(0.8))
    }
}

private struct BookmarkPreview: View {
    let bookmark: Bookmark

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            BookmarkThumb(bookmark: bookmark)
                .aspectRatio(16 / 9, contentMode: .fit)
                .frame(width: 300)
            VStack(alignment: .leading, spacing: 4) {
                Text(bookmark.text).font(.headline)
                if !bookmark.translation.isEmpty {
                    Text(bookmark.translation).font(.subheadline).foregroundStyle(.secondary)
                }
                if !bookmark.title.isEmpty {
                    Text(bookmark.title).font(.footnote).foregroundStyle(.tertiary).lineLimit(1)
                }
            }
        }
        .padding(16)
        .frame(width: 332, alignment: .leading)
    }
}
