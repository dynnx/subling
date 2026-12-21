import SwiftUI
import WebKit

/// Every card, to look through, edit, pause or delete: the extension's Cards page (cards/cards.html),
/// the same one as in the browser. Studying is the app's own (Today → Review, or the button here), so
/// the page's study block and its title are left out, and it takes the app's rounded type.
struct CardsPage: View {
    @Environment(AppModel.self) private var model
    @Environment(AppRouter.self) private var router

    /// Laid over the page: no second title, no study block, and the app's type and corners.
    static let look = """
    .pagehead, #today { display: none !important; }
    body, button, input, select, textarea { font-family: ui-rounded, -apple-system, system-ui, sans-serif; }
    :root { --r: 14px; }
    .wrap { padding-top: 12px; }
    """

    var body: some View {
        ExtensionPage(url: WebScheme.url("cards/cards.html?native=1"), css: Self.look)
            .ignoresSafeArea(edges: .bottom)
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Cards")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if model.cardsDue > 0 {
                    ToolbarItem(placement: .primaryAction) {
                        Button { router.study = .review } label: { Label("Review \(model.cardsDue)", systemImage: "rectangle.stack") }
                            .labelStyle(.titleAndIcon)
                            .accessibilityIdentifier("cards.review")
                    }
                }
            }
            // Only while the page reads the cards out loud: its own bar takes the tab bar's place.
            .toolbar(router.cardsListening ? .hidden : .visible, for: .tabBar)
            .animation(.snappy, value: router.cardsListening)
            .onAppear { model.reloadDue() }
            .onDisappear { router.cardsListening = false }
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
