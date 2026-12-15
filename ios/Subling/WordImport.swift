import SwiftUI
import UniformTypeIdentifiers

/// A language's words as a spreadsheet file: the same columns as the browser's Words page.
struct WordsCSV: Transferable {
    let lang: String
    let words: [String: WordEntry]

    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(exportedContentType: .commaSeparatedText) { Data($0.text.utf8) }
            .suggestedFileName { "subling-words-\($0.lang).csv" }
    }

    var text: String {
        func cell(_ s: String) -> String { "\"" + s.replacingOccurrences(of: "\"", with: "\"\"") + "\"" }
        let names = ["New", "Learning", "Known", "Ignored"]
        let rows = words.filter { $0.value.status != 0 }.sorted { $0.key < $1.key }.map { w, e in
            let date = e.ts > 0 ? Date(timeIntervalSince1970: Double(e.ts) / 1000).ISO8601Format() : ""
            return [w, names[e.status], date].map(cell).joined(separator: ",")
        }
        return "\u{FEFF}" + (["word,status,changed"] + rows).joined(separator: "\r\n")
    }
}

/// Adds a list of words at once: pasted, or from a text or CSV file.
struct ImportWordsSheet: View {
    let lang: String
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var status: WordStatus = .known
    @State private var pickFile = false
    @State private var problem: String?

    private var words: [String] {
        var seen = Set<String>()
        return WordList.parse(text).map { WordNormalizer.normalize($0, lang: lang) }.filter { !$0.isEmpty && seen.insert($0).inserted }
    }

    var body: some View {
        let words = words
        NavigationStack {
            Form {
                Section {
                    TextEditor(text: $text)
                        .frame(minHeight: 140)
                        .autocorrectionDisabled()
                        .textInputAutocapitalization(.never)
                        .accessibilityLabel(Text("Words"))
                    Button { pickFile = true } label: { Label("Choose a File", systemImage: "folder") }
                } header: {
                    Text("Words")
                } footer: {
                    if let problem { Text(problem).foregroundStyle(.red) } else {
                        Text(words.isEmpty ? "One word per line. From a CSV file, the first column is used." : "^[\(words.count) word](inflect: true)")
                    }
                }
                Section {
                    Picker("Mark As", selection: $status) {
                        ForEach([WordStatus.known, .learning, .ignored]) { s in Text(s.title).tag(s) }
                    }
                } footer: {
                    Text("Words already in your list get this status too.")
                }
            }
            .navigationTitle("Import Words")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") {
                        model.setStatus(status, words: words, in: lang)
                        dismiss()
                    }
                    .disabled(words.isEmpty)
                }
            }
            .fileImporter(isPresented: $pickFile, allowedContentTypes: [.plainText, .commaSeparatedText, .tabSeparatedText]) { result in
                do {
                    let url = try result.get()
                    let scoped = url.startAccessingSecurityScopedResource()
                    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                    text = String(decoding: try Data(contentsOf: url), as: UTF8.self)
                    problem = nil
                } catch {
                    problem = error.localizedDescription
                }
            }
        }
    }
}
