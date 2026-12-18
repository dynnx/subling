import AppKit

/// A song playing in Apple Music (the Music app) or in Cider: what it is and where it is.
struct Song: Equatable {
    var key: String // the song itself (same song, same key)
    var title: String
    var artist: String
    var album: String
    var duration: Double
    var position: Double
    var playing: Bool
    var artwork: URL?
    var source: Source
    var catalogId: String? // its number in Apple Music's catalogue (Cider says it)
    /// When `position` was true: between two looks the song's clock runs on here.
    var at = Date()

    /// Where the song is now, counted on from the last look.
    var positionNow: Double {
        guard playing else { return position }
        let t = position + Date().timeIntervalSince(at)
        return duration > 0 ? min(t, duration) : t
    }

    enum Source: String { case music = "Apple Music", cider = "Cider" }
}

/// Follows Apple Music and Cider and plays, pauses and seeks them. It looks once a second while a song
/// plays (the clock runs on between looks), every 2 seconds while Cider waits, and every 5 seconds
/// otherwise: Apple Music says itself when it plays, pauses or changes song (its "playerInfo"
/// notification), and Subling looks at once then, and when either app opens or quits.
///
/// - Apple Music (the Music app): AppleScript. macOS asks once whether Subling may control Music.
/// - Cider: its local API on port 10767 (Cider → Settings → Connectivity). Cider asks apps for an
///   access key unless that is turned off; the key is kept in this app's preferences.
///
/// Neither app is ever started by Subling: a player that isn't running is skipped.
@MainActor
final class MusicSource {
    nonisolated static let musicBundle = "com.apple.Music"
    nonisolated static let ciderBundle = "sh.cider.genten.mac"
    static let ciderBase = "http://127.0.0.1:10767"

    private(set) var song: Song?
    /// Why a running player can't be followed (no permission, no Cider key), for the menu.
    private(set) var problem: String?
    /// What fixes `problem`: a button in the menu and in Settings → Connections.
    enum Fix { case askMusic, openAutomation, connectCider }
    private(set) var fix: Fix?
    /// Music would ask macOS's question now: Subling says why first (called once per launch).
    var onNeedsMusicOK: (() -> Void)?
    private var toldNeedsOK = false
    var enabled = true { didSet { if !enabled { apply(nil, problem: nil) } } }
    /// Called after every poll: `true` when the song changed.
    var onChange: ((Bool) -> Void)?

    private var timer: Timer?
    private var every: TimeInterval = 0
    private var busy = false
    private var again = false
    private var listener: MusicListener?
    private var lastAppleMusicError: Int?
    private let scripts = AppleScriptRunner()

    var ciderToken: String? {
        get { UserDefaults.standard.string(forKey: "ciderToken").flatMap { $0.isEmpty ? nil : $0 } }
        set { UserDefaults.standard.set(newValue ?? "", forKey: "ciderToken") }
    }

    static func running(_ bundle: String) -> Bool {
        !NSRunningApplication.runningApplications(withBundleIdentifier: bundle).isEmpty
    }

    static var ciderInstalled: Bool { NSWorkspace.shared.urlForApplication(withBundleIdentifier: ciderBundle) != nil }

    func start() {
        listener = MusicListener { [weak self] in self?.pollSoon() }
        poll()
    }

