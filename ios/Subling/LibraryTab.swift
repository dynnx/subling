import SwiftUI

/// Words: the language with how far it has come, and one short list of everything kept from videos.
/// Searching looks through every word of the language.
struct LibraryTab: View {
    @Environment(AppRouter.self) private var router
    @Environment(AppModel.self) private var model
    @State private var path: [LibraryPage] = LaunchOptions.value("-lang").map { [.words($0, .learning)] } ?? []
    @State private var search = ""

    var body: some View {
        NavigationStack(path: $path) {
            WordsTab(search: search, open: { path.append($0) })
                .navigationTitle("Words")
                .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search words")
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
                .refreshable { if model.connected { await model.sync() } }
                .navigationDestination(for: LibraryPage.self) { page in
                    switch page {
                    case .words(let lang, let status): WordListView(lang: lang, filter: status)
                    case .cards: CardsPage()
                    case .lines: BookmarksTab()
                    case .learnNext: LearnNextView()
                    case .lookups: LookupHistoryView()
                    }
                }
        }
        // Asked for from a video, a page or a shared link.
        .onChange(of: router.libraryPage, initial: true) { _, page in
            guard let page else { return }
            path = [page]
            router.libraryPage = nil
        }
    }
}

enum LibraryPage: Hashable {
    case words(String, WordStatus)
    case cards, lines, learnNext, lookups
}
