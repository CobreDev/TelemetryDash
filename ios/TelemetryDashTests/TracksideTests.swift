import Testing
import Foundation
@testable import TelemetryDash

private let start = Date(timeIntervalSince1970: 1_800_000_000)

private func look(_ cars: [Look.Car], after: TimeInterval = 0, lap: Int? = nil) -> Look {
    Look(session: "Race", at: start.addingTimeInterval(after), lap: lap, cars: cars)
}

private func car(_ number: String, p: Int, driver: String? = nil, stops: Int? = nil, changes: Int? = nil) -> Look.Car {
    Look.Car(number: number, classId: "GTP", position: p, driver: driver, stops: stops, driverChanges: changes)
}

struct CatchUpTests {
    @Test func aGlanceDoesNotReplaceTheLastLook() {
        var looks = Looks()
        looks.leaving(look([]), at: start)
        looks.returning(at: start.addingTimeInterval(8 * 3600))
        #expect(looks.seen?.at == start)
        looks.leaving(look([], after: 8 * 3600), at: start.addingTimeInterval(8 * 3600 + 10))
        looks.returning(at: start.addingTimeInterval(8 * 3600 + 60))
        #expect(looks.seen?.at == start)
        // That absence is over, so time passing afterwards doesn't turn it into a new comparison.
        looks.returning(at: start.addingTimeInterval(9 * 3600))
        #expect(looks.seen?.at == start)
    }

    // A lock, then minutes of use, then Control Center.
    @Test func comingBackFromControlCenterKeepsTheComparison() {
        var looks = Looks()
        looks.leaving(look([]), at: start)
        looks.returning(at: start.addingTimeInterval(8 * 3600))
        looks.leaving(look([], after: 8 * 3600), at: start.addingTimeInterval(8 * 3600 + 10))
        looks.returning(at: start.addingTimeInterval(8 * 3600 + 20))
        looks.returning(at: start.addingTimeInterval(8 * 3600 + 900))
        #expect(looks.seen?.at == start)
    }

    @Test func startingOverDropsTheEarlierDeparture() {
        var looks = Looks()
        looks.leaving(look([]), at: start)
        looks.startOver(look([], after: 3600))
        looks.returning(at: start.addingTimeInterval(3601))
        #expect(looks.seen?.at == start.addingTimeInterval(3600))
        // An older kept copy still doesn't become the next one to compare with.
        looks.leaving(look([]), at: start.addingTimeInterval(4000))
        #expect(looks.left == nil)
    }

