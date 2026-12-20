import Foundation
import CloudKit
import CryptoKit

struct SharedBookItem: Identifiable {
    let id: String
    let title: String
    let author: String
    let status: ReadingStatus
    let rating: Int
    let pageCount: Int
    let currentPage: Int
    let coverURL: String?
}

struct FamilyMember: Identifiable {
    let id: String
    let name: String
    let books: [SharedBookItem]
}

/// Shares a read-only copy of the user's shelves (never notes) through a CloudKit share.
/// The owner's data lives in their private iCloud; family members see it through the share.
enum FamilyStore {
    static let containerID = "iCloud.com.rmulkar.shelf"
    private static let zoneID = CKRecordZone.ID(zoneName: "Family")
    private static let rootID = CKRecord.ID(recordName: "root", zoneID: zoneID)

    static var container: CKContainer { CKContainer(identifier: containerID) }

    static func accountAvailable() async -> Bool {
        (try? await container.accountStatus()) == .available
    }

    // MARK: Owner side

    static func ensureRoot(name: String) async throws -> CKRecord {
        let db = container.privateCloudDatabase
        _ = try await db.modifyRecordZones(saving: [CKRecordZone(zoneID: zoneID)], deleting: [])
        do {
            let root = try await db.record(for: rootID)
            if root["ownerName"] as? String != name {
                root["ownerName"] = name
                return try await db.save(root)
            }
            return root
        } catch let e as CKError where e.code == .unknownItem {
            let root = CKRecord(recordType: "Shelf", recordID: rootID)
            root["ownerName"] = name
            return try await db.save(root)
        }
    }

    static func publish(books: [Book], name: String) async throws {
        let db = container.privateCloudDatabase
        let root = try await ensureRoot(name: name)
        let rootRef = CKRecord.Reference(recordID: root.recordID, action: .none)

        let records: [CKRecord] = books.map { b in
            let r = CKRecord(recordType: "SharedBook", recordID: CKRecord.ID(recordName: key(b), zoneID: zoneID))
            r.parent = rootRef
            r["title"] = b.title
            r["author"] = b.author
            r["status"] = b.statusRaw
            r["rating"] = b.rating
            r["pageCount"] = b.pageCount
            r["currentPage"] = b.currentPage
            r["coverURL"] = b.coverURL
            return r
        }
        let keep = Set(records.map(\.recordID))
        let existing = try await allRecords(in: db).filter { $0.recordType == "SharedBook" }
        let stale = existing.map(\.recordID).filter { !keep.contains($0) }

        for chunk in stride(from: 0, to: max(records.count, 1), by: 300) {
            let slice = Array(records[chunk..<min(chunk + 300, records.count)])
            _ = try await db.modifyRecords(saving: slice, deleting: [], savePolicy: .allKeys)
        }
        if !stale.isEmpty {
            _ = try await db.modifyRecords(saving: [], deleting: stale)
        }
    }

    static func makeShare(name: String) async throws -> CKShare {
        let db = container.privateCloudDatabase
        let root = try await ensureRoot(name: name)
        if let ref = root.share, let existing = try await db.record(for: ref.recordID) as? CKShare {
            return existing
        }
        let share = CKShare(rootRecord: root)
        share[CKShare.SystemFieldKey.title] = "\(name)'s reading list"
        share.publicPermission = .none
        _ = try await db.modifyRecords(saving: [root, share], deleting: [])
        return share
    }

    // MARK: Viewer side

    static func accept(_ metadata: CKShare.Metadata) async {
        _ = try? await container.accept(metadata)
        await MainActor.run { NotificationCenter.default.post(name: .familyChanged, object: nil) }
    }

    static func loadFamily() async throws -> [FamilyMember] {
        let db = container.sharedCloudDatabase
        let zones = try await db.allRecordZones()
        var members: [FamilyMember] = []
        for zone in zones {
            let recs = try await allRecords(in: db, zone: zone.zoneID)
            let name = recs.first { $0.recordType == "Shelf" }?["ownerName"] as? String ?? "Family member"
            let books = recs.filter { $0.recordType == "SharedBook" }.map { r in
                SharedBookItem(
                    id: r.recordID.recordName,
                    title: r["title"] as? String ?? "",
                    author: r["author"] as? String ?? "",
                    status: ReadingStatus(rawValue: r["status"] as? String ?? "") ?? .wantToRead,
                    rating: r["rating"] as? Int ?? 0,
                    pageCount: r["pageCount"] as? Int ?? 0,
                    currentPage: r["currentPage"] as? Int ?? 0,
                    coverURL: r["coverURL"] as? String)
            }
            members.append(FamilyMember(id: "\(zone.zoneID.ownerName)/\(zone.zoneID.zoneName)",
                                        name: name, books: books))
        }
        return members.sorted { $0.name < $1.name }
    }

    // MARK: Helpers

    private static func allRecords(in db: CKDatabase, zone: CKRecordZone.ID? = nil) async throws -> [CKRecord] {
        let zone = zone ?? zoneID
        var token: CKServerChangeToken?
        var out: [CKRecord] = []
        while true {
            let page: (modificationResultsByID: [CKRecord.ID: Result<CKDatabase.RecordZoneChange.Modification, Error>],
                       deletions: [CKDatabase.RecordZoneChange.Deletion],
                       changeToken: CKServerChangeToken, moreComing: Bool)
            do {
                page = try await db.recordZoneChanges(inZoneWith: zone, since: token)
            } catch let e as CKError where e.code == .zoneNotFound {
                return []
            }
            for (_, result) in page.modificationResultsByID {
                if case .success(let m) = result { out.append(m.record) }
            }
            token = page.changeToken
            if !page.moreComing { return out }
        }
    }

    private static func key(_ b: Book) -> String {
        let digest = SHA256.hash(data: Data("\(b.title.lowercased())|\(b.author.lowercased())".utf8))
        return digest.map { String(format: "%02x", $0) }.joined()
    }
}

extension Notification.Name {
    static let familyChanged = Notification.Name("familyChanged")
}