    /// How often to look, from what plays.
    private func schedule() {
        let want: TimeInterval = song?.playing == true ? 1 : Self.running(Self.ciderBundle) ? 2 : 5
        guard want != every || timer == nil else { return }
        every = want
        timer?.invalidate()
        let t = Timer(timeInterval: want, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.poll() }
        }
        t.tolerance = want * 0.15
        RunLoop.main.add(t, forMode: .common)
        timer = t
    }

    /// Something happened (a notification, a press in Subling): look again in a moment.
    func pollSoon(_ wait: TimeInterval = 0.15) {
        DispatchQueue.main.asyncAfter(deadline: .now() + wait) { [weak self] in self?.poll() }
    }

    func poll() {
        guard enabled else { return }
        guard !busy else {
            again = true // asked while looking: once more right after, with what changed since
            return
        }
        busy = true
        Task {
            var found: [Song] = []
            var problems: [(String, Fix)] = []
            if Self.running(Self.ciderBundle) {
                switch await cider() {
                case .song(let s): found.append(s)
                case .problem(let p, let f): problems.append((p, f))
                case .nothing: break
                }
            }
            if Self.running(Self.musicBundle) {
                switch await appleMusic() {
                case .song(let s): found.append(s)
                case .problem(let p, let f): problems.append((p, f))
                case .nothing: break
                }
            }
            busy = false
            // The one playing wins; then the one Subling already follows; then any.
            let pick = found.first { $0.playing } ?? found.first { $0.key == song?.key } ?? found.first
            apply(pick, problem: problems.first)
            if fix == .askMusic, !toldNeedsOK {
                toldNeedsOK = true
                onNeedsMusicOK?()
            }
            schedule()
            if again {
                again = false
                poll()
            }
        }
    }

    private func apply(_ s: Song?, problem: (String, Fix)?) {
        self.problem = s == nil ? problem?.0 : nil
        fix = s == nil ? problem?.1 : nil
        let changed = s?.key != song?.key || s?.source != song?.source
        song = s
        onChange?(changed)
    }

    // MARK: control

    func seek(_ t: Double) {
        guard let s = song else { return }
        song?.position = t
        song?.at = Date()
        pollSoon(0.6)
        switch s.source {
        case .music:
            scripts.run("tell application \"Music\" to set player position to \(String(format: "%.3f", max(0, t)))")
        case .cider:
            ciderPost("/api/v1/playback/seek", ["position": max(0, t)])
        }
    }

    func setPaused(_ p: Bool) {
        guard let s = song else { return }
        song?.position = s.positionNow
        song?.at = Date()
        song?.playing = !p
        pollSoon(0.6)
        switch s.source {
        case .music: scripts.run("tell application \"Music\" to \(p ? "pause" : "play")")
        case .cider: ciderPost(p ? "/api/v1/playback/pause" : "/api/v1/playback/play", nil)
        }
    }

    /// The next song, or the previous one (from a few seconds in: this one from its start, as the
    /// players' own buttons do).
    func skip(next: Bool) {
        guard let s = song else { return }
        pollSoon(0.6)
        switch s.source {
        case .music: scripts.run("tell application \"Music\" to \(next ? "next track" : "back track")")
        case .cider: ciderPost("/api/v1/playback/\(next ? "next" : "previous")", nil)
        }
    }

    // MARK: Apple Music

    private enum Found { case song(Song), problem(String, Fix), nothing }

    /// Saved once the person said yes or no to macOS's question about Music, or chose to be asked.
    static let musicAskedKey = "musicAsked"
    static var musicAsked: Bool {
        get { UserDefaults.standard.bool(forKey: musicAskedKey) }
        set { UserDefaults.standard.set(newValue, forKey: musicAskedKey) }
    }

    /// Ask Music now: macOS shows its question (after Subling has said why).
    func askMusic() {
        Self.musicAsked = true
        poll()
    }

    /// The Automation pane of System Settings, where Subling can be allowed to control Music.
    static func openAutomationSettings() {
        if let u = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Automation") { NSWorkspace.shared.open(u) }
    }

    private static let script = """
    tell application "Music"
        if player state is stopped then return ""
        try
            set t to current track
            set d to (ASCII character 31)
            return (persistent ID of t) & d & (name of t) & d & (artist of t) & d & (album of t) & d & ((duration of t) as string) & d & ((player position) as string) & d & ((player state) as string)
        on error
            return ""
        end try
    end tell
    """

    private func appleMusic() async -> Found {
        if !Self.musicAsked {
            // Never macOS's question out of nowhere: when it would come, Subling says why first.
            switch await scripts.permission(Self.musicBundle) {
            case -1744: return .problem("Subling needs your OK to read what Music plays", .askMusic)
            case -600: return .nothing // Music just quit
            default: Self.musicAsked = true // allowed, or said no before
            }
        }
        let r = await scripts.result(Self.script, keep: true)
        if let err = r.error {
            // -1743: the person said no (or hasn't been asked yet in a way that stuck).
            if err == -1743 { return .problem("Allow Subling to control Music in System Settings", .openAutomation) }
            return .nothing
        }
        guard let text = r.text, !text.isEmpty else { return .nothing }
        let f = text.components(separatedBy: "\u{1F}")
        guard f.count >= 7 else { return .nothing }
        let num = { (s: String) in Double(s.replacingOccurrences(of: ",", with: ".")) ?? 0 }
        return .song(Song(key: "am:" + f[0], title: f[1], artist: f[2], album: f[3], duration: num(f[4]),
                          position: num(f[5]), playing: f[6] == "playing", artwork: nil, source: .music))
    }

    /// The cover of the song playing in Apple Music, from Music itself (JPEG or PNG bytes).
    func appleMusicArtwork() async -> Data? {
        guard Self.running(Self.musicBundle) else { return nil }
        let d = await scripts.data("tell application \"Music\" to get raw data of artwork 1 of current track")
        guard let d, d.count > 100, d.count < 8_000_000 else { return nil }
        return d
    }

    // MARK: Cider

    private func ciderRequest(_ path: String, method: String = "GET", body: [String: Any]? = nil) -> URLRequest? {
        guard let url = URL(string: Self.ciderBase + path) else { return nil }
        var req = URLRequest(url: url, timeoutInterval: 2)
        req.httpMethod = method
        if let t = ciderToken { req.setValue(t, forHTTPHeaderField: "apptoken") }
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try? JSONSerialization.data(withJSONObject: body)
        }
        return req
    }

    private func ciderPost(_ path: String, _ body: [String: Any]?) {
        guard let req = ciderRequest(path, method: "POST", body: body ?? [:]) else { return }
        Task { _ = try? await URLSession.shared.data(for: req) }
    }

    private func cider() async -> Found {
        guard let req = ciderRequest("/api/v1/playback/now-playing"),
              let (data, res) = try? await URLSession.shared.data(for: req),
              let http = res as? HTTPURLResponse else { return .nothing }
        if http.statusCode == 403 {
            return .problem(ciderToken == nil
                ? "Cider asks for an access key: menu → Connect to Cider…"
                : "Cider didn't accept the access key: menu → Connect to Cider…", .connectCider)
        }
        guard http.statusCode == 200,
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let info = obj["info"] as? [String: Any],
              let name = info["name"] as? String, !name.isEmpty else { return .nothing }
        var playing = false
        if let r2 = ciderRequest("/api/v1/playback/is-playing"),
           let (d2, _) = try? await URLSession.shared.data(for: r2),
           let o2 = try? JSONSerialization.jsonObject(with: d2) as? [String: Any] {
            playing = (o2["is_playing"] as? Bool) ?? false
        }
        let params = info["playParams"] as? [String: Any]
        let catalogId = [params?["catalogId"], params?["id"]].lazy.compactMap { $0 as? String }.first { !$0.isEmpty && $0.allSatisfy(\.isNumber) }
        let id = (params?["id"] as? String) ?? (info["isrc"] as? String) ?? name
        var art: URL?
        if let a = info["artwork"] as? [String: Any], let u = a["url"] as? String {
            art = URL(string: u.replacingOccurrences(of: "{w}", with: "600").replacingOccurrences(of: "{h}", with: "600"))
        }
        let ms = (info["durationInMillis"] as? NSNumber)?.doubleValue ?? 0
        return .song(Song(key: "ci:" + id, title: name, artist: info["artistName"] as? String ?? "",
                          album: info["albumName"] as? String ?? "", duration: ms / 1000,
                          position: (info["currentPlaybackTime"] as? NSNumber)?.doubleValue ?? 0,
                          playing: playing, artwork: art, source: .cider, catalogId: catalogId))
    }

    /// Checks a Cider access key against Cider itself.
    static func checkCider(token: String) async -> Bool? {
        guard let url = URL(string: ciderBase + "/api/v1/playback/active") else { return nil }
        var req = URLRequest(url: url, timeoutInterval: 3)
        req.setValue(token, forHTTPHeaderField: "apptoken")
        guard let (_, res) = try? await URLSession.shared.data(for: req), let http = res as? HTTPURLResponse else { return nil }
        return http.statusCode == 200
    }
}

