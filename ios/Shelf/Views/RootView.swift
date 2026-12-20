import SwiftUI
import SwiftData

struct RootView: View {
    @Query private var books: [Book]
    @AppStorage("familyName") private var name = ""
    @AppStorage("familySharingOn") private var sharingOn = false

    /// Changes whenever anything shareable changes, so the shared copy stays current.
    private var signature: String {
        books.map { "\($0.title)|\($0.author)|\($0.statusRaw)|\($0.rating)|\($0.currentPage)|\($0.coverURL ?? "")" }
            .joined(separator: ";")
    }

    var body: some View {
        TabView {
            LibraryView()
                .tabItem { Label("Library", systemImage: "books.vertical") }
            #if !FREE
            FamilyView()
                .tabItem { Label("Family", systemImage: "person.2") }
            #endif
            StatsView()
                .tabItem { Label("Stats", systemImage: "chart.bar") }
            SettingsView()
                .tabItem { Label("Settings", systemImage: "gearshape") }
        }
        #if !FREE
        .task(id: signature) {
            guard sharingOn, !name.isEmpty else { return }
            try? await Task.sleep(for: .seconds(3))
            if Task.isCancelled { return }
            try? await FamilyStore.publish(books: books, name: name)
        }
        #endif
    }
}
