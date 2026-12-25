import Testing
import Foundation
@testable import TelemetryDash

struct NascarTests {
    @Test func scheduleGivesEverySessionItsOwnReminder() throws {
        let json = #"""
        {"title":"Next race","raceName":"Daytona 500","venue":"Daytona","tv":{"name":"FOX"},"radio":null,
        "sessions":[{"name":"Duel","day":"Thu","time":"7:00 PM ET","startsAt":1000,"done":false,"cancelled":false},
        {"name":"Duel","day":"Thu","time":"9:00 PM ET","startsAt":2000,"done":false,"cancelled":false}]}
        """#
        let schedule = try JSONDecoder().decode(NascarSchedule.self, from: Data(json.utf8))
        #expect(schedule.reminders(for: .cup).map(\.id)
                == ["nascar:cup:Daytona 500/Duel", "nascar:cup:Daytona 500/Duel 2"])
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