/// Runs AppleScript one at a time, off the main thread.
final class AppleScriptRunner: @unchecked Sendable {
    private static let queue = DispatchQueue(label: "subling.applescript") // one for the app: NSAppleScript can't run two at once
    private var queue: DispatchQueue { Self.queue }

    struct Result: Sendable {
        var text: String?
        var error: Int?
    }

    /// Scripts run again and again (the look at what plays), compiled once. Touched on `queue` only.
    private var kept: [String: NSAppleScript] = [:]

    /// `keep`: compile it once and keep it, for a script that runs often.
    func result(_ source: String, keep: Bool = false) async -> Result {
        await withCheckedContinuation { cont in
            queue.async {
                var err: NSDictionary?
                let script: NSAppleScript?
                if keep {
                    if let k = self.kept[source] {
                        script = k
                    } else {
                        script = NSAppleScript(source: source)
                        if let script, script.compileAndReturnError(&err) { self.kept[source] = script }
                        err = nil
                    }
                } else {
                    script = NSAppleScript(source: source)
                }
                let out = script?.executeAndReturnError(&err)
                if let err { cont.resume(returning: Result(text: nil, error: (err[NSAppleScript.errorNumber] as? NSNumber)?.intValue ?? -1)) }
                else { cont.resume(returning: Result(text: out?.stringValue, error: nil)) }
            }
        }
    }

