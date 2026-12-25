import Testing
import Foundation
import UIKit
import SwiftUI
@testable import TelemetryDash

private nonisolated final class Fetches: @unchecked Sendable {
    private let lock = NSLock()
    private var urls: [URL] = []
    var failing = false
    var count: Int { lock.withLock { urls.count } }
    func note(_ url: URL) { lock.withLock { urls.append(url) } }
}

@MainActor
struct SmoothnessTests {
    private let root = URL.temporaryDirectory.appending(path: UUID().uuidString)

    private func modified(_ file: URL) throws -> Date {
        try #require(FileManager.default.attributesOfItem(atPath: file.path)[.modificationDate] as? Date)
    }

    @Test func savedCopiesLandInOrderAndKeepWhenTheyArrived() throws {
        let file = root.appending(path: "a/live.json")
        for n in 0..<200 { SavedCopies.write(Data("\(n)".utf8), to: file) }
        #expect(SavedCopies.read(file) == Data("199".utf8))

        let first = Date.now.addingTimeInterval(-500), second = Date.now.addingTimeInterval(-100)
        SavedCopies.write(Data("same".utf8), to: file, received: first)
        SavedCopies.flush()
        #expect(abs(try modified(file).timeIntervalSince(first)) < 1)
        let written = try #require(FileManager.default.attributesOfItem(atPath: file.path)[.systemFileNumber] as? Int)
        // The same bytes again: the date moves, and the file isn't replaced.
        SavedCopies.write(Data("same".utf8), to: file, received: second)
        SavedCopies.flush()
        #expect(abs(try modified(file).timeIntervalSince(second)) < 1)
        let after = try FileManager.default.attributesOfItem(atPath: file.path)[.systemFileNumber] as? Int
        #expect(after == written)
    }

    @Test func theMomentDataTurnsOldIsTheOneTheRulesUse() {
        let timing = NascarTiming(feedAge: 30, checked: .now)
        #expect(!timing.isStale(at: timing.staleFrom.addingTimeInterval(-0.1)))
        #expect(timing.isStale(at: timing.staleFrom.addingTimeInterval(0.05)))

        let card = RaceCard<Int>(value: 1, checked: .now,
                                 session: CardSession(race: "R", run: nil, state: "live", age: 40))
        let turns = card.checked!.addingTimeInterval(50)
        #expect(card.staleMoments(nil).contains(turns))
        #expect(!card.isStale(at: turns.addingTimeInterval(-0.1), timing: nil))
        #expect(card.isStale(at: turns.addingTimeInterval(0.05), timing: nil))
    }

    @Test func aListIsDrawnAgainAsItTurnsOldAndNotEverySecond() async throws {
        final class Draws { var at: [Date] = [] }
        let draws = Draws()
        let turns = Date.now.addingTimeInterval(2.5)
        let list = RedrawnAt(moments: [turns, nil]) {
            let _ = draws.at.append(.now)
            Color.clear
        }
        let scene = try #require(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: list)
        window.isHidden = false
        defer { window.isHidden = true }
        try await Task.sleep(for: .seconds(2))
        #expect(!draws.at.isEmpty && draws.at.count <= 2)
        try await Task.sleep(for: .seconds(1.5))
        #expect(draws.at.contains { $0 > turns } && draws.at.count <= 3)
    }

    @Test func tilesCutFromOnePictureDownloadItOnce() async throws {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let png = UIGraphicsImageRenderer(size: CGSize(width: 512, height: 512), format: format).pngData {
            $0.fill(CGRect(x: 0, y: 0, width: 512, height: 512))
        }
        let fetches = Fetches()
        let downloads = RadarDownloads { url in
            fetches.note(url)
            try await Task.sleep(for: .milliseconds(100))
            if fetches.failing { throw URLError(.notConnectedToInternet) }
            return png
        }
        let base = "https://radar.invalid/\(UUID().uuidString)"
        // Four tiles at zoom 8 share one zoom 7 parent.
        let tiles = [(20, 40), (21, 40), (20, 41), (21, 41)].map { RadarTile(x: $0.0, y: $0.1, z: 8) }
        fetches.failing = true
        await #expect(throws: URLError.self) { try await RadarTiles.data(base: base, tile: tiles[0], downloads: downloads) }
        fetches.failing = false
        try await withThrowingTaskGroup(of: Data.self) { group in
            for tile in tiles {
                group.addTask { try await RadarTiles.data(base: base, tile: tile, downloads: downloads) }
            }
            for try await data in group { #expect(!data.isEmpty) }
        }
        #expect(fetches.count == 2)
    }

    @Test func numberArtIsReadOnceAndMissingArtIsNotAskedForAgain() async {
        let memory = NumberArtMemory()
        let png = UIGraphicsImageRenderer(size: CGSize(width: 4, height: 4)).pngData { _ in }
        var asked = 0, shown = 0
        func load(_ name: String, _ answer: (Data, Int)?) async {
            await memory.load(root.appending(path: name)) {
                asked += 1
                guard let answer else { throw URLError(.notConnectedToInternet) }
                return answer
            } show: { _ in shown += 1 }
        }
        await load("5.png", nil)
        await load("5.png", (png, 200))
        await load("5.png", nil)
        #expect(asked == 2 && shown == 2)
        #expect(SavedCopies.read(root.appending(path: "5.png")) == png)

        await load("6.png", (Data(), 404))
        await load("6.png", (png, 200))
        #expect(asked == 3)
        memory.forget()
        await load("6.png", (png, 200))
        #expect(asked == 4)
    }
}
