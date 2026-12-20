import SwiftUI
import SwiftData
import CloudKit

struct FamilyView: View {
    @Query private var books: [Book]
    @AppStorage("familyName") private var name = ""
    @AppStorage("familySharingOn") private var sharingOn = false
    @State private var members: [FamilyMember] = []
    @State private var loading = false
    @State private var inviting = false
    @State private var message: String?

    var body: some View {
        NavigationStack {
            List {
                Section {
                    TextField("Your name (shown to family)", text: $name)
                    Button("Invite Family...", systemImage: "person.badge.plus") { invite() }
                        .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                } header: {
                    Text("Share my list")
                } footer: {
                    Text("Family you invite can see your book titles, shelves, ratings and reading progress. Your notes stay private. Manage or stop sharing from the invite screen.")
                }

                Section("Family reading lists") {
                    if members.isEmpty {
                        Text(loading ? "Loading..." : "No one has shared a list with you yet.")
                            .foregroundStyle(.secondary)
                    }
                    ForEach(members) { m in
                        NavigationLink(m.name) { MemberView(member: m) }
                    }
                }
            }
            .navigationTitle("Family")
            .refreshable { await load() }
            .task { await load() }
            .onReceive(NotificationCenter.default.publisher(for: .familyChanged)) { _ in
                Task { await load() }
            }
            .sheet(isPresented: $inviting) {
                CloudSharingView(name: name.trimmingCharacters(in: .whitespaces))
                    .ignoresSafeArea()
            }
            .alert(message ?? "", isPresented: Binding(
                get: { message != nil }, set: { if !$0 { message = nil } })) {
                Button("OK", role: .cancel) {}
            }
        }
    }

    private func invite() {
        Task {
            guard await FamilyStore.accountAvailable() else {
                message = "Sign in to iCloud in the iPhone Settings app to share your list."
                return
            }
            do {
                try await FamilyStore.publish(books: books, name: name.trimmingCharacters(in: .whitespaces))
                sharingOn = true
                inviting = true
            } catch {
                message = "Could not start sharing: \(error.localizedDescription)"
            }
        }
    }

    private func load() async {
        guard await FamilyStore.accountAvailable() else { return }
        loading = true
        defer { loading = false }
        do { members = try await FamilyStore.loadFamily() }
        catch { message = "Could not load family lists: \(error.localizedDescription)" }
    }
}

struct MemberView: View {
    let member: FamilyMember

    var body: some View {
        List {
            ForEach(ReadingStatus.allCases) { status in
                let items = member.books.filter { $0.status == status }
                if !items.isEmpty {
                    Section("\(status.rawValue) (\(items.count))") {
                        ForEach(items) { row($0) }
                    }
                }
            }
            if member.books.isEmpty {
                Text("No books shared yet.").foregroundStyle(.secondary)
            }
        }
        .navigationTitle(member.name)
    }

    private func row(_ b: SharedBookItem) -> some View {
        HStack(spacing: 12) {
            AsyncImage(url: b.coverURL.flatMap(URL.init)) { img in
                img.resizable().scaledToFill()
            } placeholder: { Color.indigo.opacity(0.2) }
            .frame(width: 40, height: 60)
            .clipShape(RoundedRectangle(cornerRadius: 4))
            VStack(alignment: .leading, spacing: 2) {
                Text(b.title).font(.subheadline.bold()).lineLimit(2)
                Text(b.author).font(.caption).foregroundStyle(.secondary)
                if b.status == .reading, b.pageCount > 0 {
                    ProgressView(value: Double(b.currentPage), total: Double(b.pageCount)).tint(.indigo)
                }
                if b.status == .finished, b.rating > 0 {
                    Text(String(repeating: "★", count: b.rating)).font(.caption).foregroundStyle(.yellow)
                }
            }
        }
    }
}

/// Apple's standard invite screen (Messages, Mail, AirDrop, link).
struct CloudSharingView: UIViewControllerRepresentable {
    let name: String

    func makeCoordinator() -> Coordinator { Coordinator(name: name) }

    func makeUIViewController(context: Context) -> UICloudSharingController {
        let name = self.name
        let controller = UICloudSharingController { _, completion in
            Task {
                do {
                    let share = try await FamilyStore.makeShare(name: name)
                    completion(share, FamilyStore.container, nil)
                } catch {
                    completion(nil, FamilyStore.container, error)
                }
            }
        }
        controller.availablePermissions = [.allowPrivate, .allowReadOnly]
        controller.delegate = context.coordinator
        return controller
    }

    func updateUIViewController(_ vc: UICloudSharingController, context: Context) {}

    final class Coordinator: NSObject, UICloudSharingControllerDelegate {
        let name: String
        init(name: String) { self.name = name }
        func itemTitle(for csc: UICloudSharingController) -> String? { "\(name)'s reading list" }
        func cloudSharingController(_ csc: UICloudSharingController, failedToSaveShareWithError error: Error) {}
    }
}
