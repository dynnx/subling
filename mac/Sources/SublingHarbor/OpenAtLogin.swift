import AppKit
import ServiceManagement

/// Subling opens by itself when you log in, so a browser always finds it when it wants subtitles made
/// from a video's sound (Ears.swift). Asked once, in the first dialog; after that only the switch in
/// the menu, or System Settings → General → Login Items, changes it.
@MainActor
enum OpenAtLogin {
    private static let decided = "openAtLoginDecided"
    private static var service: SMAppService { .mainApp }

    static var isOn: Bool { service.status == .enabled }

    /// Switched off in System Settings: only the user can switch it on again, there.
    static var isBlocked: Bool { service.status == .requiresApproval }

    /// A copy in a build folder must not become the one that opens at login.
    static var isInstalled: Bool {
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        let here = Bundle.main.bundleURL.resolvingSymlinksInPath().deletingLastPathComponent().path
        return here == "/Applications" || here.hasPrefix("/Applications/") || here == home + "/Applications"
    }

    static func logState() {
        EarsServer.log.info("opens at login: \(isOn ? "yes" : isBlocked ? "switched off in System Settings" : "no", privacy: .public)")
    }

    /// The question in the first dialog, ticked: it says what it does and can be unticked there.
    /// None once it was decided (in a dialog or with the switch), or for a copy in a build folder.
    static func askBox() -> NSButton? {
        let d = UserDefaults.standard
        guard !d.bool(forKey: decided), isInstalled, !AppCopy.isTest || d.bool(forKey: "testOpenAtLogin"),
              service.status != .enabled, service.status != .requiresApproval else { return nil }
        let b = NSButton(checkboxWithTitle: "Open Subling when I log in, so my browser can always make subtitles", target: nil, action: nil)
        b.state = .on
        b.sizeToFit()
        return b
    }

    /// What was chosen in the first dialog.
    static func decide(_ box: NSButton?) {
        guard let box else { return }
        UserDefaults.standard.set(true, forKey: decided)
        guard box.state == .on else { return }
        do { try service.register() } catch { EarsServer.log.error("can't open at login: \(error.localizedDescription, privacy: .public)") }
    }

    static func toggle() {
        UserDefaults.standard.set(true, forKey: decided)
        if isOn {
            try? service.unregister()
            return
        }
        try? service.register()
        if !isOn { SMAppService.openSystemSettingsLoginItems() }
    }
}

/// A second copy of the app for trying things next to the installed one (TEST_COPY=1 mac/scripts/build-app.sh):
/// its own name, address, port and saved words, so it never gets in the real one's way.
enum AppCopy {
    static let isTest = Bundle.main.object(forInfoDictionaryKey: "SublingTestPort") != nil
    static let port = (Bundle.main.object(forInfoDictionaryKey: "SublingTestPort") as? String).flatMap(UInt16.init) ?? 47821
    /// In Application Support: the words, cards and settings.
    static let folder = isTest ? "Subling Test" : "Subling"
    static let scheme = isTest ? "subling-test" : "subling"
}

/// How Subling was opened, and keeping out of the way when nobody asked to see it.
@MainActor
enum Quiet {
    /// Opened at login or by the browser (subling://listen): no window comes up by itself until you
    /// open Subling. The Dock icon always stays, so Subling can always be found, opened and quit
    /// (the menu bar icon may be hidden by a menu bar organizer, or behind the notch).
    private(set) static var isOn = false
    private static var lastOther: NSRunningApplication?
    private static var giveBackUntil = Date.distantPast

    static func begin() {
        isOn = true
    }

    /// One of Subling's windows comes up: an app like any other from now on.
    static func end() {
        isOn = false
        if NSApp.activationPolicy() != .regular { NSApp.setActivationPolicy(.regular) }
    }

    /// The only thing the address can say, whatever page it comes from: be there. Nothing is read from it.
    static func asksToListen(_ url: URL) -> Bool {
        url.scheme?.lowercased() == AppCopy.scheme && url.host()?.lowercased() == "listen" && ["", "/"].contains(url.path) && url.query == nil && url.fragment == nil
    }

    /// macOS brings an app forward when its address is opened: give the front back to the browser.
    static func watch() {
        let mine = ProcessInfo.processInfo.processIdentifier
        if let a = NSWorkspace.shared.frontmostApplication, a.processIdentifier != mine { lastOther = a }
        NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { n in
            let a = n.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
            MainActor.assumeIsolated {
                if let a, a.processIdentifier != mine { lastOther = a } else if Date() < giveBackUntil { giveBack() }
            }
        }
    }

    static func stayBehind() {
        giveBackUntil = Date().addingTimeInterval(1.5)
        if NSApp.isActive { giveBack() }
    }

    private static func giveBack() {
        giveBackUntil = .distantPast
        if let a = lastOther, !a.isTerminated {
            NSApp.yieldActivation(to: a)
            a.activate()
        } else {
            NSApp.hide(nil)
            NSApp.unhideWithoutActivation()
        }
    }

    /// Opened by macOS itself, not by a click: as a login item, or among the apps it reopens after a restart.
    static func openedAtLogin(_ e: NSAppleEventDescriptor?) -> Bool {
        if e?.paramDescriptor(forKeyword: AEKeyword(keyAEPropData))?.enumCodeValue == OSType(keyAELaunchedAsLogInItem) { return true }
        guard let pid = e?.attributeDescriptor(forKeyword: AEKeyword(keySenderPIDAttr))?.int32Value, pid > 0 else { return false }
        var name = [CChar](repeating: 0, count: 64)
        return proc_name(pid, &name, 64) > 0 && String(cString: name) == "loginwindow"
    }
}
