import SwiftUI

/// Words and saved lines in one tab, under one title: a switch at the top of the list, a search
/// field for the half that shows, and the gear for Settings.
struct LibraryTab: View {
    @Environment(AppRouter.self) private var router
    @Environment(AppModel.self) private var model
    @State private var path: [LibraryPage] = LaunchOptions.value("-lang").map { [.words($0, .learning)] } ?? []
    @State private var wordSearch = ""
    @State private var lineSearch = ""

    var body: some View {
        @Bindable var router = router
        let words = router.librarySection == .words
        NavigationStack(path: $path) {
            Group {
                if words {
                    WordsTab(section: $router.librarySection, search: wordSearch, open: { path.append($0) })
                } else {
                    BookmarksTab(section: $router.librarySection, search: lineSearch)
                }
            }
            .navigationTitle("Library")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: words ? $wordSearch : $lineSearch, placement: .navigationBarDrawer(displayMode: .always), prompt: words ? "Search words" : "Search saved lines")
            .autocorrectionDisabled()
            .textInputAutocapitalization(.never)
            .refreshable { if model.connected { await model.sync() } }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) { SettingsButton() }
            }
            .navigationDestination(for: LibraryPage.self) { page in
                switch page {
                case .words(let lang, let status): WordListView(lang: lang, filter: status)
                case .lookups: LookupHistoryView()
                }
            }
        }
        // A link to the other half, or to the looked-up words, isn't left under a pushed screen.
        .onChange(of: router.librarySection) { path = [] }
        .onChange(of: router.showLookups, initial: true) { _, show in
            guard show else { return }
            path = [.lookups]
            router.showLookups = false
        }
    }
}

enum LibraryPage: Hashable {
    case words(String, WordStatus)
    case lookups
}

/// The Words | Bookmarks switch at the top of Library's lists.
struct LibraryPicker: View {
    @Binding var section: LibrarySection

    var body: some View {
        Section {
            Picker("Library", selection: $section) {
                Text("Words").tag(LibrarySection.words)
                Text("Bookmarks").tag(LibrarySection.bookmarks)
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .listRowInsets(EdgeInsets())
            .listRowBackground(Color.clear)
        }
    }
}
