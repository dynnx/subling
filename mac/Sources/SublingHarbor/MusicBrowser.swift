import AppKit
import SwiftUI

/// The music browser: the library, playlists and (through Cider) all of Apple Music, laid out the
/// way Mac music apps are. It lies over the lyrics, in their window (OverlayMusic.swift); Cider or
/// the Music app plays, and the lyrics follow the song.
@MainActor
final class MusicBrowser {
    let model: MusicBrowserModel
    /// Opaque, so the lyrics below never show through it while it slides.
    let cover = Cover()
    private let host: NSHostingController<MusicBrowserView>
    /// The page's name, for the window's title while the browser is up.
    var title = "Music"

    final class Cover: NSView {
        override var wantsUpdateLayer: Bool { true }
        override func updateLayer() { layer?.backgroundColor = NSColor.windowBackgroundColor.cgColor }
    }

    init(_ model: MusicBrowserModel) {
        self.model = model
        host = NSHostingController(rootView: MusicBrowserView(model: model))
        host.sceneBridgingOptions = [.toolbars, .title]
        host.sizingOptions = [] // the window's size is the window's
        cover.wantsLayer = true
        cover.autoresizingMask = [.width, .height]
        host.view.autoresizingMask = [.width, .height]
        cover.addSubview(host.view)
    }

    /// Slides up over the lyrics, or down off them.
    func slide(up: Bool, done: @escaping @MainActor () -> Void) {
        guard !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion, let layer = cover.layer, cover.bounds.height > 0 else { return done() }
        let far = -cover.bounds.height * (layer.isGeometryFlipped ? -1 : 1)
        let a = CABasicAnimation(keyPath: "transform.translation.y")
        a.fromValue = up ? far : 0
        a.toValue = up ? 0 : far
        a.duration = up ? 0.38 : 0.3
        a.timingFunction = up ? CAMediaTimingFunction(controlPoints: 0.2, 0.85, 0.25, 1) : CAMediaTimingFunction(controlPoints: 0.5, 0, 0.8, 0.4)
        a.fillMode = .both
        a.isRemovedOnCompletion = false
        CATransaction.begin()
        CATransaction.setCompletionBlock {
            MainActor.assumeIsolated {
                done()
                layer.removeAnimation(forKey: "slide")
            }
        }
        layer.add(a, forKey: "slide")
        CATransaction.commit()
    }
}

private let accent = Color(nsColor: .systemPink)

struct MusicBrowserView: View {
    @ObservedObject var model: MusicBrowserModel

    var body: some View {
        // The bar runs along the whole window, outside the split view: a page opened in there (an
        // album, an artist) takes all of its side, and the way back to the lyrics must stay.
        VStack(spacing: 0) {
            NavigationSplitView {
                sidebar.navigationSplitViewColumnWidth(min: 190, ideal: 220, max: 320)
            } detail: {
                NavigationStack(path: $model.path) {
                    MusicPageView(model: model, page: model.page ?? .home)
                        .id("\(model.page ?? .home)-\(model.round)")
                        .navigationDestination(for: MusicItem.self) { i in
                            MusicPageView(model: model, page: .item(i)).id("\(i.id)-\(model.round)")
                        }
                }
            }
            NowPlayingBar(model: model)
        }
        .tint(accent)
        .task { await model.loadPlaylists() }
        .alert("Subling couldn't do that", isPresented: Binding(get: { model.trouble != nil }, set: { if !$0 { model.trouble = nil } })) {
            Button("OK") {}
        } message: { Text(model.trouble ?? "") }
    }

