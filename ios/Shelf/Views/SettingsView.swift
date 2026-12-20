import SwiftUI
import SwiftData

struct SettingsView: View {
    @Environment(\.modelContext) private var context
    @Query private var books: [Book]
    @State private var exporting = false
    @State private var importing = false
    @State private var message: String?

    private var filename: String {
        "Shelf-Backup-" + Date.now.formatted(.iso8601.year().month().day())
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Button("Back Up Library...", systemImage: "square.and.arrow.up") { exporting = true }
                    Button("Restore from Backup...", systemImage: "square.and.arrow.down") { importing = true }
                } header: {
                    Text("Backup")
                } footer: {
                    Text("Your \(books.count) books are stored only on this iPhone. A backup creates a file you save wherever you choose: iCloud Drive, Google Drive, Dropbox, or this iPhone. Shelf never uploads anything on its own. Restoring skips books already in your library.")
                }
            }
            .navigationTitle("Settings")
            .fileExporter(isPresented: $exporting,
                          document: BackupDocument(records: books.map(BookRecord.init)),
                          contentType: .json, defaultFilename: filename) { result in
                switch result {
                case .success: message = "Backup saved."
                case .failure(let e): message = "Backup failed: \(e.localizedDescription)"
                }
            }
            .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { result in
                restore(result)
            }
            .alert(message ?? "", isPresented: Binding(
                get: { message != nil }, set: { if !$0 { message = nil } })) {
                Button("OK", role: .cancel) {}
            }
        }
    }

    private func restore(_ result: Result<URL, Error>) {
        do {
            let url = try result.get()
            guard url.startAccessingSecurityScopedResource() else {
                message = "Could not open that file."
                return
            }
            defer { url.stopAccessingSecurityScopedResource() }
            let records = try BackupDocument.decode(try Data(contentsOf: url))
            let existing = Set(books.map { "\($0.title.lowercased())|\($0.author.lowercased())" })
            var added = 0
            for r in records where !existing.contains("\(r.title.lowercased())|\(r.author.lowercased())") {
                context.insert(r.makeBook())
                added += 1
            }
            message = "Restored \(added) book\(added == 1 ? "" : "s")."
        } catch {
            message = "Restore failed: \(error.localizedDescription)"
        }
    }
}
