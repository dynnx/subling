import SwiftUI
import UniformTypeIdentifiers

/// What Watch shows before a video: search, YouTube, a link on the clipboard, your own files.
struct StartPage: View {
    @Environment(WatchModel.self) private var watch
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase
    @Binding var showFile: Bool
    @State private var query = ""
    @State private var clipboardHasLink = false
    @FocusState private var searchFocused: Bool

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack(spacing: 8) {
                        Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                        TextField("Search YouTube or enter address", text: $query)
                            .focused($searchFocused)
                            .keyboardType(.webSearch)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .submitLabel(.go)
                            .onSubmit {
                                watch.go(query)
                                query = ""
                            }
                    }
                    .padding(.vertical, 2)
                    if clipboardHasLink {
                        PasteLinkRow()
                    }
                } footer: {
                    Text("Searches find videos on YouTube. Pick one with subtitles in \(Language.displayName(model.targetLang)).")
                }

                if watch.hasPage && !watch.title.isEmpty {
                    Section("Continue Watching") {
                        Button {
                            watch.showStart = false
                        } label: {
                            Label {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(watch.title).foregroundStyle(.primary).lineLimit(2)
                                    Text(watch.displayAddress).font(.footnote).foregroundStyle(.secondary)
                                }
                            } icon: {
                                Image(systemName: "play.fill")
                            }
                        }
                    }
                }

                Section {
                    SourceRow(title: "YouTube", detail: "Videos with subtitles in many languages", symbol: "play.rectangle.fill", tint: .red) {
                        watch.open(URL(string: "https://m.youtube.com/")!)
                    }
                    SourceRow(title: "A Video from Files", detail: "Your own video, with a subtitle file if you have one", symbol: "folder.fill", tint: .blue) {
                        showFile = true
                    }
                } header: {
                    Text("Watch")
                }

                Section {
                    TipRow(symbol: "hand.tap", text: "Tap a word in the subtitles to look it up and mark it.")
                    TipRow(symbol: "bookmark", text: "Tap the bookmark beside a line to save it for later.")
                    TipRow(symbol: "rectangle.landscape.rotate", text: "Turn your iPhone for a full-screen picture with subtitles.")
                } header: {
                    Text("How It Works")
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("Watch")
            .toolbar {
                if watch.hasPage {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button("Done") { watch.showStart = false }
                    }
                }
            }
        }
        .onAppear(perform: checkClipboard)
        .onChange(of: scenePhase) { _, p in if p == .active { checkClipboard() } }
        .onReceive(NotificationCenter.default.publisher(for: UIPasteboard.changedNotification)) { _ in checkClipboard() }
    }

    /// Looks for a link on the clipboard without reading it (no paste banner): the Paste Link button
    /// reads it only when tapped.
    private func checkClipboard() {
        UIPasteboard.general.detectPatterns(for: [\.probableWebURL]) { result in
            let has = (try? result.get())?.contains(\.probableWebURL) ?? false
            Task { @MainActor in clipboardHasLink = has }
        }
    }
}

/// The system paste control: reading the clipboard through it shows no "pasted from" banner.
private struct PasteLinkRow: View {
    @Environment(WatchModel.self) private var watch

    var body: some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text("Link on the Clipboard").font(.body)
                Text("Open a video you copied, like a YouTube share link.").font(.footnote).foregroundStyle(.secondary)
            }
            Spacer(minLength: 8)
            PasteButton(supportedContentTypes: [.url, .plainText]) { providers in
                Task { await open(providers) }
            }
            .buttonBorderShape(.capsule)
            .labelStyle(.titleOnly)
            .tint(.accentColor)
        }
    }

    private func open(_ providers: [NSItemProvider]) async {
        for p in providers {
            if p.canLoadObject(ofClass: URL.self), let url = try? await p.loadURL() {
                await MainActor.run { watch.open(url) }
                return
            }
            if p.canLoadObject(ofClass: NSString.self), let s = try? await p.loadString() {
                let text = s.trimmingCharacters(in: .whitespacesAndNewlines)
                let found = Self.firstLink(in: text)
                await MainActor.run {
                    if let found { watch.open(found) } else { watch.go(text) }
                }
                return
            }
        }
    }

    static func firstLink(in text: String) -> URL? {
        guard let d = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return nil }
        return d.firstMatch(in: text, range: NSRange(text.startIndex..., in: text))?.url
    }
}

