import Foundation
import SwiftData

enum ReadingStatus: String, CaseIterable, Identifiable, Codable {
    case reading = "Reading"
    case wantToRead = "Want to Read"
    case finished = "Finished"
    var id: String { rawValue }
}

@Model
final class Book {
    var title: String
    var author: String
    var statusRaw: String
    var rating: Int
    var notes: String
    var coverURL: String?
    var pageCount: Int
    var currentPage: Int
    var dateAdded: Date
    var dateFinished: Date?

    var status: ReadingStatus {
        get { ReadingStatus(rawValue: statusRaw) ?? .wantToRead }
        set { statusRaw = newValue.rawValue }
    }

    var progress: Double {
        pageCount > 0 ? min(1, Double(currentPage) / Double(pageCount)) : 0
    }

    init(title: String, author: String, status: ReadingStatus = .wantToRead,
         coverURL: String? = nil, pageCount: Int = 0) {
        self.title = title
        self.author = author
        self.statusRaw = status.rawValue
        self.rating = 0
        self.notes = ""
        self.coverURL = coverURL
        self.pageCount = pageCount
        self.currentPage = 0
        self.dateAdded = .now
        self.dateFinished = status == .finished ? .now : nil
    }
}