    private var sidebar: some View {
        List(selection: $model.page) {
            row(.search)
            row(.home)
            row(.charts)
            if model.provider.hasRadio { row(.radio) }
            Section("Library") {
                row(.recent)
                row(.artists)
                row(.albums)
                row(.songs)
            }
            Section("Playlists") {
                OutlineGroup(model.playlists, children: \.children) { p in
                    Label(p.title, systemImage: MusicPage.item(p).symbol)
                        .lineLimit(1)
                        .listItemTint(accent)
                        .tag(MusicPage.item(p))
                        .contextMenu { if p.kind == .playlist { PlayMenu(model: model, item: p) } }
                }
            }
        }
        .listStyle(.sidebar)
        .safeAreaInset(edge: .bottom) {
            Picker("Play with", selection: $model.player) {
                ForEach(MusicBrowserModel.Player.allCases) { Text($0.rawValue).tag($0) }
            }
            .pickerStyle(.menu)
            .font(.callout)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity)
            .background(.bar)
            .help("Which app plays the music")
        }
    }

    private func row(_ p: MusicPage) -> some View { Label(p.title, systemImage: p.symbol).listItemTint(accent).tag(p) }
}

// MARK: - pages

/// Any page: loads what it shows, and says so when it can't.
struct MusicPageView: View {
    @ObservedObject var model: MusicBrowserModel
    let page: MusicPage
    @State private var shelves: [MusicShelf] = []
    @State private var items: [MusicItem] = []
    @State private var loading = true
    @State private var problem: String?
    @State private var filter = ""

