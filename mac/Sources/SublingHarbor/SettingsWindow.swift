import AppKit
import SwiftUI

/// Subling's own Settings window (⌘,): what belongs to the Mac app, and where each player stands
/// with a button that fixes it. Everything else (words, translations, look, sync) is on the full
/// Settings page, one click away.
@MainActor
final class SettingsWindow: NSObject, NSWindowDelegate {
    static let shared = SettingsWindow()
    private var window: NSWindow?
    let model = SettingsModel()

    func show() {
        model.refresh()
        model.watch(true)
        if let window {
            NSApp.activate(ignoringOtherApps: true)
            return window.makeKeyAndOrderFront(nil)
        }
        let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 520, height: 540), styleMask: [.titled, .closable], backing: .buffered, defer: false)
        w.title = "Subling Settings"
        w.contentView = NSHostingView(rootView: SettingsView(model: model))
        w.isReleasedWhenClosed = false
        w.delegate = self
        w.center()
        w.setFrameAutosaveName("Subling-settings")
        window = w
        Quiet.end()
        NSApp.activate(ignoringOtherApps: true)
        w.makeKeyAndOrderFront(nil)
    }

    func windowWillClose(_ notification: Notification) {
        model.watch(false)
        model.recording = false
    }
}

/// What the Settings window shows, read from the app every second while it is open.
@MainActor
final class SettingsModel: ObservableObject {
    struct Row: Equatable {
        var state: String
        var good: Bool? // green, orange, or grey (nil: nothing to do with it here)
        var fix: String? // the button's title, nil: nothing to do
    }

    @Published var openAtLogin = false
    @Published var loginBlocked = false
    @Published var lyricsOn = true
    @Published var autoOpen = true
    @Published var mini = false
    @Published var overVideo = true
    @Published var hotKey = ""
    @Published var hotKeyNote = ""
    @Published var recording = false { didSet { record(recording) } }
    @Published var music = Row(state: "", good: nil)
    @Published var cider = Row(state: "", good: nil)
    @Published var harbor = Row(state: "", good: nil)
    @Published var browsers = Row(state: "", good: nil)

    /// Filled in by the app (main.swift): reading its state, and what the buttons do.
    var read: ((SettingsModel) -> Void)?
    var act: ((Action) -> Void)?
    enum Action { case login(Bool), lyrics(Bool), autoOpen(Bool), mini(Bool), overVideo(Bool), fixMusic, fixCider, fixHarbor, pair, allSettings, loginItems }

    private var timer: Timer?
    private var monitor: Any?

    func refresh() {
        read?(self)
        if !recording {
            hotKey = HotKey.label
            if HotKey.failed { hotKeyNote = "Another app has this key: choose another." }
        }
    }

    func watch(_ on: Bool) {
        timer?.invalidate()
        timer = nil
        guard on else { return }
        let t = Timer(timeInterval: 1, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.refresh() } }
        t.tolerance = 0.3
        RunLoop.main.add(t, forMode: .common)
        timer = t
    }

    func set(_ a: Action) {
        act?(a)
        refresh()
    }

    /// The next key pressed (with ⌃, ⌥ or ⌘) becomes the hot key; Escape stops.
    private func record(_ on: Bool) {
        if let monitor { NSEvent.removeMonitor(monitor) }
        monitor = nil
        guard on else { return }
        hotKey = "Press the new keys…"
        hotKeyNote = "With ⌃, ⌥ or ⌘. Escape to stop."
        monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] e in
            guard let self else { return e }
            if Int(e.keyCode) == 53 { // Escape
                self.hotKeyNote = ""
                self.recording = false
                self.hotKey = HotKey.label
                return nil
            }
            guard let k = HotKey.accept(e) else {
                self.hotKeyNote = "Use ⌃, ⌥ or ⌘ with the key."
                return nil
            }
            let ok = HotKey.set(code: k.code, mods: k.mods, label: k.label)
            self.hotKeyNote = ok ? "" : "\(k.label) is taken by another app: choose another."
            self.recording = false
            self.hotKey = HotKey.label
            return nil
        }
    }
}

struct SettingsView: View {
    @ObservedObject var model: SettingsModel

    var body: some View {
        TabView {
            general.tabItem { Label("General", systemImage: "gearshape") }
            connections.tabItem { Label("Connections", systemImage: "link") }
        }
        .padding(20)
        .frame(width: 520, height: 540)
    }

    private func bind(_ v: Bool, _ a: @escaping (Bool) -> SettingsModel.Action) -> Binding<Bool> {
        Binding(get: { v }, set: { model.set(a($0)) })
    }

    private var general: some View {
        Form {
            Section {
                Toggle("Open Subling when I log in", isOn: bind(model.openAtLogin, { .login($0) }))
                if model.loginBlocked {
                    HStack {
                        Text("Switched off in System Settings.").foregroundStyle(.secondary)
                        Button("Open Login Items…") { model.set(.loginItems) }
                    }
                }
            } footer: {
                Text("So your browser can always have subtitles made from a video's sound.").foregroundStyle(.secondary)
            }
            Section("Lyrics") {
                Toggle("Lyrics for Apple Music and Cider", isOn: bind(model.lyricsOn, { .lyrics($0) }))
                Toggle("Open lyrics automatically when a song starts", isOn: bind(model.autoOpen, { .autoOpen($0) }))
                    .disabled(!model.lyricsOn)
                Toggle("Mini lyrics over every window", isOn: bind(model.mini, { .mini($0) }))
                    .disabled(!model.lyricsOn)
            }
            Section("Films") {
                Toggle("Show Subling over the video", isOn: bind(model.overVideo, { .overVideo($0) }))
                LabeledContent("Give Subling the keyboard") {
                    Button(model.hotKey) { model.recording.toggle() }
                        .help("Subling's keys (A, S, D, 1–4…) then work over Harbor until you click it.")
                }
                if !model.hotKeyNote.isEmpty { Text(model.hotKeyNote).foregroundStyle(.secondary).font(.callout) }
            }
            HStack {
                Spacer()
                Button("All Subling Settings…") { model.set(.allSettings) }
                    .help("Words, translations, look, keys and sync")
            }
        }
        .formStyle(.grouped)
    }

    private var connections: some View {
        Form {
            row("Apple Music", "music.note", model.music) { model.set(.fixMusic) }
            row("Cider", "music.note.house", model.cider) { model.set(.fixCider) }
            row("Harbor", "film", model.harbor) { model.set(.fixHarbor) }
            row("Browsers", "globe", model.browsers) { model.set(.pair) }
        }
        .formStyle(.grouped)
    }

    private func row(_ name: String, _ icon: String, _ r: SettingsModel.Row, fix: @escaping () -> Void) -> some View {
        HStack(spacing: 10) {
            Image(systemName: icon).frame(width: 20).foregroundStyle(.secondary)
            VStack(alignment: .leading, spacing: 2) {
                Text(name)
                HStack(spacing: 5) {
                    Circle().fill(r.good.map { $0 ? Color.green : Color.orange } ?? Color.secondary.opacity(0.5)).frame(width: 7, height: 7).accessibilityHidden(true)
                    Text(r.state).foregroundStyle(.secondary).font(.callout)
                }
            }
            Spacer()
            if let f = r.fix { Button(f, action: fix) }
        }
    }
}