private extension NSItemProvider {
    func loadURL() async throws -> URL? {
        try await withCheckedThrowingContinuation { c in
            _ = loadObject(ofClass: URL.self) { url, err in
                if let err { c.resume(throwing: err) } else { c.resume(returning: url) }
            }
        }
    }

    func loadString() async throws -> String? {
        try await withCheckedThrowingContinuation { c in
            _ = loadObject(ofClass: NSString.self) { s, err in
                if let err { c.resume(throwing: err) } else { c.resume(returning: s as? String) }
            }
        }
    }
}

private struct SourceRow: View {
    let title: LocalizedStringKey
    let detail: LocalizedStringKey
    let symbol: String
    let tint: Color
    let action: () -> Void
    @ScaledMetric(relativeTo: .body) private var tile: CGFloat = 34

    var body: some View {
        Button(action: action) {
            HStack(spacing: 14) {
                Image(systemName: symbol)
                    .font(.body.weight(.semibold))
                    .foregroundStyle(.white)
                    .frame(width: tile, height: tile)
                    .background(tint.gradient, in: .rect(cornerRadius: 8, style: .continuous))
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).foregroundStyle(.primary)
                    Text(detail).font(.footnote).foregroundStyle(.secondary)
                }
                Spacer(minLength: 4)
                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.tertiary)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
    }
}

private struct TipRow: View {
    let symbol: String
    let text: LocalizedStringKey

    var body: some View {
        Label {
            Text(text).font(.subheadline).fixedSize(horizontal: false, vertical: true)
        } icon: {
            Image(systemName: symbol).foregroundStyle(.secondary)
        }
    }
}

/// Pick a video and, optionally, its subtitle file.
struct LocalVideoSheet: View {
    @Environment(WatchModel.self) private var watch
    @Environment(\.dismiss) private var dismiss
    @State private var video: URL?
    @State private var subtitle: URL?
    @State private var target: Picking = .video
    @State private var importing = false

    enum Picking: Identifiable {
        case video, subtitle
        var id: Int { self == .video ? 0 : 1 }
    }

    static let subtitleTypes: [UTType] = ["srt", "vtt", "ass", "ssa", "ttml", "dfxp", "sbv"].compactMap { UTType(filenameExtension: $0) } + [.plainText, .xml]

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    FileRow(title: "Video", file: video, symbol: "film") { target = .video; importing = true }
                    FileRow(title: "Subtitles", file: subtitle, symbol: "captions.bubble", optional: true) { target = .subtitle; importing = true }
                } footer: {
                    Text("Subtitles in the language you learn: .srt, .vtt or .ass. Subling adds the translation line. Without a file, drop one on the video later or use subtitles inside the video.")
                }
            }
            .navigationTitle("Your Video")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Play") {
                        guard let video else { return }
                        let sub = subtitle
                        dismiss()
                        Task { await watch.playFile(video: video, subtitle: sub) }
                    }
                    .disabled(video == nil)
                }
            }
            .fileImporter(isPresented: $importing,
                          allowedContentTypes: target == .subtitle ? Self.subtitleTypes : [.movie, .video, .mpeg4Movie, .quickTimeMovie, .audiovisualContent]) { result in
                guard case .success(let url) = result else { return }
                if target == .subtitle { subtitle = url } else { video = url }
            }
        }
        .presentationDetents([.medium, .large])
    }
}

private struct FileRow: View {
    let title: LocalizedStringKey
    let file: URL?
    let symbol: String
    var optional = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: symbol).foregroundStyle(.tint).frame(width: 26)
                Text(title).foregroundStyle(.primary)
                Spacer(minLength: 8)
                Text(file?.lastPathComponent ?? (optional ? String(localized: "Optional") : String(localized: "Choose…")))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .truncationMode(.middle)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
    }
}
