import SwiftUI

extension AppModel {
    var settingValues: SettingValues { SettingValues(stored: doc.settings, defaults: ExtensionCode.defaults) }

    /// Writes one setting, `customMode.x` included.
    func write(_ key: String, _ value: JSONValue, also: [String: JSONValue] = [:]) async {
        let path = key.split(separator: ".", maxSplits: 1).map(String.init)
        let whole = settingValues[path[0]]
        await updateSettings { s in
            if path.count > 1 {
                var o = whole.objectValue ?? [:]
                o[path[1]] = value
                s[path[0]] = .object(o)
            } else {
                s[key] = value
            }
            s.merge(also) { $1 }
        }
    }
}

/// One setting's row: the control its kind calls for, reading and writing the extension's settings.
struct SettingControl: View {
    let item: SettingItem
    let value: JSONValue
    @Environment(AppModel.self) private var model

    private func write(_ v: JSONValue) {
        Task { await model.write(item.key, v, also: item.also) }
    }

    var body: some View {
        switch item.control {
        case .toggle:
            Toggle(isOn: Binding(get: { value.boolValue ?? false }, set: { write(.bool($0)) })) { SettingLabel(item: item) }
        case .onOff(let on, let off):
            Toggle(isOn: Binding(get: { value.stringValue == on }, set: { write(.string($0 ? on : off)) })) { SettingLabel(item: item) }
        case .member(let one):
            let all = value.arrayValue ?? []
            Toggle(isOn: Binding(get: { all.contains(.string(one)) }, set: { on in
                write(.array(all.filter { $0 != .string(one) } + (on ? [.string(one)] : [])))
            })) { SettingLabel(item: item) }
        case .pick(let choices):
            Picker(selection: Binding(get: { value }, set: { write($0) })) {
                ForEach(choices) { Text($0.title).tag($0.value) }
                // A value set elsewhere that isn't on the list still shows.
                if !choices.contains(where: { $0.value == value }) { Text(Self.plain(value)).tag(value) }
            } label: {
                SettingLabel(item: item)
            }
        case .playMode:
            NavigationLink {
                PlayModeView()
            } label: {
                LabeledContent(item.title) { Text(ExtensionCode.playModes.first { $0.id == value.stringValue }?.name ?? "") }
            }
        case .percent(let range, let step, let scale):
            SliderRow(item: item, range: range, step: step, value: value.doubleValue ?? range.lowerBound, scale: scale) { write(.number($0)) }
        case .seconds(let range, let step, let zero, let signed):
            StepperRow(item: item, range: range, step: step, value: value.doubleValue ?? 0, write: { write(.number($0)) }) { n in
                if n == 0, let zero { return zero }
                let text = Measurement(value: n, unit: UnitDuration.seconds)
                    .formatted(.measurement(width: .abbreviated, usage: .asProvided, numberFormatStyle: .number.precision(.fractionLength(0...2))))
                return signed && n > 0 ? "+" + text : text
            }
        case .pixels(let range, let step):
            StepperRow(item: item, range: range, step: step, value: value.doubleValue ?? 0, write: { write(.number($0)) }) { "\(Int($0)) px" }
        case .text(let placeholder, let kind):
            TextRow(item: item, placeholder: placeholder, kind: kind, value: value.stringValue ?? "") { write(.string($0)) }
        case .color:
            ColorRow(item: item, value: value.stringValue ?? "") { write(.string($0)) }
        }
    }

    private static func plain(_ v: JSONValue) -> String { v.stringValue ?? v.doubleValue?.formatted() ?? "" }
}

private struct SettingLabel: View {
    let item: SettingItem

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(item.title)
            if let help = item.help { Text(help).font(.footnote).foregroundStyle(.secondary) }
        }
    }
}

/// Follows the finger; written once, when it lets go. (Rounded to the step here: given a step, iOS
/// draws a dot for each.)
private struct SliderRow: View {
    let item: SettingItem
    let range: ClosedRange<Double>
    let step: Double
    let value: Double
    let scale: Double
    let write: (Double) -> Void
    @State private var moving: Double?

