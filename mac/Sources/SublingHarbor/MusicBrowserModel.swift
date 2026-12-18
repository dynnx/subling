import AppKit
import SwiftUI

/// A page of the music browser.
enum MusicPage: Hashable {
    case search, home, charts, radio, recent, artists, albums, songs
    case item(MusicItem)

    var title: String {
        switch self {
        case .search: "Search"
        case .home: "Home"
        case .charts: "Top Charts"
        case .radio: "Radio"
        case .recent: "Recently Added"
        case .artists: "Artists"
        case .albums: "Albums"
        case .songs: "Songs"
        case .item(let i): i.title
        }
    }

    var symbol: String {
        switch self {
        case .search: "magnifyingglass"
        case .home: "house"
        case .charts: "chart.line.uptrend.xyaxis"
        case .radio: "dot.radiowaves.left.and.right"
        case .recent: "clock"
        case .artists: "music.mic"
        case .albums: "square.stack"
        case .songs: "music.note"
        case .item(let i): i.kind == .folder ? "folder" : i.kind == .artist ? "music.mic" : i.kind == .album ? "square.stack" : "music.note.list"
        }
    }
}

/// What the browser's window shows and does: who plays (Cider or the Music app), the playlists, the
/// song playing now.
@MainActor
final class MusicBrowserModel: ObservableObject {
    enum Player: String, CaseIterable, Identifiable {
        case cider = "Cider", music = "Apple Music"
        var id: String { rawValue }
    }

    @Published var player: Player {
        didSet {
            guard player != oldValue else { return }
            UserDefaults.standard.set(player.rawValue, forKey: "musicPlayer")
            page = .home
            path = []
            playlists = []
            reload()
        }
    }
    @Published var page: MusicPage? = .home { didSet { if page != oldValue { path = [] } } }
    @Published var path: [MusicItem] = []
    @Published var playlists: [MusicItem] = []
    @Published var searchText = ""
    @Published private(set) var song: Song?
    @Published private(set) var cover: NSImage?
    @Published var trouble: String?
    /// Goes up to load the pages again (Try Again, another player).
    @Published private(set) var round = 0

    let source: MusicSource
    let showLyrics: () -> Void
    let connectCider: () -> Void
    private let cider = CiderProvider()
    private let music = AppleMusicProvider()
    private var timer: Timer?
    private var coverKey: String?
    private var playing: Task<Void, Never>?

    var provider: MusicProvider { player == .cider ? cider : music }

    init(source: MusicSource, showLyrics: @escaping () -> Void, connectCider: @escaping () -> Void) {
        self.source = source
        self.showLyrics = showLyrics
        self.connectCider = connectCider
        let saved = UserDefaults.standard.string(forKey: "musicPlayer").flatMap(Player.init)
        // Cider when it is set up: it has all of Apple Music. The choice stays once made.
        player = saved ?? (MusicSource.ciderInstalled && source.ciderToken != nil ? .cider : .music)
        resume()
    }

    /// Follows what plays while the browser is on screen (`stop` when it goes away: no timer then).
    func resume() {
        guard timer == nil else { return }
        let t = Timer(timeInterval: 0.5, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.follow() }
        }
        t.tolerance = 0.1
        RunLoop.main.add(t, forMode: .common)
        timer = t
        follow()
    }

    func stop() {
        timer?.invalidate()
        timer = nil
    }

    private func follow() {
        if source.song != song { song = source.song }
        guard song?.key != coverKey else { return }
        coverKey = song?.key
        cover = nil
        if let s = song { Task { await loadCover(s) } }
    }

    private func loadCover(_ s: Song) async {
        var data: Data?
        if s.source == .music { data = await source.appleMusicArtwork() }
        if data == nil { data = await Lyrics.artwork(s) }
        guard coverKey == s.key, let data else { return }
        cover = NSImage(data: data)
    }

    func reload() {
        round += 1
        Task { await loadPlaylists() }
    }

    func loadPlaylists() async {
        let p = player
        guard let l = try? await provider.playlists(), p == player else { return }
        playlists = l
    }

    /// Runs something that plays; the last one asked for wins, and what goes wrong is said.
    func act(_ work: @escaping (MusicProvider) async throws -> Void) {
        let p = provider
        playing?.cancel()
        playing = Task {
            do {
                try await work(p)
                source.poll()
            } catch is CancellationError {} catch { if !Task.isCancelled { trouble = error.localizedDescription } }
        }
    }

    func play(_ i: MusicItem, shuffle: Bool = false) {
        if i.kind == .song { return act { try await $0.play([i], at: 0, in: nil) } }
        act { try await $0.play(i, shuffle: shuffle) }
    }

    func open(_ i: MusicItem) {
        switch i.kind {
        case .song, .station: play(i)
        case _ where i.link != nil: play(i)
        default: path.append(i)
        }
    }

    func openArtist(_ name: String) {
        let p = provider
        Task { if let a = try? await p.artist(named: Lyrics.mainArtist(name)) { path.append(a) } }
    }

    func isNow(_ i: MusicItem) -> Bool {
        guard let s = song, i.kind == .song else { return false }
        if s.source == .music, s.key == "am:" + i.id { return true }
        return s.title == i.title && s.artist == i.subtitle
    }
}

/// Covers, kept while the app runs.
@MainActor
enum CoverCache {
    private static let cache: NSCache<NSString, NSImage> = {
        let c = NSCache<NSString, NSImage>()
        c.countLimit = 600
        return c
    }()
    private static func key(_ i: MusicItem, _ px: Int, _ p: String) -> NSString { "\(p)|\(i.kind)|\(i.art ?? i.id)|\(px)" as NSString }

    static func ready(_ i: MusicItem, _ px: Int, _ p: MusicProvider) -> NSImage? { cache.object(forKey: key(i, px, p.name)) }

    static func load(_ i: MusicItem, _ px: Int, _ p: MusicProvider) async -> NSImage? {
        if let c = ready(i, px, p) { return c }
        guard let d = await p.image(i, px), let full = NSImage(data: d) else { return nil }
        // The Music app hands over the whole cover: keep it at the size shown.
        let img = full.size.width > CGFloat(px) * 1.5 ? small(full, px) : full
        cache.setObject(img, forKey: key(i, px, p.name))
        return img
    }

    private static func small(_ i: NSImage, _ px: Int) -> NSImage {
        guard i.size.width > 0 else { return i }
        let size = NSSize(width: px, height: Int(CGFloat(px) * i.size.height / i.size.width))
        guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size.width), pixelsHigh: Int(size.height), bitsPerSample: 8, samplesPerPixel: 4,
                                         hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return i }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        NSGraphicsContext.current?.imageInterpolation = .high
        i.draw(in: NSRect(origin: .zero, size: size))
        NSGraphicsContext.restoreGraphicsState()
        let out = NSImage(size: size)
        out.addRepresentation(rep)
        return out
    }
}
