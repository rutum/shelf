import SwiftUI
import UniformTypeIdentifiers

struct BookRecord: Codable {
    var title: String
    var author: String
    var status: String
    var rating: Int
    var notes: String
    var coverURL: String?
    var pageCount: Int
    var currentPage: Int
    var dateAdded: Date
    var dateFinished: Date?

    init(_ b: Book) {
        title = b.title; author = b.author; status = b.statusRaw; rating = b.rating
        notes = b.notes; coverURL = b.coverURL; pageCount = b.pageCount
        currentPage = b.currentPage; dateAdded = b.dateAdded; dateFinished = b.dateFinished
    }

    func makeBook() -> Book {
        let book = Book(title: title, author: author,
                        status: ReadingStatus(rawValue: status) ?? .wantToRead,
                        coverURL: coverURL, pageCount: pageCount)
        book.rating = rating
        book.notes = notes
        book.currentPage = currentPage
        book.dateAdded = dateAdded
        book.dateFinished = dateFinished
        return book
    }
}

struct BackupDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.json] }
    var records: [BookRecord]

    init(records: [BookRecord]) { self.records = records }

    init(configuration: ReadConfiguration) throws {
        guard let data = configuration.file.regularFileContents else {
            throw CocoaError(.fileReadCorruptFile)
        }
        records = try Self.decode(data)
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        let enc = JSONEncoder()
        enc.dateEncodingStrategy = .iso8601
        enc.outputFormatting = [.prettyPrinted, .sortedKeys]
        return FileWrapper(regularFileWithContents: try enc.encode(records))
    }

    static func decode(_ data: Data) throws -> [BookRecord] {
        let dec = JSONDecoder()
        dec.dateDecodingStrategy = .iso8601
        return try dec.decode([BookRecord].self, from: data)
    }
}