    var body: some View {
        Group {
            if let problem {
                ContentUnavailableView {
                    Label("Can't Load \(page.title)", systemImage: "wifi.exclamationmark")
                } description: { Text(problem) } actions: {
                    Button("Try Again") { model.reload() }
                    if model.player == .cider {
                        Button("Open Cider") { openCider() }
                        Button("Connect to Cider…") { model.connectCider() }
                    }
                }
            } else { content }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .navigationTitle(page.title)
        .modifier(Searching(on: page == .search, text: $model.searchText))
        .modifier(Searching(on: filters, text: $filter, prompt: "Find in \(page.title)"))
        .task(id: page == .search ? model.searchText : "") { await load() }
    }

    private var filters: Bool { [.songs, .albums, .artists].contains(page) }

    @ViewBuilder private var content: some View {
        switch page {
        case .item(let i) where i.kind == .album || i.kind == .playlist:
            CollectionPage(model: model, item: i, songs: items, loading: loading)
        case .item(let i) where i.kind == .folder:
            CoverGrid(model: model, items: i.children ?? [])
        case .songs:
            ScrollView { SongList(model: model, songs: shown, album: nil, showAlbum: true).padding(.horizontal, 20).padding(.vertical, 12) }.overlay { waiting(items.isEmpty) }
        case .albums, .artists, .recent:
            CoverGrid(model: model, items: shown).overlay { waiting(items.isEmpty) }
        case .search where model.searchText.trimmingCharacters(in: .whitespaces).isEmpty:
            ContentUnavailableView("Search Music", systemImage: "magnifyingglass", description: Text("Songs, albums, artists and playlists, from Apple Music and your library."))
        default:
            ShelfPage(model: model, shelves: shelves).overlay { waiting(shelves.isEmpty) }
        }
    }

    private var shown: [MusicItem] {
        let f = filter.trimmingCharacters(in: .whitespaces)
        return f.isEmpty ? items : items.filter { $0.title.localizedStandardContains(f) || $0.subtitle.localizedStandardContains(f) || $0.album.localizedStandardContains(f) }
    }

    @ViewBuilder private func waiting(_ empty: Bool) -> some View {
        if empty {
            if loading { ProgressView() } else if page == .search { ContentUnavailableView.search(text: model.searchText) } else {
                ContentUnavailableView("Nothing Here Yet", systemImage: page.symbol)
            }
        }
    }

    private func load() async {
        let p = model.provider
        if page == .search {
            let t = model.searchText.trimmingCharacters(in: .whitespaces)
            guard !t.isEmpty else { shelves = []; return }
            loading = true
            try? await Task.sleep(for: .milliseconds(350)) // typing
            if Task.isCancelled { return }
        } else if !items.isEmpty || !shelves.isEmpty { return } // back on this page
        problem = nil
        loading = true
        do {
            let add: ([MusicItem]) -> Void = { items += $0 }
            switch page {
            case .home: shelves = try await p.home()
            case .charts: shelves = try await p.charts()
            case .radio: shelves = try await p.radio()
            case .search: shelves = try await p.search(model.searchText.trimmingCharacters(in: .whitespaces))
            case .recent: try await p.library(.album, recent: true, add)
            case .artists: try await p.library(.artist, recent: false, add)
            case .albums: try await p.library(.album, recent: false, add)
            case .songs: try await p.library(.song, recent: false, add)
            case .item(let i):
                if i.kind == .artist { shelves = try await p.artist(i) } else if i.kind != .folder { try await p.songs(in: i, add) }
            }
        } catch is CancellationError { return } catch {
            if Task.isCancelled { return }
            if items.isEmpty { problem = error.localizedDescription }
        }
        loading = false
    }

    private func openCider() {
        guard let u = NSWorkspace.shared.urlForApplication(withBundleIdentifier: MusicSource.ciderBundle) else { return }
        NSWorkspace.shared.openApplication(at: u, configuration: .init())
        Task {
            for _ in 0..<30 {
                try? await Task.sleep(for: .seconds(1))
                if await CiderAPI.answers() { return model.reload() }
            }
        }
    }
}

private struct Searching: ViewModifier {
    let on: Bool
    @Binding var text: String
    var prompt = "Artists, Songs, Albums and More"
    func body(content: Content) -> some View {
        if on { content.searchable(text: $text, placement: .toolbar, prompt: Text(prompt)) } else { content }
    }
}

/// Headed rows that scroll sideways: covers, or songs in columns.
struct ShelfPage: View {
    @ObservedObject var model: MusicBrowserModel
    let shelves: [MusicShelf]

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 26) {
                ForEach(shelves) { s in
                    VStack(alignment: .leading, spacing: 8) {
                        Text(s.title).font(.title2.bold()).padding(.horizontal, 24)
                        ScrollView(.horizontal, showsIndicators: false) {
                            if s.items.allSatisfy({ $0.kind == .song }) {
                                LazyHGrid(rows: Array(repeating: GridItem(.fixed(52), spacing: 0), count: min(4, s.items.count)), spacing: 20) {
                                    ForEach(Array(s.items.enumerated()), id: \.offset) { n, i in
                                        SongCell(model: model, songs: s.items, at: n, item: i).frame(width: 300)
                                    }
                                }
                                .padding(.horizontal, 24)
                            } else {
                                LazyHStack(alignment: .top, spacing: 18) {
                                    ForEach(Array(s.items.enumerated()), id: \.offset) { n, i in CoverCard(model: model, item: i, size: 168, list: s.items, at: n) }
                                }
                                .padding(.horizontal, 24)
                            }
                        }
                    }
                }
            }
            .padding(.vertical, 18)
        }
    }
}

struct CoverGrid: View {
    @ObservedObject var model: MusicBrowserModel
    let items: [MusicItem]

    var body: some View {
        ScrollView {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 158, maximum: 210), spacing: 20, alignment: .top)], alignment: .leading, spacing: 24) {
                ForEach(Array(items.enumerated()), id: \.offset) { n, i in CoverCard(model: model, item: i, size: 158, list: items, at: n) }
            }
            .padding(24)
        }
    }
}

