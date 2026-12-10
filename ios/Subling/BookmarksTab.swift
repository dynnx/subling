import SwiftUI
import UIKit

/// Saved subtitle lines, grouped by video. Tap one to study it (every word opens the lookup card),
/// then watch it again from that line in Watch.
struct BookmarksTab: View {
    /// Set when shown inside Library: the Words | Bookmarks control goes in the title bar.
    var section: Binding<LibrarySection>? = nil
    @Environment(AppModel.self) private var model
    @Environment(\.openTab) private var openTab
    @State private var search = ""
    @State private var deleted = 0
    @State private var opened = 0
    @State private var studying: Bookmark?

    private var groups: [AppModel.VideoGroup] {
        let q = search.trimmingCharacters(in: .whitespaces)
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
        NavigationStack {
            List {
                ForEach(groups) { g in
                    Section {
                        ForEach(g.items) { b in
                            BookmarkRow(bookmark: b)
                                .contentShape(.rect)
                                .onTapGesture { studying = b }
                                .accessibilityAddTraits(.isButton)
                                // The menu's main items, for VoiceOver's Actions rotor.
                                .accessibilityAction(named: Text("Watch from \(Bookmark.clock(b.time))")) { open(b) }
                                .accessibilityAction(named: Text("Copy Line")) { UIPasteboard.general.string = b.text }
                                .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                                    Button(role: .destructive) { remove([b.id]) } label: { Label("Delete", systemImage: "trash") }
                                }
                                .contextMenu { menu(b) } preview: { BookmarkPreview(bookmark: b) }
                        }
                    } header: {
                        VideoHeader(group: g)
                    }
                }
            }
            .listStyle(.insetGrouped)
            .overlay { emptyState(isEmpty: groups.isEmpty) }
            .navigationTitle("Bookmarks")
            .navigationBarTitleDisplayMode(section == nil ? .automatic : .inline)
            .toolbar {
                if let section {
                    ToolbarItem(placement: .principal) { LibraryPicker(section: section) }
                }
            }
            .modifier(SearchIfAny(hasItems: model.bookmarkCount > 0, text: $search))
            .refreshable { if model.connected { await model.sync() } }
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
    }

    @ViewBuilder
    private func emptyState(isEmpty: Bool) -> some View {
        if isEmpty {
            if !search.isEmpty {
                ContentUnavailableView.search(text: search)
            } else {
                ContentUnavailableView {
                    Label("No Bookmarks", systemImage: "bookmark")
                } description: {
                    Text("Tap the bookmark next to a subtitle line to save it. Saved lines show here, ready to play again from that moment.")
                } actions: {
                    Button("Start Watching") { openTab(.watch) }
                        .buttonStyle(.borderedProminent)
                }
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

/// A search field only once there is something to search.
private struct SearchIfAny: ViewModifier {
    let hasItems: Bool
    @Binding var text: String

    func body(content: Content) -> some View {
        if hasItems { content.searchable(text: $text, prompt: "Search lines") } else { content }
    }
}

private struct VideoHeader: View {
    let group: AppModel.VideoGroup

    private var siteName: String {
        switch group.site.lowercased() {
        case "youtube": "YouTube"
        case "netflix": "Netflix"
        case "", "generic":
            if let url = group.items.first?.url, url.isFileURL { String(localized: "On This iPhone") }
            else { group.items.first?.url.host()?.replacingOccurrences(of: "www.", with: "") ?? "" }
        default: group.site.prefix(1).uppercased() + group.site.dropFirst()
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(group.title.isEmpty ? siteName : group.title)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.primary)
                .lineLimit(2)
            if !group.title.isEmpty && !siteName.isEmpty {
                Text(siteName)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
        .textCase(nil)
        .padding(.bottom, 2)
    }
}

struct BookmarkRow: View {
    let bookmark: Bookmark
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        // At accessibility text sizes the frame goes above the line, which then has the full width.
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(alignment: .top, spacing: 12))
        layout {
            BookmarkThumb(bookmark: bookmark)
                .frame(width: 104, height: 58.5)
            VStack(alignment: .leading, spacing: 3) {
                Group {
                    if bookmark.text.isEmpty {
                        Text("Line at \(Bookmark.clock(bookmark.time))")
                    } else {
                        Text(bookmark.text)
                    }
                }
                .font(.body)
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
        .padding(.vertical, 2)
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
        ZStack(alignment: .bottomTrailing) {
            Group {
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
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipped()

            Text(Bookmark.clock(bookmark.time))
                .font(.caption2.weight(.semibold))
                .monospacedDigit()
                .foregroundStyle(.white)
                .padding(.horizontal, 5)
                .padding(.vertical, 2)
                .background(.black.opacity(0.72), in: .rect(cornerRadius: 4, style: .continuous))
                .padding(4)
                // The tile has a fixed size: the time badge mustn't outgrow it at large text sizes.
                .dynamicTypeSize(...DynamicTypeSize.xLarge)
        }
        .clipShape(.rect(cornerRadius: 8, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(Color.primary.opacity(0.06), lineWidth: 0.5))
        .accessibilityHidden(true)
    }

    private var placeholder: some View {
        // A dark tile reads as a video frame in light and dark mode alike.
        ZStack {
            Color(white: 0.17)
            Image(systemName: "play.fill")
                .font(.title3)
                .dynamicTypeSize(...DynamicTypeSize.xLarge)
                .foregroundStyle(.white.opacity(0.8))
        }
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
