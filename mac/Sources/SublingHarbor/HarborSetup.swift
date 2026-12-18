import AppKit

/// Turning on Harbor's mpv socket: one line among Harbor's extra mpv options
/// (Settings → Playback → mpv.conf → Advanced), `input-ipc-server=<path>`. Harbor sets it on its player
/// while it runs, and Subling for the Mac connects there.
@MainActor
enum HarborSetup {
    /// The socket: in the home folder (only this user can reach it), no spaces in the path.
    static var socketPath: String {
        if let custom = UserDefaults.standard.string(forKey: "socketPath"), !custom.isEmpty { return custom }
        return NSHomeDirectory() + (AppCopy.isTest ? "/.subling-test-mpv.sock" : "/.subling-mpv.sock")
    }

    static var optionLine: String { "input-ipc-server=\(socketPath)" }

    static var settingsURL: URL {
        FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/app.harbor/settings.json")
    }

    /// Asked of Launch Services at most every 10 seconds (the menu bar icon reads it often).
    static var harborInstalled: Bool {
        if let c = installedCache, Date().timeIntervalSince(c.at) < 10 { return c.value }
        let v = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "app.harbor") != nil
        installedCache = (v, Date())
        return v
    }
    private static var installedCache: (value: Bool, at: Date)?

    static var harborRunning: Bool {
        !NSRunningApplication.runningApplications(withBundleIdentifier: "app.harbor").isEmpty
    }

    /// Harbor's extra mpv options, as saved in its settings.
    static func extraOptions() -> String? {
        guard let data = try? Data(contentsOf: settingsURL),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        return obj["mpvExtraOptions"] as? String ?? ""
    }

    /// Harbor's settings already have the line.
    /// Read again only when Harbor's settings file changed (the menu bar icon asks often).
    static var isSetUp: Bool {
        let stamp = (try? FileManager.default.attributesOfItem(atPath: settingsURL.path)[.modificationDate] as? Date) ?? .distantPast
        let key = stamp.description + "|" + socketPath
        if let c = setUpCache, c.key == key { return c.value }
        let v = (extraOptions() ?? "").contains("input-ipc-server=\(socketPath)")
        setUpCache = (key, v)
        return v
    }
    private static var setUpCache: (key: String, value: Bool)?

    /// The options with the line added (any older input-ipc-server line replaced).
    static func adding(to options: String) -> String {
        var lines = options.components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        lines.removeAll { $0.hasPrefix("input-ipc-server=") || $0.hasPrefix("--input-ipc-server=") }
        lines.append(optionLine)
        return lines.joined(separator: "\n")
    }

    enum SetupError: LocalizedError {
        case harborRunning, unreadable
        var errorDescription: String? {
            switch self {
            case .harborRunning: "Quit Harbor first: it saves its settings over the file while it runs."
            case .unreadable: "Harbor's settings file couldn't be read. Add the line in Harbor's settings instead."
            }
        }
    }

    /// Writes the line into Harbor's settings file (Harbor must be closed). A copy of the file as it
    /// was is kept next to it (settings.json.before-subling).
    static func writeSetting() throws {
        guard !harborRunning else { throw SetupError.harborRunning }
        guard let data = try? Data(contentsOf: settingsURL),
              var obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw SetupError.unreadable }
        let backup = settingsURL.deletingLastPathComponent().appendingPathComponent("settings.json.before-subling")
        if !FileManager.default.fileExists(atPath: backup.path) { try data.write(to: backup) }
        obj["mpvExtraOptions"] = adding(to: obj["mpvExtraOptions"] as? String ?? "")
        let out = try JSONSerialization.data(withJSONObject: obj, options: [.prettyPrinted, .withoutEscapingSlashes])
        try out.write(to: settingsURL, options: .atomic)
    }

    /// The setup dialog: what to add and where, with a button that does it.
    /// `firstRun`: Subling's first dialog, which also asks about opening at login.
    static func showDialog(firstRun: Bool = false) {
        NSApp.activate(ignoringOtherApps: true)
        let a = NSAlert()
        let login = firstRun ? OpenAtLogin.askBox() : nil
        a.accessoryView = login
        defer { OpenAtLogin.decide(login) }
        a.messageText = "Connect Subling to Harbor"
        a.informativeText = """
        Subling needs Harbor's player to share where it is. Add this line in Harbor → Settings → Playback → mpv.conf, in the “Advanced (mpv.conf)” box:

        \(optionLine)

        Then play something in Harbor: Subling's subtitles appear over the video.

        Or let Subling add it for you (Harbor must be closed while it does).
        """
        a.addButton(withTitle: harborRunning ? "Quit Harbor and Add It" : "Add It for Me")
        a.addButton(withTitle: "Copy the Line")
        a.addButton(withTitle: "Cancel")
        switch a.runModal() {
        case .alertFirstButtonReturn:
            Task { await addForMe() }
        case .alertSecondButtonReturn:
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(optionLine, forType: .string)
        default:
            break
        }
    }

    static func addForMe() async {
        let wasRunning = harborRunning
        if wasRunning {
            for app in NSRunningApplication.runningApplications(withBundleIdentifier: "app.harbor") { app.terminate() }
            for _ in 0..<50 where harborRunning { try? await Task.sleep(nanoseconds: 200_000_000) }
        }
        do {
            try writeSetting()
            if wasRunning, let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "app.harbor") {
                let cfg = NSWorkspace.OpenConfiguration()
                cfg.activates = true
                _ = try? await NSWorkspace.shared.openApplication(at: url, configuration: cfg)
            }
            let ok = NSAlert()
            ok.messageText = "Harbor is set up"
            ok.informativeText = "Play something in Harbor: Subling's subtitles appear over the video. Pick a subtitle track in Harbor in the language you're learning."
            ok.runModal()
        } catch {
            let e = NSAlert()
            e.messageText = "Couldn't change Harbor's settings"
            e.informativeText = error.localizedDescription + "\n\nAdd this line yourself in Harbor → Settings → Playback → mpv.conf (Advanced):\n\n" + optionLine
            e.runModal()
        }
    }
}
