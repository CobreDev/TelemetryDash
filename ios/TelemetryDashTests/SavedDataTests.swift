import Testing
import Foundation
import UIKit
@testable import TelemetryDash

/// Stage 4: what is already on the phone.
@MainActor
struct SavedDataTests {
    private func folder() throws -> URL {
        let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: folder.appending(path: "guides/x-2027/cars"),
                                                withIntermediateDirectories: true)
        return folder
    }

    private let car = CarEntry(number: "7", classId: .gtp, team: "T", vehicle: "V", drivers: [])
    private var weekend: RaceWeekend {
        RaceWeekend(id: "x-2027", name: "X", track: "T", dates: "", timeZone: .gmt,
                    source: URL(string: "https://example.com")!, sourceTitle: "", sessions: [], entries: [], guide: nil)
    }

    @Test func anOlderCopyNeverSuppliesAPictureTheNewerOneDropped() throws {
        let folder = try folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let saved = folder.appending(path: "saved"), art = folder.appending(path: "art")
        func write(_ root: URL, at time: TimeInterval, picture: Bool) throws {
            let guide = root.appending(path: "guides/x-2027")
            try FileManager.default.createDirectory(at: guide.appending(path: "cars"),
                                                    withIntermediateDirectories: true)
            let info = SavedGuide(label: "X", savedAt: Date(timeIntervalSince1970: time),
                                  pictures: 1, hasPDF: false, bytes: 1)
            try JSONEncoder().encode(info).write(to: guide.appending(path: "info.json"))
            guard picture else { return }
            try UIGraphicsImageRenderer(size: CGSize(width: 2, height: 2)).jpegData(withCompressionQuality: 1) { _ in }
                .write(to: guide.appending(path: "cars/7.jpg"))
        }
        let before = (GuideAssets.savedFolder, GuideAssets.artFolder)
        defer {
            (GuideAssets.savedFolder, GuideAssets.artFolder) = before
            GuideAssets.clearCache()
        }
        (GuideAssets.savedFolder, GuideAssets.artFolder) = (saved, art)
        try write(saved, at: 1, picture: true)
        try write(art, at: 2, picture: false)
        GuideAssets.clearCache()
        #expect(GuideAssets.image(for: car, weekend: weekend, archive: nil) == nil)
    }

    @Test func aCarPictureAndTheEntryListAreReadOnce() throws {
        let folder = try folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let guide = folder.appending(path: "guides/x-2027")
        func write(_ side: CGFloat, page: Int) throws {
            try UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).jpegData(withCompressionQuality: 1) { _ in }
                .write(to: guide.appending(path: "cars/7.jpg"))
            try Data("%PDF-".utf8).write(to: guide.appending(path: "guide.pdf"))
            var entry = car
            entry = CarEntry(number: entry.number, classId: entry.classId, team: entry.team, vehicle: entry.vehicle,
                             drivers: [], guidePage: page)
            try JSONEncoder().encode([entry]).write(to: guide.appending(path: "entries.json"))
        }
        let before = GuideAssets.savedFolder
        defer {
            GuideAssets.savedFolder = before
            GuideAssets.clearCache()
        }
        GuideAssets.savedFolder = folder
        GuideAssets.clearCache()
        func width() -> CGFloat? {
            GuideAssets.image(for: car, weekend: weekend, archive: nil).map { $0.image.size.width * $0.image.scale }
        }
        func page() -> Int? { GuideAssets.pdf(for: car, weekend: weekend, archive: nil)?.page }

        try write(2, page: 3)
        let first = width()
        #expect(page() == 3)
        try write(4, page: 9)
        #expect(width() == first && page() == 3)
        // A save or a removal clears it.
        GuideAssets.clearCache()
        #expect(width() != first && page() == 9)
    }

    @Test func aFinishedVenueMapFileIsOnlyCheckedNotFetchedAgain() async throws {
        let folder = try folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let daytona = RaceWeekend(id: "daytona-2027", name: "R", track: "Daytona International Speedway", dates: "",
                                  timeZone: .gmt, source: URL(string: "https://example.com")!, sourceTitle: "",
                                  sessions: [], entries: [], guide: nil)
        let listing = #"[{"id":"daytona-2026","track":"daytona","year":2026,"files":["facility","team-maps"]}]"#
        var fetched: [String] = []
        var down = "team-maps.pdf"
        func save() async throws {
            try await VenueMap.save(for: daytona, into: folder, get: { _ in (Data(listing.utf8), 200) },
                                    download: { _, destination, held, _ in
                                        let name = destination.lastPathComponent
                                        if name == down { throw URLError(.networkConnectionLost) }
                                        // Named back with its tag, the server answers that it's unchanged.
                                        if held?.file == destination { return held?.tag }
                                        fetched.append(name)
                                        try Data("%PDF-%%EOF".utf8).write(to: destination)
                                        return "\"v1\""
                                    })
        }
        await #expect(throws: URLError.self) { try await save() }
        fetched = []
        down = ""
        try await save()
        #expect(fetched == ["team-maps.pdf"])
        #expect(VenueMap.saved(in: folder).map(\.files) == [["facility", "team-maps"]])
    }

    @Test func aStagedMapFileIsCheckedAgainBeforeItIsInstalled() async throws {
        let folder = try folder()
        defer { try? FileManager.default.removeItem(at: folder) }
        let daytona = RaceWeekend(id: "daytona-2027", name: "R", track: "Daytona International Speedway", dates: "",
                                  timeZone: .gmt, source: URL(string: "https://example.com")!, sourceTitle: "",
                                  sessions: [], entries: [], guide: nil)
        let listing = #"[{"id":"daytona-2026","track":"daytona","year":2026,"files":["facility","team-maps"]}]"#
        var edition = "v1"
        var down = "team-maps.pdf"
        func save() async throws {
            try await VenueMap.save(for: daytona, into: folder, get: { _ in (Data(listing.utf8), 200) },
                                    download: { _, destination, held, _ in
                                        if destination.lastPathComponent == down { throw URLError(.networkConnectionLost) }
                                        let tag = "\"\(edition)\""
                                        // As the server does: unchanged keeps the copy already held.
                                        if let held, held.tag == tag {
                                            if held.file != destination {
                                                try? FileManager.default.removeItem(at: destination)
                                                try FileManager.default.copyItem(at: held.file, to: destination)
                                            }
                                        } else {
                                            try Data("%PDF-\(edition)%%EOF".utf8).write(to: destination)
                                        }
                                        return tag
                                    })
        }
        await #expect(throws: URLError.self) { try await save() }
        // Replaced on the server under the same id before the retry.
        edition = "v2"
        down = ""
        try await save()
        let map = try #require(VenueMap.saved(in: folder).first)
        for name in map.files {
            #expect(try String(contentsOf: map.file(name, in: folder), encoding: .utf8) == "%PDF-v2%%EOF")
        }
    }

    @Test func savedResultsAreMarkedOnTheWidgets() throws {
        let address = "http://\(UUID().uuidString.lowercased()).local"
        let server = try #require(RaceServer(address))
        let results = try JSONDecoder().decode(NascarResults.self, from: Data(#"""
        {"raceName":"Finale","venue":"V","date":"Nov 8","summary":"","rows":[]}
        """#.utf8))
        server.keep(NascarTiming(results: results), .cup, "timing.json")
        SavedCopies.flush()
        defer { try? FileManager.default.removeItem(at: server.folder()) }
        let defaults = try #require(UserDefaults(suiteName: UUID().uuidString))
        defaults.set(address, forKey: "serverAddress")
        defaults.set("cup", forKey: "series")
        let snapshot = try #require(RaceSnapshot(RaceStore(defaults: defaults)))
        #expect(snapshot.stale)
    }
}
