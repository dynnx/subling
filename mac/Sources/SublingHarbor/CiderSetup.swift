import AppKit

/// "Connect to Cider…": Cider's API asks apps for an access key (unless that is turned off in
/// Cider). The person makes one in Cider and pastes it here; it stays in this app's preferences.
@MainActor
enum CiderSetup {
    static func showDialog(music: MusicSource) {
        NSApp.activate(ignoringOtherApps: true)
        let a = NSAlert()
        a.messageText = "Connect to Cider"
        a.informativeText = """
        Subling follows the song Cider plays through Cider's own connection for apps.

        1. In Cider, open Settings → Connectivity and turn on WebSockets API.
        2. Under Manage External Application Access, create an access key for Subling and copy it.
        3. Paste it below.

        (If you turned off "Require API tokens" in Cider, leave the box empty.)
        """
        let field = NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 300, height: 24))
        field.placeholderString = "Cider access key"
        field.stringValue = music.ciderToken ?? ""
        a.accessoryView = field
        a.addButton(withTitle: "Connect")
        a.addButton(withTitle: "Cancel")
        a.window.initialFirstResponder = field
        guard a.runModal() == .alertFirstButtonReturn else { return }
        let token = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        music.ciderToken = token.isEmpty ? nil : token
        Task {
            let ok = await MusicSource.checkCider(token: token)
            let r = NSAlert()
            switch ok {
            case .some(true):
                r.messageText = "Connected to Cider"
                r.informativeText = "Play a song in Cider and its lyrics open in Subling."
            case .some(false):
                r.messageText = "Cider didn't accept that key"
                r.informativeText = "Check the key in Cider → Settings → Connectivity → Manage External Application Access."
            case .none:
                r.messageText = "Cider isn't answering"
                r.informativeText = "Open Cider (and turn on its WebSockets API in Settings → Connectivity), then try again. The key is saved."
            }
            music.poll()
            r.runModal()
        }
    }
}
