import SwiftUI
import SwiftData

struct LibraryView: View {
    @Environment(\.modelContext) private var context
    @Query(sort: \Book.dateAdded, order: .reverse) private var books: [Book]
    @State private var filter: ReadingStatus = .reading
    @State private var search = ""
    @State private var showAdd = false

    private var shown: [Book] {
        books.filter { $0.status == filter &&
            (search.isEmpty || $0.title.localizedCaseInsensitiveContains(search)
             || $0.author.localizedCaseInsensitiveContains(search)) }
    }

    private let columns = [GridItem(.adaptive(minimum: 105), spacing: 16)]

    var body: some View {
        NavigationStack {
            ScrollView {
                Picker("Shelf", selection: $filter) {
                    ForEach(ReadingStatus.allCases) { s in
                        Text("\(s.rawValue) (\(books.filter { $0.status == s }.count))").tag(s)
                    }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal)

                if shown.isEmpty {
                    ContentUnavailableView("No books here yet", systemImage: "book.closed",
                                           description: Text("Tap + to add a book."))
                        .padding(.top, 60)
                } else {
                    LazyVGrid(columns: columns, spacing: 20) {
                        ForEach(shown) { book in
                            NavigationLink(value: book) { card(book) }
                                .buttonStyle(.plain)
                                .contextMenu {
                                    Button("Delete", systemImage: "trash", role: .destructive) {
                                        context.delete(book)
                                    }
                                }
                        }
                    }
                    .padding()
                }
            }
            .navigationTitle("Library")
            .navigationDestination(for: Book.self) { BookDetailView(book: $0) }
            .searchable(text: $search)
            .task {
                for book in books where book.coverURL == nil {
                    if let r = await OpenLibrary.lookup(title: book.title, author: book.author) {
                        book.coverURL = r.coverURL
                    }
                }
            }
            .toolbar {
                Button("Add", systemImage: "plus") { showAdd = true }
            }
            .sheet(isPresented: $showAdd) { AddBookView(defaultStatus: filter) }
        }
    }

    private func card(_ book: Book) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            CoverView(book: book)
            if book.status == .reading, book.pageCount > 0 {
                ProgressView(value: book.progress).tint(.indigo)
            }
            if book.status == .finished, book.rating > 0 {
                HStack(spacing: 1) {
                    ForEach(0..<book.rating, id: \.self) { _ in
                        Image(systemName: "star.fill").font(.system(size: 9)).foregroundStyle(.yellow)
                    }
                }
            }
            Text(book.title).font(.caption.bold()).lineLimit(2)
            Text(book.author).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
        }
    }
}
