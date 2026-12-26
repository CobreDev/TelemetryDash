import Testing
import Foundation
@testable import TelemetryDash

/// Which pictures' tiles can be fetched.
private nonisolated final class Signal: @unchecked Sendable {
    var down: Set<String> = []
}

@MainActor
struct RadarTests {
    private let signal = Signal()
    private let first = RadarFrame(base: "a", time: .now.addingTimeInterval(-600))
    private let second = RadarFrame(base: "b", time: .now)
    private let tiles = [RadarTile(x: 1, y: 1, z: 6), RadarTile(x: 2, y: 1, z: 6)]

    private func picture() -> RadarPicture {
        RadarPicture { [signal] base, _ in
            if signal.down.contains(base) { throw URLError(.notConnectedToInternet) }
        }
    }

    @Test func aPictureWithNoTilesIsNotShownAsClearSkies() async {
        let radar = picture()
        _ = await radar.take(first)
        #expect(radar.waiting && !radar.blank)
        for tile in tiles { radar.record(tile, of: first, arrived: false) }
        #expect(radar.blank)
        radar.record(tiles[0], of: first, arrived: true)
        #expect(!radar.blank && radar.partial)
        let drawn = radar.revision
        await radar.retry()
        #expect(!radar.missing && radar.revision == drawn + 1)
    }

    @Test func aTileLostAfterArrivingIsReportedMissing() async {
        let radar = picture()
        _ = await radar.take(first)
        for tile in tiles { radar.record(tile, of: first, arrived: true) }
        radar.record(tiles[0], of: first, arrived: false)
        #expect(radar.partial)
    }

    @Test func theLastGoodPictureStaysUntilTheNewOneHasLoaded() async {
        let radar = picture()
        _ = await radar.take(first)
        for tile in tiles { radar.record(tile, of: first, arrived: true) }
        signal.down = ["b"]
        #expect(await radar.take(second) == false)
        #expect(radar.frame == first && !radar.missing)
        signal.down = []
        #expect(await radar.take(second))
        #expect(radar.frame == second && !radar.waiting && !radar.missing)
        // A late answer for the old picture changes nothing.
        radar.record(tiles[0], of: first, arrived: false)
        #expect(!radar.missing)
    }
}
