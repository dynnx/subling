import SwiftUI

/// Words and Bookmarks in one tab, switched with the segmented control in the title bar.
struct LibraryTab: View {
    @Environment(AppRouter.self) private var router

    var body: some View {
        @Bindable var router = router
        switch router.librarySection {
        case .words: WordsTab(section: $router.librarySection)
        case .bookmarks: BookmarksTab(section: $router.librarySection)
        }
    }
}

/// The Words | Bookmarks control at the top of Library.
struct LibraryPicker: View {
    @Binding var section: LibrarySection

    var body: some View {
        Picker("Library", selection: $section) {
            Text("Words").tag(LibrarySection.words)
            Text("Bookmarks").tag(LibrarySection.bookmarks)
        }
        .pickerStyle(.segmented)
        .frame(minWidth: 220)
        .fixedSize()
    }
}
