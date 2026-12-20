import SwiftUI
import SwiftData

struct AddBookView: View {
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    let defaultStatus: ReadingStatus

    @State private var query = ""
    @State private var results: [BookResult] = []
    @State private var searching = false
    @State private var title = ""
    @State private var author = ""
    @State private var pages = ""
    @State private var coverURL: String?
    @State private var status: ReadingStatus = .wantToRead
    @State private var rating = 0
    @State private var dateFinished = Date.now

    var body: some View {
        NavigationStack {
            Form {
                Section("Find a book") {
                    HStack {
                        TextField("Title or author", text: $query)
                            .submitLabel(.search)
                            .onSubmit(runSearch)
                        if searching { ProgressView() }
                    }
                    ForEach(results) { r in
                        Button { pick(r) } label: {
                            HStack {
                                AsyncImage(url: r.coverURL.flatMap(URL.init)) { img in
                                    img.resizable().scaledToFill()
                                } placeholder: { Color.gray.opacity(0.2) }
                                .frame(width: 36, height: 54)
                                .clipShape(RoundedRectangle(cornerRadius: 4))
                                VStack(alignment: .leading) {
                                    Text(r.title).foregroundStyle(.primary).lineLimit(2)
                                    Text(r.author).font(.caption).foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                }
                Section("Details") {
                    TextField("Title", text: $title)
                    TextField("Author", text: $author)
                    TextField("Pages", text: $pages).keyboardType(.numberPad)
                    Picker("Shelf", selection: $status) {
                        ForEach(ReadingStatus.allCases) { Text($0.rawValue).tag($0) }
                    }
                    if status == .finished {
                        DatePicker("Finished", selection: $dateFinished, displayedComponents: .date)
                        StarRating(rating: $rating)
                    }
                }
            }
            .navigationTitle("Add Book")
            .navigationBarTitleDisplayMode(.inline)
            .onAppear { status = defaultStatus }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save", action: save).disabled(title.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }

    private func runSearch() {
        searching = true
        Task {
            results = await OpenLibrary.search(query)
            searching = false
        }
    }

    private func pick(_ r: BookResult) {
        title = r.title
        author = r.author
        pages = r.pages > 0 ? String(r.pages) : ""
        coverURL = r.coverURL
        results = []
    }

    private func save() {
        let book = Book(title: title, author: author, status: status,
                        coverURL: coverURL, pageCount: Int(pages) ?? 0)
        if status == .finished {
            book.rating = rating
            book.dateFinished = dateFinished
            book.currentPage = book.pageCount
        }
        context.insert(book)
        if coverURL == nil {
            let (t, a) = (title, author)
            Task { @MainActor in
                if let r = await OpenLibrary.lookup(title: t, author: a) {
                    book.coverURL = r.coverURL
                    if book.pageCount == 0 { book.pageCount = r.pages }
                }
            }
        }
        dismiss()
    }
}
