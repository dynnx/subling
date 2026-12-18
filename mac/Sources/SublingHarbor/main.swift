import AppKit
import Carbon.HIToolbox
import ServiceManagement
import WebKit

/// Subling for the Mac: lyrics for songs in Apple Music and Cider, and Subling over Harbor's video.
/// In the Dock and in the menu bar.
@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate, NSMenuItemValidation {
    private var statusItem: NSStatusItem!
    private var mpv: Mpv!
    private var music: MusicSource!
    private var overlay: Overlay!
    private var mini: MiniLyrics!
    private var debug: DebugHooks?
    private let ears = EarsServer()
    private var started = false
    private var askedToListen = false

    func applicationWillFinishLaunching(_ notification: Notification) {
        Quiet.watch()
        ears.onBusy = { [weak self] _ in self?.statusChanged() }
        ears.start() // first: a browser may be waiting for it
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        started = true
        if askedToListen || Quiet.openedAtLogin(NSAppleEventManager.shared().currentAppleEvent) {
            Quiet.begin()
            if askedToListen { Quiet.stayBehind() }
        }
        let quiet = Quiet.isOn
        let runtime = SublingRuntime.shared
        guard runtime.hasWebCode else {
            let a = NSAlert()
            a.messageText = "Subling's web code is missing"
            a.informativeText = "Build the app with mac/scripts/build-app.sh (it runs “node scripts/build.mjs mac” first)."
            a.runModal()
            NSApp.terminate(nil)
            return
        }
        runtime.openPage = { url in PageWindows.shared.open(url) }
        runtime.openInWatch = { url in NSWorkspace.shared.open(url) }
        runtime.pageEvent = { [weak self] name, data in
            switch name {
            case "music": self?.openMusic()
            case "clip": if let url = Self.clipURL(data) { NSWorkspace.shared.open(url) }
            default: break // the iPhone's tab bar
            }
        }

        mpv = Mpv(socketPath: HarborSetup.socketPath)
        music = MusicSource()
        overlay = Overlay(mpv: mpv, music: music)
        mini = MiniLyrics(overlay: overlay)
        // The mini lyrics step aside while the lyrics window is in front.
        for name in [NSWindow.didBecomeKeyNotification, NSWindow.didResignKeyNotification] {
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.mini?.refresh() }
            }
        }
        overlay.onStatus = { [weak self] in self?.statusChanged() }
        music.onNeedsMusicOK = { [weak self] in self?.explainMusic(quietly: true) }
        mpv.start()
        music.start()
        debug = DebugHooks(overlay: overlay)

        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        let menu = NSMenu()
        menu.delegate = self
        statusItem.menu = menu
        refreshIcon()
        if !AppCopy.isTest {
            HotKey.onPress = { [weak self] in self?.overlay?.takeKeyboard() }
            HotKey.register()
        }
        // Open at login: asked in the first dialog (the welcome, or Connect to Harbor), never turned on unasked.
        OpenAtLogin.logState()

        // Nothing comes up when nobody opened Subling: the first-time dialogs wait for the next time.
        if quiet { return }
        if debug == nil, HarborSetup.harborInstalled, !HarborSetup.isSetUp, !UserDefaults.standard.bool(forKey: "setupShown") {
            UserDefaults.standard.set(true, forKey: "setupShown")
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { HarborSetup.showDialog(firstRun: true) }
        } else if debug == nil, !UserDefaults.standard.bool(forKey: "welcomeShown") {
            // No Harbor to set up (someone here for Apple Music or Cider): say where Subling is
            // and what to do, once.
            UserDefaults.standard.set(true, forKey: "welcomeShown")
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { Self.showWelcome() }
        } else if debug == nil {
            // Opened by hand with nothing playing: the page it was last on, so a click on the app always shows
            // something. (A song opens its lyrics by itself; at login Subling starts quietly.)
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
                guard let self, self.overlay.mediaTitle == nil, !NSApp.windows.contains(where: { $0.isVisible && $0.styleMask.contains(.titled) }) else { return }
                PageWindows.shared.showMain()
            }
        }
    }

    /// A card's moment in its YouTube video, in the browser.
    static func clipURL(_ data: [String: Any]) -> URL? {
        guard let id = data["videoId"] as? String, id.range(of: #"^[A-Za-z0-9_-]{6,20}$"#, options: .regularExpression) != nil else { return nil }
        let start = max(0, (data["start"] as? NSNumber)?.intValue ?? 0)
        return URL(string: "https://www.youtube.com/watch?v=\(id)&t=\(start)s")
    }

    private static func showWelcome() {
        NSApp.activate(ignoringOtherApps: true)
        let a = NSAlert()
        a.messageText = "Welcome to Subling"
        a.informativeText = """
        Lyrics with translations for Apple Music and Cider, and Subling's subtitles over films in Harbor.

        • Apple Music: play a song. Subling asks before macOS does, then the lyrics open by themselves.
        • Cider: Controls → Connect to Cider….
        • Films: install Harbor (or use IINA or mpv).
        • Your words and cards from Chrome or the iPhone: Subling → Sync with GitHub….

        Subling is in the Dock, and in the menu bar as a speech bubble.
        """
        let login = OpenAtLogin.askBox()
        a.accessoryView = login
        a.addButton(withTitle: "Get Started")
        a.runModal()
        OpenAtLogin.decide(login)
    }

    /// Before macOS asks whether Subling may control Music: what for, and what to choose.
    /// `quietly`: when a song made it come up, only while Subling is in front (never over another app).
    private var musicExplained = false
    func explainMusic(quietly: Bool) {
        if quietly {
            guard debug == nil, !Quiet.isOn, !musicExplained, NSApp.isActive else { return }
        }
        musicExplained = true
        NSApp.activate(ignoringOtherApps: true)
        let a = NSAlert()
        a.messageText = "Show lyrics for Apple Music?"
        a.informativeText = """
        To show the song's lyrics and translations, Subling reads what plays in Music, and can play, pause and skip for you. Nothing else.

        macOS asks next: choose Allow (or OK).
        """
        a.addButton(withTitle: "Continue")
        a.addButton(withTitle: "Not Now")
        if a.runModal() == .alertFirstButtonReturn { music.askMusic() }
    }

    /// Music was waiting for its question while Subling was behind other apps: now it's in front.
    func applicationDidBecomeActive(_ notification: Notification) {
        guard started, music?.fix == .askMusic else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in self?.explainMusic(quietly: true) }
    }

    @objc func fixMusic() {
        switch music.fix {
        case .askMusic: explainMusic(quietly: false)
        case .openAutomation: MusicSource.openAutomationSettings()
        case .connectCider: CiderSetup.showDialog(music: music)
        case nil: break
        }
    }

    // MARK: staying there for the browser

    /// subling://listen, from the extension's “Open Subling” button: Subling opens behind the browser, and
    /// that's all an address can do. (When it opens Subling, this comes before applicationDidFinishLaunching.)
    func application(_ application: NSApplication, open urls: [URL]) {
        if !started { askedToListen = true }
        if !urls.contains(where: Quiet.asksToListen) { EarsServer.log.error("an address Subling doesn't know") }
        if started { Quiet.stayBehind() }
    }

    /// Closing the last window leaves Subling listening.
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    /// Quit while a browser is getting subtitles from here: they would stop without a word, so ask once.
    /// Never when the Mac is logging out, restarting or shutting down (the quit event says why).
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        let why = NSAppleEventManager.shared().currentAppleEvent?.attributeDescriptor(forKeyword: AEKeyword(kAEQuitReason))
        guard debug == nil, why == nil, ears.isBusy else { return .terminateNow }
        NSApp.activate(ignoringOtherApps: true)
        let a = NSAlert()
        a.messageText = "Subling is making subtitles in your browser"
        a.informativeText = "They stop if you quit. Subling can close its windows and keep going. It stays in the Dock: quit it from there when you're done."
        a.addButton(withTitle: "Keep Going")
        a.addButton(withTitle: "Quit")
        if a.runModal() != .alertFirstButtonReturn { return .terminateNow }
        for w in NSApp.windows where w.isVisible && w.styleMask.contains(.titled) { w.performClose(nil) }
        Quiet.begin()
        return .terminateCancel
    }

    func applicationWillTerminate(_ notification: Notification) {
        overlay?.restoreMpvSubs()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        // Opened again (Spotlight, the Dock, Applications): the lyrics while a song plays or while
        // their window is open (behind others, say), else the main window where it was, or Home.
        if overlay?.browsing == true {
            overlay.showBrowser() // in front again, on the page it was
        } else if overlay?.isMusic == true, overlay.enabled, music.song?.playing == true || overlay.lyricsWindow?.isVisible == true {
            overlay.showLyricsWindow()
        } else {
            PageWindows.shared.showMain()
        }
        return true
    }

    /// Right-click on the Dock icon: the menu bar icon's menu (that icon may be hidden by a menu
    /// bar organizer, or behind the notch), without Quit, which the Dock adds itself.
    func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
        guard overlay != nil else { return nil }
        let menu = NSMenu()
        menuNeedsUpdate(menu)
        if let last = menu.items.last { menu.removeItem(last) }
        return menu
    }

    // MARK: menu bar

    private var iconLook: (name: String, disabled: Bool, tip: String)?
    private var iconPending = false

    /// Something the menu bar icon may show changed. mpv reports its clock many times a second:
    /// the icon is looked at again at most four times a second, and redrawn only when it changes.
    private func statusChanged() {
        guard !iconPending else { return }
        iconPending = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in
            guard let self else { return }
            self.iconPending = false
            self.refreshIcon()
            self.mini?.refresh()
        }
    }

    /// The Dock icon says it too, for when the menu bar icon is hidden: "CC" while a browser is
    /// having subtitles made, "!" while a player needs something (Music's permission, Cider's key).
    private func refreshBadge() {
        let badge = ears.isBusy ? "CC" : music?.fix != nil ? "!" : nil
        if NSApp.dockTile.badgeLabel != badge { NSApp.dockTile.badgeLabel = badge }
    }

    private func refreshIcon() {
        refreshBadge()
        guard let button = statusItem?.button else { return }
        let on = overlay.mediaTitle != nil
        let name = overlay.isMusic ? "music.note" : on ? "captions.bubble.fill" : "captions.bubble"
        let look = (name: name, disabled: !mpv.isConnected && !on && HarborSetup.harborInstalled, tip: statusText)
        if let was = iconLook, was == look { return }
        if iconLook?.name != name {
            let img = NSImage(systemSymbolName: name, accessibilityDescription: "Subling")
            img?.isTemplate = true
            button.image = img
        }
        iconLook = look
        button.appearsDisabled = look.disabled
        button.toolTip = look.tip
    }

    private var statusText: String {
        if ears.isBusy { return "Making subtitles for your browser" }
        if overlay.isMusic, let t = overlay.mediaTitle { return "Lyrics: \(t)" }
        if mpv.isConnected {
            if let t = overlay.mediaTitle, !t.isEmpty { return "Subling is on: \(t)" }
            return "Connected to Harbor. Play something."
        }
        if HarborSetup.harborRunning {
            return HarborSetup.isSetUp ? "Harbor is open. Play something to connect." : "Harbor isn't sharing its player yet."
        }
        if !HarborSetup.harborInstalled, Overlay.lyricsOn { return "Play a song in Apple Music or Cider." }
        return HarborSetup.harborInstalled ? "Waiting for Harbor or a song…" : "Harbor isn't installed."
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        let head = NSMenuItem(title: statusText, action: nil, keyEquivalent: "")
        head.isEnabled = false
        menu.addItem(head)
        let harborFirst = !mpv.isConnected && HarborSetup.harborInstalled && !HarborSetup.isSetUp
        if harborFirst { menu.addItem(item("Connect to Harbor…", #selector(setUp))) }
        menu.addItem(.separator())
        let show = item("Show Subling over the Video", #selector(toggleOverlay))
        show.state = overlay.enabled ? .on : .off
        menu.addItem(show)
        if let p = music.problem {
            let i = music.fix.map { item(Self.fixTitle($0, p), #selector(fixMusic)) } ?? NSMenuItem(title: p, action: nil, keyEquivalent: "")
            i.isEnabled = music.fix != nil
            i.toolTip = p
            menu.addItem(i)
        }
        let lyrics = item("Lyrics for Apple Music and Cider", #selector(toggleLyrics))
        lyrics.state = Overlay.lyricsOn ? .on : .off
        lyrics.toolTip = "When a song plays in Apple Music or Cider, Subling shows its lyrics in a window, with translations and word lookups."
        menu.addItem(lyrics)
        if Overlay.lyricsOn {
            let auto = item("Open Lyrics Automatically", #selector(toggleAutoOpen))
            auto.state = Overlay.lyricsAutoOpen ? .on : .off
            auto.toolTip = "The lyrics window opens when a song starts. Closed by you, it stays closed until the music has stopped for a while."
            menu.addItem(auto)
            let m = item("Mini Lyrics", #selector(toggleMini))
            m.state = MiniLyrics.isOn ? .on : .off
            m.toolTip = "The line being sung and its translation in a small strip over every window. Clicks go through it."
            menu.addItem(m)
        }
        if overlay.isMusic || (Overlay.lyricsOn && music.song != nil) {
            menu.addItem(item("Show the Lyrics Window", #selector(showLyrics)))
            menu.addItem(item("Next Song", #selector(nextSong)))
            menu.addItem(item("Previous Song", #selector(previousSong)))
        }
        let keys = item("Give Subling the Keyboard", #selector(takeKeyboard))
        keys.toolTip = "Or press \(HotKey.label) anywhere. Subling's keys (A, S, D, 1–4…) then work until you click Harbor."
        keys.isEnabled = overlay.isShowing
        menu.addItem(keys)
        menu.addItem(.separator())
        menu.addItem(item("Browse Music", #selector(openMusic)))
        menu.addItem(item("Home", #selector(openHome)))
        menu.addItem(item("Cards", #selector(openCards)))
        menu.addItem(item("Words", #selector(openWords)))
        menu.addItem(item("Reader", #selector(openReader)))
        menu.addItem(item("Quick Settings", #selector(openQuick)))
        menu.addItem(item("Settings…", #selector(openPrefs), key: ","))
        menu.addItem(item("Sync with GitHub…", #selector(openSync)))
        menu.addItem(.separator())
        if !harborFirst { menu.addItem(item("Connect to Harbor…", #selector(setUp))) }
        if MusicSource.ciderInstalled { menu.addItem(item("Connect to Cider…", #selector(connectCider))) }
        if EarsPairing.shared.anyPaired {
            let pair = item("Pair a Browser…", #selector(pairBrowser))
            pair.toolTip = "Let one more browser have subtitles made by Subling from a video's sound."
            menu.addItem(pair)
        }
        menu.addItem(.separator())
        menu.addItem(loginItem())
        menu.addItem(item("Quit Subling", #selector(quit), key: "q"))
    }

    private func loginItem() -> NSMenuItem {
        let i = item("Open Subling at Login", #selector(toggleLogin))
        i.state = OpenAtLogin.isOn ? .on : .off
        i.toolTip = OpenAtLogin.isBlocked
            ? "It's switched off in System Settings → General → Login Items. Choose this to go there."
            : "Subling starts quietly when you log in, so your browser can always make subtitles."
        return i
    }

    /// The menu's words for what fixes a player problem.
    static func fixTitle(_ fix: MusicSource.Fix, _ problem: String) -> String {
        switch fix {
        case .askMusic: return "Allow Subling to Read Music…"
        case .openAutomation: return "Allow Subling to Control Music in System Settings…"
        case .connectCider: return problem
        }
    }

    private func item(_ title: String, _ action: Selector, key: String = "") -> NSMenuItem {
        let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
        i.target = self
        return i
    }

    @objc func toggleOverlay() { overlay.enabled.toggle() }
    @objc func toggleLyrics() {
        Overlay.lyricsOn.toggle()
        overlay.sync()
        refreshIcon()
    }
    @objc func toggleAutoOpen() { Overlay.lyricsAutoOpen.toggle() }
    @objc func toggleMini() {
        MiniLyrics.isOn.toggle()
        mini.refresh()
    }
    @objc func showLyrics() { overlay.showLyricsWindow() }
    @objc func nextSong() { music.skip(next: true) }
    @objc func previousSong() { music.skip(next: false) }
    /// The song when one is there (Apple Music, Cider), else Harbor's film.
    @objc func playPause() {
        if let s = music.song, Overlay.lyricsOn || !mpv.isConnected {
            music.setPaused(s.playing)
        } else if mpv.isConnected {
            mpv.send(["cycle", "pause"])
        }
    }
    @objc func connectCider() { CiderSetup.showDialog(music: music) }
    @objc func findInPage() { PageWindows.shared.find() }
    @objc func lyricsSooner() { overlay.nudgeLyrics(0.5) }
    @objc func lyricsLater() { overlay.nudgeLyrics(-0.5) }
    @objc func lyricsOnTime() { overlay.nudgeLyrics(nil) }
    /// A browser that isn't paired yet (EarsPairing.swift): two minutes to connect from it.
    @objc func pairBrowser() {
        NSApp.activate(ignoringOtherApps: true)
        let a = NSAlert()
        a.messageText = "Pair a browser with Subling"
        a.informativeText = "In the next two minutes, open the browser and start made subtitles in Subling's extension there. Only browsers you pair can have subtitles made from a video's sound."
        a.addButton(withTitle: "Start Pairing")
        a.addButton(withTitle: "Cancel")
        a.addButton(withTitle: "Forget All Browsers")
        switch a.runModal() {
        case .alertFirstButtonReturn: EarsPairing.shared.open()
        case .alertThirdButtonReturn: EarsPairing.shared.forgetAll()
        default: break
        }
    }
    @objc private func takeKeyboard() { overlay.takeKeyboard() }
    @objc func openMusic() { overlay.showBrowser() }
    @objc func openHome() { PageWindows.shared.open(.home) }
    @objc func openCards() { PageWindows.shared.open(.cards) }
    @objc func openWords() { PageWindows.shared.open(.words) }
    @objc func openReader() { PageWindows.shared.open(.reader) }
    @objc func openQuick() { PageWindows.shared.open(.quick) }
    @objc func openSettings() { PageWindows.shared.open(.settings) }
    @objc func openPrefs() {
        let m = SettingsWindow.shared.model
        if m.read == nil {
            m.read = { [weak self] m in self?.readSettings(m) }
            m.act = { [weak self] a in self?.settingsAction(a) }
        }
        SettingsWindow.shared.show()
    }

    private func readSettings(_ m: SettingsModel) {
        m.openAtLogin = OpenAtLogin.isOn
        m.loginBlocked = OpenAtLogin.isBlocked
        m.lyricsOn = Overlay.lyricsOn
        m.autoOpen = Overlay.lyricsAutoOpen
        m.mini = MiniLyrics.isOn
        m.overVideo = overlay.enabled
        typealias Row = SettingsModel.Row
        let song = music.song
        switch music.fix {
        case .askMusic: m.music = Row(state: "Needs your OK to read what plays", good: false, fix: "Allow…")
        case .openAutomation: m.music = Row(state: "Not allowed to control Music", good: false, fix: "Open System Settings…")
        default:
            if song?.source == .music { m.music = Row(state: "Connected: \(song?.title ?? "")", good: true) }
            else if MusicSource.running(MusicSource.musicBundle) { m.music = Row(state: "Connected", good: true) }
            else { m.music = Row(state: MusicSource.musicAsked ? "Works when Music is open" : "Asks first, when a song plays", good: nil) }
        }
        if !MusicSource.ciderInstalled { m.cider = Row(state: "Not installed", good: nil) }
        else if music.fix == .connectCider { m.cider = Row(state: music.problem ?? "Needs its access key", good: false, fix: "Connect…") }
        else if song?.source == .cider { m.cider = Row(state: "Connected: \(song?.title ?? "")", good: true, fix: "Change Key…") }
        else if music.ciderToken == nil { m.cider = Row(state: "No access key yet", good: false, fix: "Connect…") }
        else { m.cider = Row(state: MusicSource.running(MusicSource.ciderBundle) ? "Connected" : "Works when Cider is open", good: true, fix: "Change Key…") }
        if mpv.isConnected { m.harbor = Row(state: "Connected" + (overlay.mediaTitle.map { ": \($0)" } ?? ""), good: true) }
        else if !HarborSetup.harborInstalled { m.harbor = Row(state: "Not installed (IINA and mpv work too)", good: nil) }
        else if !HarborSetup.isSetUp { m.harbor = Row(state: "Not connected yet", good: false, fix: "Connect…") }
        else { m.harbor = Row(state: "Ready: play something in Harbor", good: true) }
        if ears.isBusy { m.browsers = Row(state: "Making subtitles now", good: true) }
        else if EarsPairing.shared.anyPaired { m.browsers = Row(state: "Only paired browsers can have subtitles made", good: true, fix: "Pair a Browser…") }
        else { m.browsers = Row(state: "Any browser with Subling's extension", good: nil) }
    }

    private func settingsAction(_ a: SettingsModel.Action) {
        switch a {
        case .login(let on): if on != OpenAtLogin.isOn { OpenAtLogin.toggle() }
        case .lyrics(let on): if on != Overlay.lyricsOn { toggleLyrics() }
        case .autoOpen(let on): Overlay.lyricsAutoOpen = on
        case .mini(let on):
            MiniLyrics.isOn = on
            mini.refresh()
        case .overVideo(let on): overlay.enabled = on
        case .fixMusic: fixMusic()
        case .fixCider: connectCider()
        case .fixHarbor: setUp()
        case .pair: pairBrowser()
        case .allSettings: openSettings()
        case .loginItems: SMAppService.openSystemSettingsLoginItems()
        }
    }
    @objc func openSync() { PageWindows.shared.open(.sync) }
    @objc func openBookmarks() { PageWindows.shared.open(.bookmarks) }
    @objc func openHistory() { PageWindows.shared.open(.history) }
    @objc func openGuide() { PageWindows.shared.open(.guide) }
    @objc func pageBack() { PageWindows.shared.page?.goBack() }
    @objc func pageForward() { PageWindows.shared.page?.goForward() }
    @objc func zoomIn() { PageWindows.shared.zoom(0.1) }
    @objc func zoomOut() { PageWindows.shared.zoom(-0.1) }
    @objc func zoomReset() { PageWindows.shared.zoom(nil) }
    @objc func setUp() { HarborSetup.showDialog() }
    @objc func toggleLogin() { OpenAtLogin.toggle() }
    @objc private func quit() { NSApp.terminate(nil) }

    /// “Open Subling at Login” shows what it is now; the page commands need Subling's window in front.
    func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        let page = PageWindows.shared.page.flatMap { $0.window?.isKeyWindow == true ? $0 : nil }
        switch menuItem.action {
        case #selector(toggleLogin): menuItem.state = OpenAtLogin.isOn ? .on : .off
        case #selector(takeKeyboard): return overlay?.isShowing == true
        case #selector(toggleLyrics): menuItem.state = Overlay.lyricsOn ? .on : .off
        case #selector(toggleAutoOpen):
            menuItem.state = Overlay.lyricsAutoOpen ? .on : .off
            return Overlay.lyricsOn
        case #selector(toggleOverlay): menuItem.state = overlay?.enabled == true ? .on : .off
        case #selector(toggleMini):
            menuItem.state = MiniLyrics.isOn ? .on : .off
            return Overlay.lyricsOn
        case #selector(playPause), #selector(nextSong), #selector(previousSong):
            // Pressed as a key while typing, or in a page (the lyrics handle Space and ⌘← ⌘→
            // themselves, and know when a field is being typed in): the key goes there instead.
            if NSApp.currentEvent?.type == .keyDown, let r = NSApp.keyWindow?.firstResponder, r is NSText || r is WKWebView { return false }
            guard music != nil else { return false }
            return music.song != nil || (menuItem.action == #selector(playPause) && mpv.isConnected)
        case #selector(showLyrics): return Overlay.lyricsOn && music?.song != nil
        case #selector(lyricsSooner), #selector(lyricsLater):
            return overlay?.isMusic == true
        case #selector(lyricsOnTime):
            let s = overlay?.lyricsShift ?? 0
            menuItem.title = s == 0 ? "Lyrics Timing as It Came" : String(format: "Lyrics Timing as It Came (now %+.1f s)", s)
            return overlay?.isMusic == true && s != 0
        case #selector(connectCider): return MusicSource.ciderInstalled
        case #selector(findInPage): return page != nil
        case #selector(pageBack): return page?.canGoBack == true
        case #selector(pageForward): return page?.canGoForward == true
        case #selector(zoomIn), #selector(zoomOut), #selector(zoomReset): return page != nil
        default: break
        }
        return true
    }
}

/// The menu bar while one of Subling's windows is in front: every page, Settings under ⌘, and the usual
/// Mac menus. Without an Edit menu ⌘V, ⌘C, ⌘X, ⌘A and ⌘Z do nothing in a web page: pasting the GitHub
/// token in Sync, a word in Words, a link in Reader.
@MainActor func mainMenu() -> NSMenu {
    let main = NSMenu()
    func add(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
        let menu = NSMenu(title: title)
        items.forEach(menu.addItem)
        let top = NSMenuItem()
        top.submenu = menu
        main.addItem(top)
        return menu
    }
    func item(_ title: String, _ action: Selector, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
        let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
        i.keyEquivalentModifierMask = mods
        return i
    }
    let line = { NSMenuItem.separator() }
    func hidden(_ i: NSMenuItem) -> NSMenuItem {
        i.isHidden = true
        i.allowsKeyEquivalentWhenHidden = true
        return i
    }
    let arrow = { (k: Int) in String(Character(UnicodeScalar(UInt32(k))!)) }

    _ = add("Subling", [
        item("About Subling", #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
        line(),
        item("Settings…", #selector(AppDelegate.openPrefs), ","),
        item("All Subling Settings…", #selector(AppDelegate.openSettings), ",", [.command, .shift]),
        item("Quick Settings", #selector(AppDelegate.openQuick), ",", [.command, .option]),
        item("Sync with GitHub…", #selector(AppDelegate.openSync)),
        item("Open Subling at Login", #selector(AppDelegate.toggleLogin)),
        line(),
        item("Hide Subling", #selector(NSApplication.hide(_:)), "h"),
        item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
        item("Show All", #selector(NSApplication.unhideAllApplications(_:))),
        line(),
        item("Quit Subling", #selector(NSApplication.terminate(_:)), "q"),
    ])
    _ = add("File", [item("Close Window", #selector(NSWindow.performClose(_:)), "w")])
    _ = add("Edit", [
        item("Undo", Selector(("undo:")), "z"),
        item("Redo", Selector(("redo:")), "z", [.command, .shift]),
        line(),
        item("Cut", #selector(NSText.cut(_:)), "x"),
        item("Copy", #selector(NSText.copy(_:)), "c"),
        item("Paste", #selector(NSText.paste(_:)), "v"),
        item("Delete", #selector(NSText.delete(_:))),
        item("Select All", #selector(NSText.selectAll(_:)), "a"),
        line(),
        item("Find…", #selector(AppDelegate.findInPage), "f"),
    ])
    _ = add("View", [
        item("Actual Size", #selector(AppDelegate.zoomReset), "0"),
        item("Zoom In", #selector(AppDelegate.zoomIn), "+"),
        hidden(item("Zoom In", #selector(AppDelegate.zoomIn), "=")), // ⌘= too, without Shift
        item("Zoom Out", #selector(AppDelegate.zoomOut), "-"),
        line(),
        item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
    ])
    _ = add("Go", [
        item("Back", #selector(AppDelegate.pageBack), "["),
        item("Forward", #selector(AppDelegate.pageForward), "]"),
        line(),
        item("Home", #selector(AppDelegate.openHome), "1"),
        item("Cards", #selector(AppDelegate.openCards), "2"),
        item("Words", #selector(AppDelegate.openWords), "3"),
        item("Bookmarks", #selector(AppDelegate.openBookmarks), "4"),
        item("History", #selector(AppDelegate.openHistory), "5"),
        item("Reader", #selector(AppDelegate.openReader), "6"),
        line(),
        item("Browse Music", #selector(AppDelegate.openMusic), "b"),
    ])
    _ = add("Controls", [
        item("Play / Pause", #selector(AppDelegate.playPause), " ", []),
        item("Next Song", #selector(AppDelegate.nextSong), arrow(NSRightArrowFunctionKey)),
        item("Previous Song", #selector(AppDelegate.previousSong), arrow(NSLeftArrowFunctionKey)),
        line(),
        item("Show Lyrics", #selector(AppDelegate.showLyrics), "l"),
        item("Lyrics Sooner", #selector(AppDelegate.lyricsSooner), "]", [.command, .option]),
        item("Lyrics Later", #selector(AppDelegate.lyricsLater), "[", [.command, .option]),
        item("Lyrics Timing as It Came", #selector(AppDelegate.lyricsOnTime)),
        item("Lyrics for Apple Music and Cider", #selector(AppDelegate.toggleLyrics)),
        item("Open Lyrics Automatically", #selector(AppDelegate.toggleAutoOpen)),
        item("Mini Lyrics", #selector(AppDelegate.toggleMini), "l", [.command, .option]),
        item("Show Subling over the Video", #selector(AppDelegate.toggleOverlay)),
        line(),
        item("Connect to Harbor…", #selector(AppDelegate.setUp)),
        item("Connect to Cider…", #selector(AppDelegate.connectCider)),
    ])
    NSApp.windowsMenu = add("Window", [
        item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
        item("Zoom", #selector(NSWindow.performZoom(_:))),
        line(),
        item("Bring All to Front", #selector(NSApplication.arrangeInFront(_:))),
    ])
    NSApp.helpMenu = add("Help", [item("Subling Guide", #selector(AppDelegate.openGuide), "?")])
    return main
}

let app = NSApplication.shared
let delegate = MainActor.assumeIsolated { AppDelegate() }
app.delegate = delegate
MainActor.assumeIsolated { app.mainMenu = mainMenu() }
app.setActivationPolicy(.regular) // a Dock icon, like any app
app.run()
