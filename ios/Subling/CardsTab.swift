import SwiftUI
import WebKit

/// Subling's own cards: the extension's Cards page (cards/cards.html), the same one as in the
/// browser — every card with its picture and audio, and studying them on a schedule.
/// While a study session runs, the page asks for the tab bar to step aside.
struct CardsTab: View {
    @Environment(AppRouter.self) private var router
    @Environment(AppModel.self) private var model

    /// `#study` starts studying as the page loads; the number makes each request a fresh load.
    private var url: URL {
        let n = router.studyRequests
        return WebScheme.url(n == 0 ? "cards/cards.html" : "cards/cards.html?n=\(n)#study")
    }

    var body: some View {
        ExtensionPage(url: url)
            .id(router.studyRequests)
            .ignoresSafeArea(edges: .bottom)
            .background(Color(.systemGroupedBackground))
            .toolbar(router.studying ? .hidden : .visible, for: .tabBar)
            .animation(.default, value: router.studying)
            .onAppear { model.reloadDue() }
    }
}

/// Plays one moment of a YouTube video (a card's line). YouTube's player needs an http(s) page
/// around it, so the embed is loaded in a page whose address names the app, as YouTube asks of apps.
struct ClipSheet: View {
    let clip: ClipRequest
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                ClipPlayer(clip: clip)
                    .aspectRatio(16 / 9, contentMode: .fit)
                    .clipShape(.rect(cornerRadius: 12))
                    .background(.black, in: .rect(cornerRadius: 12))
                Spacer(minLength: 0)
            }
            .padding()
            .navigationTitle(clip.title.isEmpty ? String(localized: "Clip") : clip.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
}

private struct ClipPlayer: UIViewRepresentable {
    let clip: ClipRequest

    func makeUIView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.websiteDataStore = .nonPersistent()
        let wv = WKWebView(frame: .zero, configuration: cfg)
        wv.silenceInSimulator()
        wv.isOpaque = false
        wv.backgroundColor = .black
        wv.scrollView.isScrollEnabled = false
        var c = URLComponents(string: "https://www.youtube-nocookie.com/embed/\(clip.videoId)")!
        c.queryItems = [
            URLQueryItem(name: "start", value: String(clip.start)),
            URLQueryItem(name: "end", value: String(clip.end)),
            URLQueryItem(name: "autoplay", value: "1"),
            URLQueryItem(name: "playsinline", value: "1"),
            URLQueryItem(name: "rel", value: "0"),
        ]
        let src = c.url?.absoluteString ?? ""
        let html = """
        <!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>html,body{margin:0;height:100%;background:#000}iframe{position:fixed;inset:0;width:100%;height:100%;border:0}</style>
        <iframe src="\(src)" allow="autoplay; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>
        """
        wv.loadHTMLString(html, baseURL: URL(string: "https://io.github.dynnx.subling/"))
        return wv
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}
