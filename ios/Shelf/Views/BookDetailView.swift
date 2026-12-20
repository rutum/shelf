import SwiftUI
import SwiftData

struct BookDetailView: View {
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    @Bindable var book: Book
    @State private var finding = false

    var body: some View {
        Form {
            Section {
                HStack(alignment: .top, spacing: 16) {
                    CoverView(book: book).frame(width: 110)
                    VStack(alignment: .leading, spacing: 6) {
                        Text(book.title).font(.title3.bold())
                        Text(book.author).foregroundStyle(.secondary)
                        if book.pageCount > 0 {
                            Text("\(book.pageCount) pages").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            }
            if book.coverURL == nil {
                Section {
                    Button(finding ? "Searching..." : "Find Cover") {
                        finding = true
                        Task {
                            if let r = await OpenLibrary.lookup(title: book.title, author: book.author) {
                                book.coverURL = r.coverURL
                                if book.pageCount == 0 { book.pageCount = r.pages }
                            }
                            finding = false
                        }
                    }
                    .disabled(finding)
                }
            }
            Section("Shelf") {
                Picker("Status", selection: Binding(
                    get: { book.status },
                    set: { setStatus($0) })) {
                    ForEach(ReadingStatus.allCases) { Text($0.rawValue).tag($0) }
                }
                if book.status == .finished {
                    DatePicker("Finished", selection: Binding(
                        get: { book.dateFinished ?? .now },
                        set: { book.dateFinished = $0 }), displayedComponents: .date)
                }
            }
            if book.status == .reading, book.pageCount > 0 {
                Section("Progress") {
                    Stepper("Page \(book.currentPage) of \(book.pageCount)",
                            value: $book.currentPage, in: 0...book.pageCount, step: 10)
                    ProgressView(value: book.progress).tint(.indigo)
                }
            }
            if book.status == .finished {
                Section("Rating") { StarRating(rating: $book.rating) }
            }
            Section("Notes") {
                TextEditor(text: $book.notes).frame(minHeight: 120)
            }
            Section {
                Button("Delete Book", role: .destructive) {
                    context.delete(book)
                    dismiss()
                }
            }
        }
        .navigationTitle("Book")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func setStatus(_ s: ReadingStatus) {
        book.status = s
        if s == .finished {
            book.dateFinished = .now
            if book.pageCount > 0 { book.currentPage = book.pageCount }
        } else {
            book.dateFinished = nil
        }
    }
}