/// An album or a playlist: its cover, Play and Shuffle, its songs.
struct CollectionPage: View {
    @ObservedObject var model: MusicBrowserModel
    let item: MusicItem
    let songs: [MusicItem]
    let loading: Bool

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                HStack(alignment: .bottom, spacing: 24) {
                    Cover(model: model, item: item, px: 520).frame(width: 232, height: 232).clipShape(.rect(cornerRadius: 10)).shadow(color: .black.opacity(0.25), radius: 14, y: 6)
                    VStack(alignment: .leading, spacing: 6) {
                        Text(item.title).font(.largeTitle.bold()).lineLimit(3)
                        if !item.subtitle.isEmpty {
                            if item.kind == .album {
                                Button(item.subtitle) { model.openArtist(item.subtitle) }.buttonStyle(.plain).font(.title2).foregroundStyle(accent)
                            } else { Text(item.subtitle).font(.title2).foregroundStyle(accent) }
                        }
                        if !item.about.isEmpty { Text(item.about).foregroundStyle(.secondary).lineLimit(3).help(item.about) }
                        Text(summary).font(.callout).foregroundStyle(.secondary)
                        HStack(spacing: 10) {
                            Button { model.play(item) } label: { Label("Play", systemImage: "play.fill").frame(width: 92) }.buttonStyle(.borderedProminent)
                            Button { model.play(item, shuffle: true) } label: { Label("Shuffle", systemImage: "shuffle").frame(width: 92) }.buttonStyle(.bordered)
                        }
                        .controlSize(.large)
                        .padding(.top, 8)
                        .disabled(songs.isEmpty)
                    }
                    Spacer(minLength: 0)
                }
                if songs.isEmpty {
                    Group { if loading { ProgressView() } else { Text("No songs in here yet.").foregroundStyle(.secondary) } }.frame(maxWidth: .infinity).padding(40)
                } else {
                    SongList(model: model, songs: songs, album: item, showAlbum: item.kind != .album)
                }
            }
            .padding(24)
        }
    }

    private var summary: String {
        guard !songs.isEmpty else { return " " }
        let m = Int(songs.reduce(0) { $0 + $1.duration } / 60)
        let time = m >= 60 ? "\(m / 60) hr \(m % 60) min" : "\(m) min"
        return "\(songs.count)\(loading ? "+" : "") \(songs.count == 1 ? "song" : "songs"), \(time)"
    }
}

// MARK: - parts

struct SongList: View {
    @ObservedObject var model: MusicBrowserModel
    let songs: [MusicItem]
    let album: MusicItem?
    let showAlbum: Bool

    var body: some View {
        LazyVStack(spacing: 0) {
            ForEach(Array(songs.enumerated()), id: \.offset) { n, s in
                SongRow(model: model, songs: songs, at: n, item: s, inside: album, showAlbum: showAlbum)
            }
        }
    }
}

struct SongRow: View {
    @ObservedObject var model: MusicBrowserModel
    let songs: [MusicItem]
    let at: Int
    let item: MusicItem
    let inside: MusicItem?
    let showAlbum: Bool
    @State private var hover = false

    var body: some View {
        let now = model.isNow(item)
        HStack(spacing: 12) {
            Button(action: play) {
                ZStack {
                    if showAlbum { Cover(model: model, item: item, px: 80).frame(width: 36, height: 36).clipShape(.rect(cornerRadius: 4)).overlay { if hover || now { Color.black.opacity(0.45).clipShape(.rect(cornerRadius: 4)) } } }
                    if hover { Image(systemName: "play.fill").foregroundStyle(showAlbum ? .white : accent) } else if now {
                        Image(systemName: "speaker.wave.2.fill").foregroundStyle(showAlbum ? .white : accent).symbolEffect(.variableColor, isActive: model.song?.playing == true)
                    } else if !showAlbum { Text("\(item.number > 0 ? item.number : at + 1)").foregroundStyle(.secondary).monospacedDigit() }
                }
                .frame(width: 36, height: 36)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Play \(item.title)")
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 5) {
                    Text(item.title).lineLimit(1).foregroundStyle(now ? AnyShapeStyle(accent) : AnyShapeStyle(.primary))
                    if item.explicit { Explicit() }
                }
                if showAlbum || item.subtitle != inside?.subtitle { Text(item.subtitle).font(.callout).foregroundStyle(.secondary).lineLimit(1) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if showAlbum { Text(item.album).foregroundStyle(.secondary).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading) }
            Text(clock(item.duration)).foregroundStyle(.secondary).monospacedDigit().frame(width: 48, alignment: .trailing)
        }
        .padding(.horizontal, 8)
        .frame(height: 48)
        .background(hover ? AnyShapeStyle(.quaternary.opacity(0.6)) : at % 2 == 0 ? AnyShapeStyle(.quaternary.opacity(0.25)) : AnyShapeStyle(.clear), in: .rect(cornerRadius: 6))
        .opacity(item.playable ? 1 : 0.4)
        .contentShape(.rect)
        .onHover { hover = $0 && item.playable }
        .onTapGesture(count: 2, perform: play)
        .contextMenu { PlayMenu(model: model, item: item, play: play) }
    }

