import Foundation

struct BookResult: Identifiable, Hashable {
    let id = UUID()
    let title: String
    let author: String
    let coverURL: String?
    let pages: Int
}

enum OpenLibrary {
    private struct Response: Decodable { let docs: [Doc] }
    private struct Doc: Decodable {
        let title: String?
        let author_name: [String]?
        let cover_i: Int?
        let number_of_pages_median: Int?
    }

    static func search(_ query: String) async -> [BookResult] {
        guard !query.trimmingCharacters(in: .whitespaces).isEmpty,
              var comps = URLComponents(string: "https://openlibrary.org/search.json") else { return [] }
        comps.queryItems = [
            .init(name: "q", value: query),
            .init(name: "limit", value: "15"),
            .init(name: "fields", value: "title,author_name,cover_i,number_of_pages_median"),
        ]
        guard let url = comps.url,
              let (data, _) = try? await URLSession.shared.data(from: url),
              let res = try? JSONDecoder().decode(Response.self, from: data) else { return [] }
        return res.docs.compactMap { d in
            guard let title = d.title else { return nil }
            return BookResult(
                title: title,
                author: d.author_name?.first ?? "Unknown",
                coverURL: d.cover_i.map { "https://covers.openlibrary.org/b/id/\($0)-M.jpg" },
                pages: d.number_of_pages_median ?? 0)
        }
    }

    /// Finds the best cover and page count for a title/author. Returns nil if none found.
    static func lookup(title: String, author: String) async -> BookResult? {
        let results = await search("\(title) \(author)")
        return results.first { $0.coverURL != nil }
    }
}
