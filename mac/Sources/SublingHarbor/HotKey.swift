import AppKit
import Carbon.HIToolbox

/// The key that gives Subling the keyboard while Harbor is in front (⌃⌥S unless changed in
/// Settings). A hot key needs no permission. Saved as "hotKeyCode", "hotKeyMods" (Carbon's
/// modifier bits) and "hotKeyLabel" (how it reads, "⌃⌥S").
@MainActor
enum HotKey {
    private static let d = UserDefaults.standard
    private static var ref: EventHotKeyRef?
    private static var installed = false
    static var onPress: (() -> Void)?

    static var code: Int { d.object(forKey: "hotKeyCode") as? Int ?? kVK_ANSI_S }
    static var mods: Int { d.object(forKey: "hotKeyMods") as? Int ?? (controlKey | optionKey) }
    static var label: String { d.string(forKey: "hotKeyLabel") ?? "⌃⌥S" }
    /// It couldn't be had (another app holds it): Settings says so.
    private(set) static var failed = false

    /// Takes the saved key. False when another app already has it.
    @discardableResult
    static func register() -> Bool {
        if !installed {
            installed = true
            var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
            InstallEventHandler(GetApplicationEventTarget(), { _, _, _ -> OSStatus in
                DispatchQueue.main.async { MainActor.assumeIsolated { HotKey.onPress?() } }
                return noErr
            }, 1, &spec, nil, nil)
        }
        if let ref { UnregisterEventHotKey(ref) }
        ref = nil
        let id = EventHotKeyID(signature: OSType(0x534C4842), id: 1) // 'SLHB'
        let r = RegisterEventHotKey(UInt32(code), UInt32(mods), id, GetApplicationEventTarget(), 0, &ref)
        failed = r != noErr
        if failed { EarsServer.log.error("the hot key \(label, privacy: .public) is taken (\(r))") }
        return !failed
    }

    /// A key pressed in the recorder: at least ⌃, ⌥ or ⌘ with it (else it would take a plain key
    /// from every app). nil when it can't be a hot key.
    static func accept(_ e: NSEvent) -> (code: Int, mods: Int, label: String)? {
        let f = e.modifierFlags.intersection(.deviceIndependentFlagsMask)
        guard !f.intersection([.control, .option, .command]).isEmpty else { return nil }
        var m = 0, l = ""
        if f.contains(.control) { m |= controlKey; l += "⌃" }
        if f.contains(.option) { m |= optionKey; l += "⌥" }
        if f.contains(.shift) { m |= shiftKey; l += "⇧" }
        if f.contains(.command) { m |= cmdKey; l += "⌘" }
        let names: [Int: String] = [kVK_Space: "Space", kVK_Return: "↩", kVK_Tab: "⇥", kVK_Delete: "⌫", kVK_Escape: "⎋",
                                    kVK_LeftArrow: "←", kVK_RightArrow: "→", kVK_UpArrow: "↑", kVK_DownArrow: "↓"]
        let key = names[Int(e.keyCode)] ?? (e.charactersIgnoringModifiers ?? "").uppercased()
        guard !key.isEmpty, Int(e.keyCode) != kVK_Escape else { return nil }
        return (Int(e.keyCode), m, l + key)
    }

    /// Saves and takes a new key; back to the old one if it can't be had.
    static func set(code: Int, mods: Int, label: String) -> Bool {
        let old = (d.object(forKey: "hotKeyCode"), d.object(forKey: "hotKeyMods"), d.object(forKey: "hotKeyLabel"))
        d.set(code, forKey: "hotKeyCode")
        d.set(mods, forKey: "hotKeyMods")
        d.set(label, forKey: "hotKeyLabel")
        if register() { return true }
        d.set(old.0, forKey: "hotKeyCode")
        d.set(old.1, forKey: "hotKeyMods")
        d.set(old.2, forKey: "hotKeyLabel")
        register()
        return false
    }
}
