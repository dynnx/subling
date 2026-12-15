import SwiftUI
import UniformTypeIdentifiers

/// A backup file, the same one the browsers write and read (the Backup part of
/// src/options/options.js), and putting the settings back to their defaults.
struct BackupView: View {
    @Environment(AppModel.self) private var model
    @State private var exporting = false
    @State private var importing = false
    @State private var confirmReset = false
    @State private var document: BackupFile?
    @State private var result: String?
    @State private var failed = false

    var body: some View {
        WideList {
            Section {
                Button { save() } label: { Label("Save a Backup", systemImage: "square.and.arrow.up") }
                Button { importing = true } label: { Label("Restore a Backup", systemImage: "square.and.arrow.down") }
            } footer: {
                VStack(alignment: .leading, spacing: 8) {
                    if let result { Text(result).foregroundStyle(failed ? Color.red : Color.primary) }
                    Text("Your words, bookmarks, cards, history and settings in one file. Restoring adds to what is here and removes nothing. Keys and the sync connection are never in the file.")
                }
            }
            Section {
                Button("Reset Settings", role: .destructive) { confirmReset = true }
                    .confirmationDialog("Put every setting back to its default?", isPresented: $confirmReset, titleVisibility: .visible) {
                        Button("Reset Settings", role: .destructive, action: reset)
                    } message: {
                        Text("Translation keys are removed too. Your languages, level, words, bookmarks and cards stay.")
                    }
            } footer: {
                Text("Your words, bookmarks and cards stay.")
            }
        }
        .navigationTitle("Backup and Reset")
        .navigationBarTitleDisplayMode(.inline)
        .fileExporter(isPresented: $exporting, document: document, contentType: .json, defaultFilename: "subling-backup-\(Day.key(.now))") { r in
            switch r {
            case .success: say(String(localized: "Backup saved."))
            case .failure(let e): say(e.localizedDescription, failed: true)
            }
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { r in
            do {
                let url = try r.get()
                let scoped = url.startAccessingSecurityScopedResource()
                defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                let json = try JSONValue.parse(Data(contentsOf: url))
                Task { await restore(json) }
            } catch {
                say(String(localized: "Couldn’t read the file. \(error.localizedDescription)"), failed: true)
            }
        }
    }

    private func say(_ text: String, failed: Bool = false) {
        result = text
        self.failed = failed
    }

    private func save() {
        do {
            document = BackupFile(data: try Backup.make(SublingRuntime.shared.store).data())
            exporting = true
        } catch {
            say(error.localizedDescription, failed: true)
        }
    }

    private func restore(_ json: JSONValue) async {
        guard !model.isDemo else { return }
        do {
            try await Backup.restore(json, into: .shared, model: model)
            say(String(localized: "Backup restored."))
        } catch {
            say(error.localizedDescription, failed: true)
        }
    }

    private func reset() {
        guard !model.isDemo else { return }
        var keep: [String: JSONValue] = ["onboarded": .bool(true)]
        for k in ["targetLang", "nativeLang", "knownLevel"] { keep[k] = model.setting(k) }
        guard let text = try? JSONValue.object(keep).data() else { return }
        SublingRuntime.shared.setStorage("sync", ["settings": String(decoding: text, as: UTF8.self)])
        say(String(localized: "Settings reset."))
    }
}

struct BackupFile: FileDocument {
    static let readableContentTypes: [UTType] = [.json]
    let data: Data

    init(data: Data) { self.data = data }
    init(configuration: ReadConfiguration) throws { data = configuration.file.regularFileContents ?? Data() }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper { FileWrapper(regularFileWithContents: data) }
}

@MainActor
extension Backup {
    static func make(_ store: StorageStore) -> JSONValue {
        var local: [String: JSONValue] = [:]
        for k in store.keys("local") where !skipped(k) { local[k] = store.value("local", k) }
        let settings = (store.value("sync", "settings")?.objectValue ?? [:]).filter { !secret($0.key) }
        return .object([
            "app": .string("subling"), "version": .number(1), "exportedAt": .string(Date.now.ISO8601Format()),
            "settings": .object(settings), "local": .object(local),
        ])
    }

    static func restore(_ json: JSONValue, into runtime: SublingRuntime, model: AppModel) async throws {
        guard json["app"]?.stringValue == "subling" else { throw Problem.notABackup }
        if let local = json["local"]?.objectValue {
            if let deck = local["deck"], let data = try? deck.data(), let any = try? JSONSerialization.jsonObject(with: data) {
                try await runtime.send(["type": "cards.restore", "deck": any])
            }
            var texts: [String: String] = [:]
            for (k, v) in merge(local, with: { runtime.store.value("local", $0) }) { texts[k] = String(decoding: try v.data(), as: UTF8.self) }
            if !texts.isEmpty { runtime.setStorage("local", texts) }
        }
        if let settings = json["settings"]?.objectValue {
            await model.updateSettings { $0.merge(settings.filter { !secret($0.key) }) { $1 } }
        }
    }
}
