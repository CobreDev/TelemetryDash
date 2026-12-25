import Testing
import Foundation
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

    @Test @MainActor func theChosenSeriesSurvivesARelaunch() throws {
        let defaults = try #require(UserDefaults(suiteName: UUID().uuidString))
        let store = RaceStore(defaults: defaults)
        #expect(store.series == .imsa)
        store.series = .truck
        #expect(RaceStore(defaults: defaults).series == .truck)
    }
}

struct NascarTimingTests {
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
