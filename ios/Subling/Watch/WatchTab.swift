import SwiftUI
import UniformTypeIdentifiers
import WebKit

/// The main tab: a browser for videos with Subling's subtitles, lookups and bookmarks built in.
struct WatchTab: View {
    @Environment(WatchModel.self) private var watch
    @Environment(AppRouter.self) private var router
    @State private var showFile = false

    var body: some View {
        GeometryReader { geo in
            let landscape = geo.size.width > geo.size.height
            let full = landscape && !watch.showStart && watch.hasPage
            ZStack(alignment: .topLeading) {
                WebViewHost(webView: watch.webView)
                    .ignoresSafeArea(edges: full ? .all : [])
                if watch.showStart {
                    StartPage(showFile: $showFile)
                        .transition(.opacity)
                }
                if full {
                    Button {
                        UIApplication.shared.rotate(to: .portrait)
                    } label: {
                        Image(systemName: "arrow.down.right.and.arrow.up.left")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(.white)
                            .frame(width: 36, height: 36)
                            .background(.black.opacity(0.55), in: .circle)
                            .overlay(Circle().strokeBorder(.white.opacity(0.25), lineWidth: 0.5))
                    }
                    .padding(.leading, max(12, geo.safeAreaInsets.leading))
                    .padding(.top, 10)
                    .accessibilityLabel(Text("Exit Full Screen"))
                }
            }
            .safeAreaInset(edge: .top, spacing: 0) {
                if !full && !watch.showStart { BrowserBar(showFile: $showFile) }
            }
            .onChange(of: full, initial: true) { _, on in watch.setFullscreen(on) }
            .toolbar(full ? .hidden : .automatic, for: .tabBar)
            .statusBarHidden(full)
            .persistentSystemOverlays(full ? .hidden : .automatic)
            .animation(.easeOut(duration: 0.2), value: watch.showStart)
        }
        .sheet(isPresented: $showFile) { LocalVideoSheet() }
        .alert("Couldn't Open the File", isPresented: Binding(get: { watch.fileError != nil }, set: { if !$0 { watch.fileError = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(watch.fileError ?? "")
        }
    }
}

/// Back, forward, the address, and a menu — like Safari's compact bar.
private struct BrowserBar: View {
    @Environment(WatchModel.self) private var watch
    @Binding var showFile: Bool
    @State private var editing = false
    @State private var text = ""
    @FocusState private var focused: Bool

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 6) {
                if !editing {
                    Button { watch.webView.goBack() } label: { Image(systemName: "chevron.backward").frame(width: 36, height: 36) }
                        .disabled(!watch.canGoBack)
                        .accessibilityLabel(Text("Back"))
                    Button { watch.webView.goForward() } label: { Image(systemName: "chevron.forward").frame(width: 36, height: 36) }
                        .disabled(!watch.canGoForward)
                        .accessibilityLabel(Text("Forward"))
                }
                address
                if editing {
                    Button("Cancel") { stopEditing() }
                        .padding(.leading, 4)
                } else {
                    menu
                }
            }
            .font(.system(size: 17, weight: .medium))
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            ProgressView(value: watch.isLoading ? max(0.05, watch.progress) : 0)
                .progressViewStyle(.linear)
                .opacity(watch.isLoading ? 1 : 0)
                .frame(height: 2)
                .animation(.easeOut(duration: 0.2), value: watch.isLoading)
        }
        .background(.bar)
        .overlay(alignment: .bottom) { Divider() }
    }

    private var address: some View {
        HStack(spacing: 6) {
            if editing {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary).font(.subheadline)
                TextField("Search YouTube or enter address", text: $text)
                    .font(.body)
                    .focused($focused)
                    .keyboardType(.webSearch)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.go)
                    .onSubmit {
                        watch.go(text)
                        stopEditing()
                    }
            } else {
                Button {
                    text = watch.url?.isFileURL == true ? "" : (watch.url?.absoluteString ?? "")
                    editing = true
                    focused = true
                } label: {
                    HStack(spacing: 5) {
                        if watch.url?.scheme == "https" {
                            Image(systemName: "lock.fill").font(.caption2).foregroundStyle(.secondary)
                        } else if watch.url?.isFileURL == true {
                            Image(systemName: "film").font(.caption).foregroundStyle(.secondary)
                        }
                        Text(watch.displayAddress)
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(.primary)
                            .lineLimit(1)
                    }
                    .frame(maxWidth: .infinity)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(Text("Address: \(watch.displayAddress)"))
                .accessibilityHint(Text("Edit the address or search"))
            }
        }
        .padding(.horizontal, 12)
        .frame(height: 38)
        .background(Color(.tertiarySystemFill), in: .rect(cornerRadius: 12, style: .continuous))
    }

    private var menu: some View {
        Menu {
            Button { watch.webView.reload() } label: { Label("Reload", systemImage: "arrow.clockwise") }
            if let url = watch.shareURL {
                ShareLink(item: url) { Label("Share", systemImage: "square.and.arrow.up") }
                Button { UIApplication.shared.open(url) } label: { Label("Open in Safari", systemImage: "safari") }
            }
            Divider()
            Button { showFile = true } label: { Label("Play a Video from Files", systemImage: "folder") }
            Button { watch.goHome() } label: { Label("Start Page", systemImage: "square.grid.2x2") }
        } label: {
            Image(systemName: "ellipsis.circle").frame(width: 36, height: 36)
        }
        .accessibilityLabel(Text("More"))
    }

    private func stopEditing() {
        editing = false
        focused = false
    }
}

/// Hosts a web view that lives in a model (it must survive tab switches).
struct WebViewHost: UIViewRepresentable {
    let webView: WKWebView

    func makeUIView(context: Context) -> UIView {
        let box = UIView()
        box.backgroundColor = .clear
        attach(to: box)
        return box
    }

    func updateUIView(_ box: UIView, context: Context) {
        if webView.superview !== box { attach(to: box) }
    }

    private func attach(to box: UIView) {
        webView.removeFromSuperview()
        webView.frame = box.bounds
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        box.addSubview(webView)
    }
}
