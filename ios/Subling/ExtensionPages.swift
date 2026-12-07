import SwiftUI
import WebKit

/// One of the extension's own pages (Reader, Settings, Library) in a web view, with chrome.* from
/// the app (SublingRuntime). Links to the web open in Watch.
struct ExtensionPage: View {
    let path: String
    @State private var holder: PageHolder

    init(path: String) {
        self.path = path
        _holder = State(initialValue: PageHolder(url: WebScheme.url(path)))
    }

    init(url: URL) {
        self.path = url.path
        _holder = State(initialValue: PageHolder(url: url))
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
    init(url: URL) { webView = SublingRuntime.shared.makePage(url) }
}

/// The Reader tab: paste a text or open an article, tap words like in subtitles.
struct HomeTab: View {
    var body: some View {
        ExtensionPage(path: "home/home.html")
            .ignoresSafeArea(edges: .bottom)
            .background(Color(.systemGroupedBackground))
    }
}

struct ReaderTab: View {
    var body: some View {
        ExtensionPage(path: "reader/reader.html")
            .ignoresSafeArea(edges: .bottom)
            .background(Color(.systemBackground))
    }
}

/// A page the extension opened (tabs.create), e.g. its settings.
struct ExtensionPageSheet: View {
    let url: URL
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ExtensionPage(url: url)
                .ignoresSafeArea(edges: .bottom)
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
                }
        }
    }

    private var title: LocalizedStringKey {
        if url.path.contains("options") { return "All Settings" }
        if url.path.contains("library") { return "Library" }
        if url.path.contains("reader") { return "Reader" }
        return "Subling"
    }
}