    var body: some View {
        let now = moving ?? value
        VStack(alignment: .leading, spacing: 4) {
            LabeledContent(item.title) { Text(Self.text(now, scale)).monospacedDigit() }
                .accessibilityHidden(true)
            Slider(value: Binding(get: { min(range.upperBound, max(range.lowerBound, now)) }, set: { moving = ($0 / step).rounded() * step }), in: range) {
                Text(item.title)
            } onEditingChanged: { editing in
                guard !editing, let m = moving else { return }
                write((m * 100).rounded() / 100)
                // Kept until the new value has come back, so the thumb doesn't jump.
                Task {
                    try? await Task.sleep(for: .milliseconds(300))
                    moving = nil
                }
            }
            .accessibilityValue(Text(Self.text(now, scale)))
        }
        .padding(.vertical, 2)
    }

    private static func text(_ v: Double, _ scale: Double) -> String { (v * scale / 100).formatted(.percent.precision(.fractionLength(0))) }
}

private struct StepperRow: View {
    let item: SettingItem
    let range: ClosedRange<Double>
    let step: Double
    let value: Double
    let write: (Double) -> Void
    let text: (Double) -> String

    var body: some View {
        Stepper(value: Binding(get: { value }, set: { write(($0 * 100).rounded() / 100) }), in: range, step: step) {
            LabeledContent(item.title) { Text(text(value)).monospacedDigit() }
        }
        .accessibilityValue(Text(text(value)))
    }
}

/// Written when the field is left, not at every letter.
private struct TextRow: View {
    let item: SettingItem
    let placeholder: String
    let kind: SettingItem.TextKind
    let value: String
    let write: (String) -> Void
    @State private var text = ""
    @FocusState private var focused: Bool
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading)) : AnyLayout(HStackLayout(spacing: 16))
        layout {
            SettingLabel(item: item).accessibilityHidden(true)
            Group {
                if kind == .secret { SecureField(placeholder, text: $text) } else { TextField(placeholder, text: $text) }
            }
            .focused($focused)
            .multilineTextAlignment(typeSize.isAccessibilitySize ? .leading : .trailing)
            .keyboardType(kind == .address ? .URL : .default)
            .textContentType(nil)
            .autocorrectionDisabled()
            .textInputAutocapitalization(.never)
            .submitLabel(.done)
            .accessibilityLabel(Text(item.title))
        }
        .onChange(of: value, initial: true) { if !focused { text = value } }
        .onChange(of: focused) { if !focused { save() } }
        .onDisappear(perform: save)
    }

    private func save() {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if t != value { write(t) }
    }
}

private struct ColorRow: View {
    let item: SettingItem
    let value: String
    let write: (String) -> Void
    @State private var picked: Color?
    @State private var saving: Task<Void, Never>?

    var body: some View {
        ColorPicker(item.title, selection: Binding(get: { picked ?? Color(hex: value) ?? .blue }, set: { c in
            picked = c
            // The picker reports every step of a drag.
            saving?.cancel()
            saving = Task {
                try? await Task.sleep(for: .milliseconds(350))
                if !Task.isCancelled, let hex = c.hex { write(hex) }
            }
        }), supportsOpacity: false)
        .onChange(of: value) { picked = nil }
    }
}

extension Color {
    /// "#4ea1ff"
    init?(hex: String) {
        guard hex.hasPrefix("#"), hex.count == 7, let n = Int(hex.dropFirst(), radix: 16) else { return nil }
        self.init(red: Double(n >> 16 & 255) / 255, green: Double(n >> 8 & 255) / 255, blue: Double(n & 255) / 255)
    }

    var hex: String? {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0
        guard UIColor(self).getRed(&r, green: &g, blue: &b, alpha: nil) else { return nil }
        func byte(_ c: CGFloat) -> Int { Int((min(1, max(0, c)) * 255).rounded()) }
        return String(format: "#%02x%02x%02x", byte(r), byte(g), byte(b))
    }
}
