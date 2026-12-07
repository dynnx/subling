import Foundation

/// One sync: read → merge → write (docs/SYNC.md). Shared by the app and its tests.
enum SyncEngine {
    struct Result: Sendable {
        var doc: SyncDocument
        var gistId: String
        var pulled: Int
        var pushed: Int
        var wrote: Bool
    }

    static func run(local: SyncDocument, gistId knownId: String?, client: GistClient, now: Int64 = SyncMerge.now()) async throws -> Result {
        var id = knownId
        var remote: SyncDocument?
        if let gid = id {
            do { remote = try await client.read(gistId: gid) } catch GistClient.GistError.notFound { id = nil }
        }
        if id == nil, let found = try await client.findGist() {
            id = found
            remote = try await client.read(gistId: found)
        }
        if let r = remote, r.sourceVersion > SyncDocument.version {
            throw GistClient.GistError.newerFormat(r.sourceVersion)
        }
        var merged = SyncMerge.merge(local: local, remote: remote ?? SyncDocument(), now: now)
        let pulled = SyncMerge.changedWords(from: local, to: merged)
        let pushed = SyncMerge.changedWords(from: remote ?? SyncDocument(), to: merged)
        var wrote = false
        if let gid = id {
            if remote == nil || !merged.sameContent(as: remote!) {
                merged.updated = now
                try await client.update(gistId: gid, merged)
                wrote = true
            }
        } else {
            merged.updated = now
            id = try await client.create(merged)
            wrote = true
        }
        return Result(doc: merged, gistId: id!, pulled: pulled, pushed: pushed, wrote: wrote)
    }
}