    @Test @MainActor func leavingSavesALookForEverySeriesWithTiming() throws {
        let defaults = try #require(UserDefaults(suiteName: UUID().uuidString))
        let store = RaceStore(defaults: defaults)
        try store.showLive(Data(#"""
        {"now":5000000,"live":{"event":"E","session":"Race","updatedAt":4999000,"flag":"Green",
        "cars":[{"number":"7","classId":"GTP","classPosition":1}]}}
        """#.utf8), at: start)
        store.series = .cup
        store.leftTiming(at: start)
        store.backToTiming(at: start.addingTimeInterval(3600))
        store.series = .imsa
        #expect(store.looks.seen?.cars.map(\.number) == ["7"])
    }

    @Test @MainActor func whatOnlyABackgroundPollReadIsNotTakenAsSeen() throws {
        let defaults = try #require(UserDefaults(suiteName: UUID().uuidString))
        let store = RaceStore(defaults: defaults)
        func poll(_ updated: Int) throws {
            try store.showLive(Data(#"""
            {"now":10000000,"live":{"event":"E","session":"Race","updatedAt":\#(updated),"flag":"Green",
            "cars":[{"number":"7","classId":"GTP","classPosition":1}]}}
            """#.utf8), at: start)
        }
        try poll(4_000_000)
        let seen = store.live?.live?.updated
        store.series = .cup
        store.leftTiming(at: start)
        // The radio polls IMSA while the phone is locked on Cup.
        try poll(9_000_000)
        store.backToTiming(at: start.addingTimeInterval(7200))
        store.leftTiming(at: start.addingTimeInterval(7260))
        store.backToTiming(at: start.addingTimeInterval(8000))
        store.series = .imsa
        #expect(store.looks.seen?.at == seen)
    }

    @Test func nothingOnScreenOrAnOlderKeptCopyLeavesTheLastOne() {
        var looks = Looks()
        looks.leaving(look([], after: 100), at: start)
        looks.leaving(nil, at: start.addingTimeInterval(3600))
        looks.leaving(look([]), at: start.addingTimeInterval(3600))
        #expect(looks.left?.at == start.addingTimeInterval(100))
        #expect(looks.leftAt == start)
    }

    @Test func pinnedCarsSayPositionStopsAndDrivers() {
        let then = look([car("10", p: 5, driver: "A", stops: 3, changes: 1), car("7", p: 1, stops: 4)])
        let now = look([car("10", p: 3, driver: "B", stops: 5, changes: 3), car("7", p: 1, stops: 4)])
        let changes = CatchUp.pinned(then, now, pins: ["10", "7", "99"])
        #expect(changes.map(\.number) == ["7", "10"])
        #expect(changes[0].lines == ["P1, as before", "No pit stop"])
        #expect(changes[1].lines == ["P5 → P3, up 2", "2 pit stops", "Driver: A → B (2 driver changes)"])
    }

    @Test func aStopCountThatFellClaimsNothingAndAMissingCarIsSaid() {
        let then = look([car("10", p: 2, stops: 6), car("7", p: 1)])
        let now = look([car("10", p: 2, stops: 5)])
        let changes = CatchUp.pinned(then, now, pins: ["10", "7"])
        #expect(changes[0].lines == ["No longer in the standings"])
        #expect(changes[1].lines == ["P2, as before"])
    }

    @Test func nascarStopsComeFromLapsSincePit() {
        func row(_ since: Int?) -> Look.Car { Look.Car(number: "5", position: 1, lapsSincePit: since) }
        func lines(_ since: Int?) -> [String] {
            CatchUp.pinned(look([row(20)], lap: 100), look([row(since)], lap: 130), pins: ["5"])[0].lines
        }
        #expect(lines(4) == ["P1, as before", "Pitted, last 4 laps ago"])
        #expect(lines(50) == ["P1, as before", "No pit stop"])
    }

    @Test func leadersAreComparedByClass() {
        let changes = CatchUp.leaders(look([car("10", p: 1)]), look([car("31", p: 1, driver: "C")]))
        #expect(changes == [LeaderChange(classId: "GTP", text: "#10 → #31 C", changed: true)])
    }

    @Test func flagsSinceTheLookUseThePhonesClock() {
        let history = FlagHistory(live: .init(event: "E", session: "Race", periods: [
            .init(flag: "green", from: 0, to: 1_000_000, gapBefore: false),
            .init(flag: "yellow", from: 1_000_000, to: 1_600_000, gapBefore: false),
            .init(flag: "green", from: 1_600_000, to: nil, gapBefore: true)
        ]), now: 2_000_000)
        // The server's clock reads 2000 s as the phone reads `start`; the look was 800 s before.
        let found = history.lines(since: start.addingTimeInterval(-800), received: start)
        #expect(found.lines.map(\.title) == ["Caution", "Green flag"])
        #expect(found.lines[0].detail.contains("10 min"))
        #expect(found.lines[1].detail.hasSuffix("may have begun earlier"))
        #expect(found.recordedFrom == nil)
        #expect(history.lines(since: start.addingTimeInterval(-3000), received: start).recordedFrom != nil)
    }

    @Test func nascarFlagChangesAfterTheLook() {
        func entry(_ lap: Int, _ kind: String, _ flag: String) -> NascarFlagHistory.Entry {
            .init(id: "\(kind)\(lap)", lap: lap, lapLabel: "Lap \(lap)", kind: kind, flag: flag, text: flag)
        }
        let history = NascarFlagHistory(entries: [entry(130, "flag", "green"), entry(120, "flag", "yellow"),
                                                  entry(110, "note", "yellow"), entry(100, "flag", "green")])
        #expect(history.lines(since: 100, flag: "green").map(\.detail) == ["Lap 120", "Lap 130"])
    }
}

@MainActor
struct TracksideTests {
    private let folder = URL.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
    private var daytona: RaceWeekend {
        RaceWeekend(id: "daytona-2027", name: "Rolex 24", track: "Daytona International Speedway", dates: "",
                    timeZone: .current, source: URL(string: "https://example.com")!, sourceTitle: "", sessions: [],
                    entries: ["4", "04", "40"].map {
                        CarEntry(number: $0, classId: .gtp, team: "T", vehicle: "V", drivers: [])
                    }, guide: nil)
    }

    @Test func saveTakesTheNewestMapOfTheTrack() async throws {
        let listing = #"""
        [{"id":"daytona-2026","track":"daytona","year":2026,"files":["facility"]},
         {"id":"daytona-2025","track":"daytona","year":2025,"files":["facility"]},
         {"id":"sebring-2027","track":"sebring","year":2027,"files":["facility"]}]
        """#
        var asked: [String] = []
        try await VenueMap.save(for: daytona, into: folder, get: { _ in (Data(listing.utf8), 200) },
                                download: { path, destination, _, _ in
                                    asked.append(path)
                                    try Data("%PDF-1 %%EOF".utf8).write(to: destination)
                                    return "\"v1\""
                                })
        #expect(asked == ["series/weathertech/maps/daytona-2026/facility.pdf"])
        #expect(VenueMap.saved(in: folder).map(\.year) == [2026])

        // A dropped download leaves the earlier copy whole.
        await #expect(throws: URLError.self) {
            try await VenueMap.save(for: daytona, into: folder, get: { _ in (Data(listing.utf8), 200) },
                                    download: { _, _, _, _ in throw URLError(.networkConnectionLost) })
        }
        let map = try #require(VenueMap.saved(in: folder).first)
        #expect(try String(contentsOf: map.file("facility", in: folder), encoding: .utf8) == "%PDF-1 %%EOF")
    }

    @Test func aNameThatLeavesTheFolderIsRefused() {
        #expect(!VenueMap(id: "daytona-2026", track: "daytona", year: 2026, files: ["../x"]).isSafe)
    }
}
