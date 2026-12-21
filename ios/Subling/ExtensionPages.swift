import SwiftUI
import WebKit

/// One of the extension's own pages (Cards, Reader, Study) in a web view, with chrome.* from
/// the app (SublingRuntime). Links to the web open in Watch.
struct ExtensionPage: View {
    let path: String
    @State private var holder: PageHolder

    init(path: String) {
        self.path = path
        _holder = State(initialValue: PageHolder(url: WebScheme.url(path)))
    }

    init(url: URL, css: String? = nil) {
        self.path = url.path
        _holder = State(initialValue: PageHolder(url: url, css: css))
    }

    var body: some View {
        if SublingRuntime.shared.hasWebCode {
            WebViewHost(webView: holder.webView)
        } else {
            ContentUnavailableView("Web Code Missing", systemImage: "exclamationmark.triangle",
                                   description: Text("This build has no Subling web code. Run “npm run build:ios”, then build the app again."))
        }
    }
}

@MainActor
private final class PageHolder {
    let webView: WKWebView
    init(url: URL, css: String? = nil) { webView = SublingRuntime.shared.makePage(url, css: css) }
}

/// A page the extension opened (tabs.create) that has no screen of its own in the app, like the Reader.
struct ExtensionPageSheet: View {
    let url: URL
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ExtensionPage(url: url)
                .ignoresSafeArea(edges: .bottom)
                .background(Color(.systemGroupedBackground))
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
                }
        }
    }

    private var title: LocalizedStringKey {
        if url.path.contains("reader") { return "Reader" }
        return "Subling"
    }
}

/// A word or a saved line on the Study page (study/study.html): every word can be tapped and opens
/// Subling's lookup card, the same one as on subtitles. Shown from Words and Bookmarks.
struct StudySheet: View {
    let title: String
    let params: [(String, String)]
    /// "Watch from 1:23" for a saved line; nil for a word.
    var watchLabel: String? = nil
    var watch: (() -> Void)? = nil
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ExtensionPage(url: Self.url(params))
                .ignoresSafeArea(edges: watch == nil ? .bottom : [])
                .background(Color(.systemGroupedBackground))
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
                }
                // A saved line: watching it again is a full-width button of its own below the page,
                // so the lookup card never sits under it.
                .safeAreaInset(edge: .bottom) {
                    if let watch, let watchLabel {
                        Button {
                            dismiss()
                            watch()
                        } label: {
                            Label(watchLabel, systemImage: "play.fill")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.large)
                        .padding(.horizontal, 20)
                        .padding(.vertical, 8)
                        .background(Color(.systemGroupedBackground))
                    }
                }
        }
    }

    /// study.html#w=…&l=… with every value fully percent-encoded (URLComponents leaves & and + alone).
    static func url(_ params: [(String, String)]) -> URL {
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")
        let fragment = params
            .filter { !$0.1.isEmpty }
            .map { "\($0.0)=\($0.1.addingPercentEncoding(withAllowedCharacters: allowed) ?? "")" }
            .joined(separator: "&")
        return URL(string: WebScheme.url("study/study.html").absoluteString + "#" + fragment)!
    }
}
