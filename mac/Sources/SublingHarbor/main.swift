import AppKit
import Carbon.HIToolbox

/// Subling for the Mac: lyrics for songs in Apple Music and Cider, and Subling over Harbor's video.
/// In the Dock and in the menu bar.
@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate, NSMenuItemValidation {
    private var statusItem: NSStatusItem!
    private var mpv: Mpv!
    private var music: MusicSource!
    private var overlay: Overlay!
    private var hotKey: EventHotKeyRef?
    private var debug: DebugHooks?
    private let ears = EarsServer()
    private var started = false
    private var askedToListen = false

    func applicationWillFinishLaunching(_ notification: Notification) {
        Quiet.watch()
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

        mpv = Mpv(socketPath: HarborSetup.socketPath)
        music = MusicSource()
        overlay = Overlay(mpv: mpv, music: music)
        overlay.onStatus = { [weak self] in self?.refreshIcon() }
        mpv.start()
        music.start()
        debug = DebugHooks(overlay: overlay)

        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        let menu = NSMenu()
        menu.delegate = self
        statusItem.menu = menu
        refreshIcon()
        if !AppCopy.isTest { registerHotKey() }
        if debug == nil { OpenAtLogin.turnOnOnce() }

        // Nothing comes up when nobody opened Subling: the first-time dialogs wait for the next time.
        if quiet { return }
        if debug == nil, HarborSetup.harborInstalled, !HarborSetup.isSetUp, !UserDefaults.standard.bool(forKey: "setupShown") {
            UserDefaults.standard.set(true, forKey: "setupShown")
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { HarborSetup.showDialog() }
        } else if debug == nil, !UserDefaults.standard.bool(forKey: "welcomeShown") {
            // No Harbor to set up (someone here for Apple Music or Cider): say where Subling is
            // and what to do, once.
            UserDefaults.standard.set(true, forKey: "welcomeShown")
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { Self.showWelcome() }
        } else if debug == nil {
            // Opened by hand with nothing playing: Home, so a click on the app always shows
            // something. (A song opens its lyrics by itself; at login Subling starts quietly.)
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
                guard let self, self.overlay.mediaTitle == nil, !NSApp.windows.contains(where: { $0.isVisible && $0.styleMask.contains(.titled) }) else { return }
                PageWindows.shared.open(.home)
            }
        }
    }

    private static func showWelcome() {
        NSApp.activate(ignoringOtherApps: true)
        let a = NSAlert()
        a.messageText = "Subling is ready"
        a.informativeText = """
        Click Subling in the Dock to open it. Its menu is the speech bubble at the top of the screen.

        • Apple Music: play a song. When macOS asks whether Subling may control Music, choose OK, and the lyrics open with their translations.
        • Cider: menu bar icon → Connect to Cider….
        • Films: install Harbor (or use IINA or mpv) and Subling lays its subtitles over the video.

        Your words and cards from Chrome or the iPhone: menu bar icon → Sync with GitHub….
        """
        a.addButton(withTitle: "OK")
        a.runModal()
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
        a.informativeText = "They stop if you quit. Subling can keep going out of sight: no windows and no Dock icon, only the speech bubble at the top of the screen."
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
        // their window is open (behind others, say), else Home.
        if overlay?.browsing == true {
            overlay.showBrowser() // in front again, on the page it was
        } else if overlay?.isMusic == true, overlay.enabled, music.song?.playing == true || overlay.lyricsWindow?.isVisible == true {
            overlay.showLyricsWindow()
        } else {
            PageWindows.shared.open(.home)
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

    private func refreshIcon() {
        guard let button = statusItem?.button else { return }
        let on = overlay.mediaTitle != nil
        let name = overlay.isMusic ? "music.note" : on ? "captions.bubble.fill" : "captions.bubble"
        let img = NSImage(systemSymbolName: name, accessibilityDescription: "Subling")
        img?.isTemplate = true
        button.image = img
        button.appearsDisabled = !mpv.isConnected && !on && HarborSetup.harborInstalled
        button.toolTip = statusText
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
        if !mpv.isConnected && HarborSetup.harborInstalled && !HarborSetup.isSetUp {
            menu.addItem(item("Connect to Harbor…", #selector(setUp)))
        }
        menu.addItem(.separator())
        let show = item("Show Subling over the Video", #selector(toggleOverlay))
        show.state = overlay.enabled ? .on : .off
        menu.addItem(show)
        if let p = music.problem {
            let i = NSMenuItem(title: p, action: nil, keyEquivalent: "")
            i.isEnabled = false
            menu.addItem(i)
        }
        let lyrics = item("Lyrics for Apple Music and Cider", #selector(toggleLyrics))
        lyrics.state = Overlay.lyricsOn ? .on : .off
        lyrics.toolTip = "When a song plays in Apple Music or Cider, Subling shows its lyrics in a window, with translations and word lookups."
        menu.addItem(lyrics)
        if overlay.isMusic || (Overlay.lyricsOn && music.song != nil) {
            menu.addItem(item("Show the Lyrics Window", #selector(showLyrics)))
            menu.addItem(item("Next Song", #selector(nextSong)))
            menu.addItem(item("Previous Song", #selector(previousSong)))
        }
        let keys = item("Give Subling the Keyboard", #selector(takeKeyboard))
        keys.toolTip = "Or press ⌃⌥S anywhere. Subling's keys (A, S, D, 1–4…) then work until you click Harbor."
        keys.isEnabled = overlay.isShowing
        menu.addItem(keys)
        menu.addItem(.separator())
        menu.addItem(item("Browse Music", #selector(openMusic)))
        menu.addItem(item("Home", #selector(openHome)))
        menu.addItem(item("Cards", #selector(openCards)))
        menu.addItem(item("Words", #selector(openWords)))
        menu.addItem(item("Reader", #selector(openReader)))
        menu.addItem(item("Quick Settings", #selector(openQuick)))
        menu.addItem(item("All Settings…", #selector(openSettings), key: ","))
        menu.addItem(item("Sync with GitHub…", #selector(openSync)))
        menu.addItem(.separator())
        menu.addItem(item("Connect to Harbor…", #selector(setUp)))
        if MusicSource.ciderInstalled { menu.addItem(item("Connect to Cider…", #selector(connectCider))) }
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

    private func item(_ title: String, _ action: Selector, key: String = "") -> NSMenuItem {
        let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
        i.target = self
        return i
    }

    @objc private func toggleOverlay() { overlay.enabled.toggle() }
    @objc private func toggleLyrics() {
        Overlay.lyricsOn.toggle()
        overlay.sync()
        refreshIcon()
    }
    @objc private func showLyrics() { overlay.showLyricsWindow() }
    @objc private func nextSong() { music.skip(next: true) }
    @objc private func previousSong() { music.skip(next: false) }
    @objc private func connectCider() { CiderSetup.showDialog(music: music) }
    @objc private func takeKeyboard() { overlay.takeKeyboard() }
    @objc func openMusic() { overlay.showBrowser() }
    @objc private func openHome() { PageWindows.shared.open(.home) }
    @objc private func openCards() { PageWindows.shared.open(.cards) }
    @objc private func openWords() { PageWindows.shared.open(.words) }
    @objc private func openReader() { PageWindows.shared.open(.reader) }
    @objc private func openQuick() { PageWindows.shared.open(.quick) }
    @objc private func openSettings() { PageWindows.shared.open(.settings) }
    @objc private func openSync() { PageWindows.shared.open(WebScheme.url("options/options.html#sync"), title: "Subling — Sync") }
    @objc private func setUp() { HarborSetup.showDialog() }
    @objc func toggleLogin() { OpenAtLogin.toggle() }
    @objc private func quit() { NSApp.terminate(nil) }

    /// The app menu's “Open Subling at Login” shows what it is now.
    func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        if menuItem.action == #selector(toggleLogin) { menuItem.state = OpenAtLogin.isOn ? .on : .off }
        return true
    }

    // MARK: ⌃⌥S — Subling's keys while Harbor is in front (no permission needed for a hot key)

    private func registerHotKey() {
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, _, _ -> OSStatus in
            DispatchQueue.main.async {
                MainActor.assumeIsolated { (NSApp.delegate as? AppDelegate)?.overlay?.takeKeyboard() }
            }
            return noErr
        }, 1, &spec, nil, nil)
        let id = EventHotKeyID(signature: OSType(0x534C4842), id: 1) // 'SLHB'
        RegisterEventHotKey(UInt32(kVK_ANSI_S), UInt32(controlKey | optionKey), id, GetApplicationEventTarget(), 0, &hotKey)
    }
}

/// The app's own menus while one of its windows is in front. Without an Edit menu ⌘V, ⌘C, ⌘X, ⌘A and ⌘Z do
/// nothing in a web page: pasting the GitHub token in Sync, a word in Words, a link in Reader.
@MainActor func editMenu() -> NSMenu {
    let main = NSMenu()
    let appItem = NSMenuItem()
    appItem.submenu = NSMenu()
    appItem.submenu?.addItem(withTitle: "Open Subling at Login", action: #selector(AppDelegate.toggleLogin), keyEquivalent: "")
    appItem.submenu?.addItem(.separator())
    appItem.submenu?.addItem(withTitle: "Hide Subling", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    appItem.submenu?.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    appItem.submenu?.addItem(withTitle: "Quit Subling", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    main.addItem(appItem)
    let goItem = NSMenuItem()
    goItem.submenu = NSMenu(title: "Go")
    goItem.submenu?.addItem(withTitle: "Browse Music", action: #selector(AppDelegate.openMusic), keyEquivalent: "b")
    let editItem = NSMenuItem()
    let edit = NSMenu(title: "Edit")
    edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
    let redo = edit.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
    redo.keyEquivalentModifierMask = [.command, .shift]
    edit.addItem(.separator())
    edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
    edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
    edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
    edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
    editItem.submenu = edit
    main.addItem(editItem)
    main.addItem(goItem)
    return main
}

let app = NSApplication.shared
let delegate = MainActor.assumeIsolated { AppDelegate() }
app.delegate = delegate
MainActor.assumeIsolated { app.mainMenu = editMenu() }
app.setActivationPolicy(.regular) // a Dock icon, like any app
app.run()