    /// Whether Subling may send Apple events to an app, without asking: 0 yes, -1743 no,
    /// -1744 not asked yet, -600 not running. Off the main thread: it can wait on the app.
    func permission(_ bundle: String) async -> Int {
        await withCheckedContinuation { cont in
            queue.async {
                var target = AEAddressDesc()
                let made = bundle.withCString { AECreateDesc(DescType(typeApplicationBundleID), $0, strlen($0), &target) }
                guard made == noErr else { return cont.resume(returning: Int(made)) }
                defer { AEDisposeDesc(&target) }
                let r = AEDeterminePermissionToAutomateTarget(&target, AEEventClass(typeWildCard), AEEventID(typeWildCard), false)
                cont.resume(returning: Int(r))
            }
        }
    }

    /// A script whose answer is raw data (a picture).
    func data(_ source: String) async -> Data? {
        await withCheckedContinuation { cont in
            queue.async {
                var err: NSDictionary?
                let out = NSAppleScript(source: source)?.executeAndReturnError(&err)
                cont.resume(returning: err == nil ? out?.data : nil)
            }
        }
    }

    func run(_ source: String) {
        queue.async {
            var err: NSDictionary?
            _ = NSAppleScript(source: source)?.executeAndReturnError(&err)
        }
    }
}

/// Apple Music's word that it played, paused or changed song, and Apple Music or Cider opening or
/// quitting. Delivered at once even while Subling is in the background (distributed notifications
/// otherwise wait until the app is in front).
final class MusicListener: NSObject {
    private let changed: @MainActor () -> Void

    @MainActor init(_ changed: @escaping @MainActor () -> Void) {
        self.changed = changed
        super.init()
        DistributedNotificationCenter.default().addObserver(self, selector: #selector(fire), name: .init("com.apple.Music.playerInfo"),
                                                            object: nil, suspensionBehavior: .deliverImmediately)
        let ws = NSWorkspace.shared.notificationCenter
        ws.addObserver(self, selector: #selector(appsChanged), name: NSWorkspace.didLaunchApplicationNotification, object: nil)
        ws.addObserver(self, selector: #selector(appsChanged), name: NSWorkspace.didTerminateApplicationNotification, object: nil)
    }

    @objc private func fire() {
        DispatchQueue.main.async { MainActor.assumeIsolated { self.changed() } }
    }

    @objc private func appsChanged(_ n: Notification) {
        let id = (n.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication)?.bundleIdentifier
        if id == MusicSource.musicBundle || id == MusicSource.ciderBundle { fire() }
    }
}
