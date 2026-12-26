import Testing
import Foundation
import UIKit
@testable import TelemetryDash

struct NascarTests {
    @Test func scheduleGivesEverySessionItsOwnReminder() throws {
        let json = #"""
        {"title":"Next race","raceName":"Daytona 500","venue":"Daytona","tv":{"name":"FOX"},"radio":null,
        "sessions":[{"name":"Duel","kind":"race","day":"Thu","time":"7:00 PM ET","startsAt":1000,"done":false,"cancelled":false},
        {"name":"Renamed Duel","kind":"race","day":"Thu","time":"12:00 AM ET","startsAt":2000,"done":false,"cancelled":false}]}
        """#
        let schedule = try JSONDecoder().decode(NascarSchedule.self, from: Data(json.utf8))
        #expect(schedule.reminders(for: .cup).map(\.id)
                == ["nascar:cup:race/1", "nascar:cup:race/2"])
        #expect(schedule.sessions.map(\.hasTime) == [true, false])
        #expect(schedule.sessions[1].date == Date(timeIntervalSince1970: 2))
    }

    @Test @MainActor func nascarShowsTheSeriesTheServerPicks() throws {
        let defaults = try #require(UserDefaults(suiteName: UUID().uuidString))
        let store = RaceStore(defaults: defaults)
        store.showHome("craftsman")
        #expect(store.series == .imsa)
        store.sport = .nascar
        #expect(store.series == .cup)
        store.showHome("craftsman")
        store.sport = .imsa
        store.sport = .nascar
        #expect(store.series == .truck)
    }

    @Test @MainActor func aSeriesPickedInTheMenuStaysUntilChanged() throws {
        let defaults = try #require(UserDefaults(suiteName: UUID().uuidString))
        let store = RaceStore(defaults: defaults)
        store.chooseNascar(.truck)
        store.showHome("cup")
        #expect(store.series == .truck)
        store.sport = .imsa
        store.sport = .nascar
        #expect(store.series == .truck && RaceStore(defaults: defaults).nascarChoice == .truck)
        store.chooseNascar(nil)
        store.showHome("cup")
        #expect(store.series == .cup)
    }

    @Test @MainActor func alertChoicesCarryPinsForEverySeries() throws {
        let defaults = try #require(UserDefaults(suiteName: UUID().uuidString))
        let store = RaceStore(defaults: defaults)
        #expect(!store.alertsOn)
        store.favorites = ["31", "023"]
        store.series = .cup
        store.toggleNascarPin("5")
        store.alertKinds = [.red, .pit]
        let choices = store.alertChoices
        #expect(choices.pins["weathertech"] == ["023", "31"])
        #expect(choices.pins["cup"] == ["5"])
        #expect(choices.kinds == ["pit", "red"])
        #expect(RaceStore(defaults: defaults).alertKinds == [.red, .pit])
    }

    @Test @MainActor func pinningWithAlertsOffSendsNothing() throws {
        let defaults = try #require(UserDefaults(suiteName: UUID().uuidString))
        let store = RaceStore(defaults: defaults)
        store.favorites = ["31"]
        #expect(!store.alertsUnsent)
        store.alertsOn = true
        #expect(store.alertsUnsent)
    }

    @Test @MainActor func aNewTopicIsShownUntilSeen() throws {
        let defaults = try #require(UserDefaults(suiteName: UUID().uuidString))
        let store = RaceStore(defaults: defaults)
        store.alertsOn = true
        store.noteTopic("one")
        #expect(!store.alertTopicChanged)
        store.noteTopic("two")
        store.noteTopic("two")
        #expect(store.alertTopicChanged && RaceStore(defaults: defaults).alertTopicChanged)
        store.sawTopicChange()
        #expect(!RaceStore(defaults: defaults).alertTopicChanged)
    }

    @Test @MainActor func theChosenSeriesSurvivesARelaunch() throws {
        let defaults = try #require(UserDefaults(suiteName: UUID().uuidString))
        let store = RaceStore(defaults: defaults)
        #expect(store.series == .imsa)
        store.series = .truck
        #expect(RaceStore(defaults: defaults).series == .truck)
    }
}

struct NascarTimingTests {
    @Test func theFinalOrderNamesTheWinnerUntilResultsArePosted() throws {
        let status = #"{"header":{"raceName":"R","venue":"V"},"progress":null,"statusLines":[],"flag":"checkered","updatedAt":null,"final":true}"#
        let order = #"{"mode":"race","rows":[{"position":1,"carNumber":"12","firstName":"Ryan","lastName":"Blaney","markers":[],"highlight":false,"lastLap":"","gapToLeader":"","interval":"","lapsSincePit":"","avgLap":""}]}"#
        let decoder = JSONDecoder()
        var timing = NascarTiming(status: try decoder.decode(NascarStatus.self, from: Data(status.utf8)),
                                  order: try decoder.decode(NascarOrder.self, from: Data(order.utf8)))
        #expect(timing.lastWinner?.driver.carNumber == "12")
        #expect(timing.lastWinner?.race == "R")
        // A finished practice has a fastest driver, not a winner.
        timing.order = NascarOrder(mode: "practice", rows: timing.order?.rows ?? [])
        #expect(timing.lastWinner == nil)
    }

    @Test func lapAndStageAreShownOnlyForRaces() throws {
        let race = #"{"header":{"raceName":"R","venue":"V"},"progress":{"lap":12,"totalLaps":200,"stage":1},"statusLines":[],"flag":"yellow","updatedAt":1000,"final":false}"#
        let practice = #"{"header":{"raceName":"R","venue":"V"},"progress":null,"statusLines":[{"label":"Practice","value":"9 laps"}],"flag":"none","updatedAt":null,"final":false}"#
        let decoded = try [race, practice].map { try JSONDecoder().decode(NascarStatus.self, from: Data($0.utf8)) }
        #expect(decoded.map(\.lapTitle) == ["Stage 1 · Lap 12 of 200", "Practice: 9 laps"])
        #expect(decoded.map(\.flagTitle) == ["Caution", "No flag"])
    }
}

struct NascarSavingTests {
    @Test @MainActor func pinsStayWithTheirSeries() throws {
        let defaults = try #require(UserDefaults(suiteName: UUID().uuidString))
        let store = RaceStore(defaults: defaults)
        store.series = .cup
        store.toggleNascarPin("5")
        store.series = .truck
        #expect(store.nascarPins[.truck]?.isEmpty == true)
        #expect(RaceStore(defaults: defaults).nascarPins[.cup] == ["5"])
    }

    @Test func theLastScreenCanBeReadBack() throws {
        let server = try #require(RaceServer("saved-\(UUID().uuidString).local"))
        defer { try? FileManager.default.removeItem(at: server.folder()) }
        server.keep(NascarWeekend(problem: "old"), .cup, "weekend.json")
        let kept: NascarWeekend? = server.kept(.cup, "weekend.json")
        #expect(kept?.problem == "old")
        let other: NascarWeekend? = server.kept(.oreilly, "weekend.json")
        #expect(other?.problem == nil)
    }
}

struct NascarStalenessTests {
    @Test func aQuietRaceIsNotStaleWhileTheServerKeepsChecking() throws {
        let timing = NascarTiming(feedAge: 30)
        #expect(!timing.isStale(at: timing.checked.addingTimeInterval(20)))
        #expect(timing.isStale(at: timing.checked.addingTimeInterval(90)))
        #expect(NascarTiming(running: false).isStale(at: .now))
        let json = #"{"live":{"seriesId":"cup","polledAt":1000,"active":false},"now":41000}"#
        let feed = try JSONDecoder().decode(NascarFeed.self, from: Data(json.utf8))
        #expect(feed.age == 40 && !feed.isRunning(.cup))
    }
}

/// Stands in for the server: a path ending decides the answer, and `down` cuts the signal there.
private struct FakeServer {
    var race = "Daytona 500"
    var down: String?
    var missing: [String] = []

    func get(_ path: String) async throws -> (Data, Int) {
        if let down, path.hasSuffix(down) { throw URLError(.notConnectedToInternet) }
        if missing.contains(where: path.hasSuffix) { return (Data(#"{"error":"no upcoming race"}"#.utf8), 404) }
        if path.hasSuffix(".png") {
            let square = UIGraphicsImageRenderer(size: CGSize(width: 2, height: 2)).pngData { _ in }
            return (square, 200)
        }
        if path.hasSuffix("chase/standings") {
            return (Data(#"{"title":"Chase","rows":[]}"#.utf8), 200)
        }
        if path.hasSuffix("schedule") {
            return (Data(#"{"title":"Next","raceName":"\#(race)","venue":"V","sessions":[{"name":"Race","kind":"race","day":"Sun","time":"2:30 PM ET","startsAt":4102444800000,"done":false,"cancelled":false}]}"#.utf8), 200)
        }
        if path.hasSuffix("qualifying") { return (Data(), 404) }
        if path.hasSuffix("pace-rankings") { return (Data(), 409) }
        if path.hasSuffix("results") {
            return (Data(#"{"raceName":"Last","venue":"V","date":"Nov 8","summary":"","rows":[{"position":1,"carNumber":"5","firstName":"K","lastName":"L","markers":[],"highlight":false,"start":"1","led":"0","status":"Running","points":"40"}]}"#.utf8), 200)
        }
        return (Data(), 500)
    }
}

struct NascarSaveWeekendTests {
    @MainActor private func save(_ fake: FakeServer, _ server: RaceServer, in root: URL,
                                 after held: NascarWeekend = NascarWeekend()) async throws {
        _ = try await NascarSaved.save(.cup, from: server, after: held, in: root,
                                       get: fake.get, progress: { _ in })
    }

    private func age(_ file: URL) throws {
        try FileManager.default.setAttributes([.modificationDate: Date.now.addingTimeInterval(-8 * 86_400)],
                                              ofItemAtPath: file.path)
    }

    @Test @MainActor func aFailedReplacementKeepsTheWholeEarlierCopy() async throws {
        let server = try #require(RaceServer("save.local"))
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: root) }
        func saved() throws -> (race: String?, pictures: Int) {
            let weekend = try JSONDecoder().decode(
                NascarWeekend.self, from: Data(contentsOf: server.nascarFile(.cup, "weekend.json", in: root)))
            let info = try JSONDecoder().decode(
                NascarSaved.self, from: Data(contentsOf: server.nascarFile(.cup, "saved.json", in: root)))
            return (weekend.schedule?.raceName, info.pictures)
        }

        try await save(FakeServer(), server, in: root)
        #expect(try saved() == ("Daytona 500", 1))
        // Old enough to be asked for again.
        try age(server.nascarFile(.cup, "badges/5.png", in: root))

        // The signal drops at each step in turn, including on the last picture.
        for step in ["chase/standings", "schedule", "results", ".png"] {
            await #expect(throws: URLError.self) {
                try await save(FakeServer(race: "Atlanta", down: step), server, in: root)
            }
            #expect(try saved() == ("Daytona 500", 1))
        }

        // A picture the server no longer has is carried over from the earlier copy.
        try await save(FakeServer(race: "Atlanta", missing: ["5.png"]), server, in: root)
        #expect(try saved() == ("Atlanta", 1))
    }

    @Test @MainActor func artUnderAWeekOldIsNotAskedForAgain() async throws {
        let server = try #require(RaceServer("art.local"))
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: root) }
        try await save(FakeServer(), server, in: root)
        // Asking for it would now fail the save.
        try await save(FakeServer(race: "Atlanta", down: ".png"), server, in: root)
        let badge = server.nascarFile(.cup, "badges/5.png", in: root)
        try age(badge)
        await #expect(throws: URLError.self) {
            try await save(FakeServer(down: ".png"), server, in: root)
        }
        #expect(FileManager.default.fileExists(atPath: badge.path))
    }

    @Test @MainActor func recentStandingsAreNotReadAgainUnlessForced() async {
        let held = await RaceServer.nascarWeekend(.cup, after: NascarWeekend(), get: FakeServer().get).weekend
        let fake = FakeServer(down: "chase/standings")
        let routine = await RaceServer.nascarWeekend(.cup, after: held, standingsAfter: 900, get: fake.get)
        #expect(routine.failure == nil && routine.weekend.chaseChecked == held.chaseChecked)
        let forced = await RaceServer.nascarWeekend(.cup, after: held, get: fake.get)
        #expect(forced.failure != nil && forced.weekend.chase != nil)
    }

    @Test @MainActor func aRaceStillToComeSurvivesAnEmptySchedule() async throws {
        let held = await RaceServer.nascarWeekend(.cup, after: NascarWeekend(), get: FakeServer().get).weekend
        let (next, failure) = await RaceServer.nascarWeekend(.cup, after: held,
                                                             get: FakeServer(missing: ["schedule"]).get)
        #expect(failure == nil && next.problem != nil)
        #expect(next.schedule?.raceName == "Daytona 500" && next.checked == held.checked)
    }

    @Test @MainActor func aServerThatSaysThereIsNoRaceIsBelieved() async {
        let held = await RaceServer.nascarWeekend(.cup, after: NascarWeekend(), get: FakeServer().get).weekend
        let (next, failure) = await RaceServer.nascarWeekend(.cup, after: held) { path in
            guard path.hasSuffix("schedule") else { return try await FakeServer().get(path) }
            return (Data(#"{"error":"none","code":"no-race"}"#.utf8), 404)
        }
        #expect(failure == nil && next.schedule == nil && next.problem == RaceServer.noRace && !next.unreachable)
    }

    @Test @MainActor func keptLiveQualifyingSaysSo() async {
        var held = await RaceServer.nascarWeekend(.cup, after: NascarWeekend(), get: FakeServer().get).weekend
        held.qualifying = NascarQualifying(status: "live", title: "Q", label: "Live", pole: nil,
                                           timed: true, rows: [], notes: [])
        #expect(held.qualifyingLabel() == "Live")
        #expect(held.qualifyingLabel(at: .now.addingTimeInterval(100)) == "Last seen, not live")
    }

    @Test func aCopyReadBackIsNeverLive() {
        var timing = NascarTiming()
        #expect(!timing.isStale(at: .now))
        timing.cached = true
        #expect(timing.isStale(at: .now))
    }
}

struct NascarTowerRowTests {
    /// The list reuses row views by id, so last results' rows must not share ids with the live
    /// order's, or another series', even for the same car.
    @Test func aRowIsNeverCarriedIntoAnotherList() {
        let rows = ["5", "12"].map {
            NascarResults.Row(position: 1, carNumber: $0, firstName: "A", lastName: "B", markers: [],
                              highlight: false, start: "1", led: "0", status: "Running", points: "1")
        }
        func ids(_ series: Series, _ list: String, pins: Set<String> = []) -> [String] {
            let lines = NascarLine.lines(rows, pins: pins, series: series, list: list)
            return (lines.pinned + lines.rest).map(\.id)
        }
        let results = Set(ids(.cup, "results"))
        #expect(results.count == 2)
        #expect(results.isDisjoint(with: ids(.cup, "live")))
        #expect(results.isDisjoint(with: ids(.truck, "results")))
        // Pinning lifts a row into the other block as a new row, ahead of the rest.
        let pinned = ids(.cup, "results", pins: ["12"])
        #expect(pinned.first?.hasSuffix("pin/12") == true && !results.contains(pinned[0]))
    }
}