    private func play() {
        guard item.playable else { return }
        model.act { try await $0.play(songs, at: at, in: inside) }
    }
}

/// A song on a shelf.
struct SongCell: View {
    @ObservedObject var model: MusicBrowserModel
    let songs: [MusicItem]
    let at: Int
    let item: MusicItem
    @State private var hover = false

    var body: some View {
        Button(action: play) {
            HStack(spacing: 10) {
                Cover(model: model, item: item, px: 96).frame(width: 44, height: 44).clipShape(.rect(cornerRadius: 5))
                    .overlay { if hover { ZStack { Color.black.opacity(0.45); Image(systemName: "play.fill").foregroundStyle(.white) }.clipShape(.rect(cornerRadius: 5)) } }
                VStack(alignment: .leading, spacing: 1) {
                    HStack(spacing: 5) {
                        Text(item.title).lineLimit(1).foregroundStyle(model.isNow(item) ? AnyShapeStyle(accent) : AnyShapeStyle(.primary))
                        if item.explicit { Explicit() }
                    }
                    Text(item.subtitle).font(.callout).foregroundStyle(.secondary).lineLimit(1)
                }
                Spacer(minLength: 0)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .onHover { hover = $0 }
        .contextMenu { PlayMenu(model: model, item: item, play: play) }
    }

    private func play() { model.act { try await $0.play(songs, at: at, in: nil) } }
}

/// A cover with its name: opens it; the button on it plays it.
struct CoverCard: View {
    @ObservedObject var model: MusicBrowserModel
    let item: MusicItem
    let size: CGFloat
    let list: [MusicItem]
    let at: Int
    @State private var hover = false

    var body: some View {
        let round = item.kind == .artist
        VStack(alignment: round ? .center : .leading, spacing: 6) {
            Button { model.open(item) } label: {
                Cover(model: model, item: item, px: 360)
                    .frame(width: size, height: size)
                    .clipShape(round ? AnyShape(Circle()) : AnyShape(.rect(cornerRadius: 8)))
                    .shadow(color: .black.opacity(0.18), radius: 5, y: 2)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(item.title)
            .overlay(alignment: .bottomLeading) {
                if hover, !round, item.kind != .folder {
                    Button { model.play(item) } label: {
                        Image(systemName: "play.fill").font(.system(size: 14)).foregroundStyle(.white).frame(width: 34, height: 34).background(.black.opacity(0.55), in: .circle)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Play \(item.title)")
                    .padding(8)
                }
            }
            VStack(alignment: round ? .center : .leading, spacing: 1) {
                Text(item.title).lineLimit(round ? 1 : 2).multilineTextAlignment(round ? .center : .leading)
                if !item.subtitle.isEmpty { Text(item.subtitle).font(.callout).foregroundStyle(.secondary).lineLimit(1) }
            }
        }
        .frame(width: size)
        .onHover { hover = $0 }
        .contextMenu { if item.kind != .artist, item.kind != .folder { PlayMenu(model: model, item: item) } }
    }
}

struct PlayMenu: View {
    @ObservedObject var model: MusicBrowserModel
    let item: MusicItem
    var play: (() -> Void)?

    var body: some View {
        if item.link != nil { Button("Open in Music") { model.play(item) } } else {
            Button("Play") { if let play { play() } else { model.play(item) } }
            if item.kind == .album || item.kind == .playlist { Button("Shuffle") { model.play(item, shuffle: true) } }
            if model.provider.canQueue, item.kind != .station {
                Button("Play Next") { model.act { try await $0.queue(item, next: true) } }
                Button("Play Last") { model.act { try await $0.queue(item, next: false) } }
            }
        }
        if item.kind == .song || item.kind == .album, !item.subtitle.isEmpty {
            Divider()
            Button("Go to Artist") { model.openArtist(item.subtitle) }
        }
    }
}

struct Cover: View {
    @ObservedObject var model: MusicBrowserModel
    let item: MusicItem
    let px: Int
    @State private var image: NSImage?

    var body: some View {
        ZStack {
            if let i = image ?? CoverCache.ready(item, px, model.provider) {
                Color.clear.overlay { Image(nsImage: i).resizable().aspectRatio(contentMode: .fill) }.clipped()
            } else {
                Rectangle().fill(.quaternary)
                Image(systemName: MusicPage.item(item).symbol).font(.system(size: px > 100 ? 34 : 14)).foregroundStyle(.tertiary)
            }
        }
        .task(id: "\(item.kind)\(item.id)\(item.art ?? "")") { image = await CoverCache.load(item, px, model.provider) }
        .accessibilityHidden(true)
    }
}

private struct Explicit: View {
    var body: some View {
        Image(systemName: "e.square.fill").font(.caption).foregroundStyle(.secondary).accessibilityLabel("Explicit")
    }
}

private func clock(_ t: Double) -> String {
    guard t > 0, t.isFinite else { return "" }
    let s = Int(t.rounded(.down))
    return s >= 3600 ? String(format: "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60) : String(format: "%d:%02d", s / 60, s % 60)
}

/// The song playing, along the bottom.
struct NowPlayingBar: View {
    @ObservedObject var model: MusicBrowserModel
    @State private var scrub: Double?

    var body: some View {
        if let s = model.song {
            HStack(spacing: 14) {
                HStack(spacing: 4) {
                    button("backward.fill", "Previous Song") { model.source.skip(next: false) }
                    button(s.playing ? "pause.fill" : "play.fill", s.playing ? "Pause" : "Play", big: true) { model.source.setPaused(s.playing) }
                    button("forward.fill", "Next Song") { model.source.skip(next: true) }
                }
                Group { if let c = model.cover { Image(nsImage: c).resizable().aspectRatio(contentMode: .fill) } else { Rectangle().fill(.quaternary) } }
                    .frame(width: 42, height: 42).clipShape(.rect(cornerRadius: 5))
                VStack(spacing: 2) {
                    Text(s.artist.isEmpty ? s.title : "\(s.title) — \(s.artist)").lineLimit(1).font(.callout.weight(.medium))
                    HStack(spacing: 8) {
                        Text(clock(scrub ?? s.position)).frame(width: 40, alignment: .trailing)
                        Slider(value: Binding(get: { min(scrub ?? s.position, max(1, s.duration)) }, set: { scrub = $0 }), in: 0...max(1, s.duration)) { down in
                            if !down, let t = scrub { model.source.seek(t); scrub = nil }
                        }
                        .controlSize(.mini)
                        .accessibilityLabel("Position in the song")
                        Text(clock(s.duration)).frame(width: 40, alignment: .leading)
                    }
                    .font(.caption).foregroundStyle(.secondary).monospacedDigit()
                }
                button("quote.bubble", "Show the Lyrics", action: model.showLyrics)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(.bar)
            .overlay(alignment: .top) { Divider() }
        }
    }

    private func button(_ symbol: String, _ name: String, big: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) { Image(systemName: symbol).font(.system(size: big ? 20 : 15)).frame(width: 34, height: 34).contentShape(.rect) }
            .buttonStyle(.plain)
            .help(name)
            .accessibilityLabel(name)
    }
}
