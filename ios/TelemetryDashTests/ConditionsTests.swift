import Testing
import Foundation
import UIKit
@testable import TelemetryDash

private let weatherJSON = #"""
{"track":"Daytona International Speedway","eventName":"Rolex 24","timeZone":"America/New_York","fetchedAt":1000,
"ageSeconds":120,"ageText":"Updated 2 min ago","stale":false,"note":null,
"current":{"observedAt":1000,"temperatureF":61.2,"temperature":"61°F","conditions":"Clear","wind":"8 mph NE","gusts":"15 mph","precipitationIn":0},
"hourly":[{"at":1000000,"label":"1 AM","temperature":"60°F","conditions":"Clear","rainChanceText":"—","wind":"8 mph NE"},
{"at":4102444800000,"label":"2 AM","temperature":"59°F","conditions":"Clear","rainChanceText":"10%","wind":"7 mph N"}],
"rain":{"expectedAt":null,"text":"No rain expected in the next 48 hours"},"sunset":null,"overnightLow":null,
"radarUrl":"https://www.rainviewer.com/map.html?loc=29.186,-81.071,9",
"attribution":{"text":"Weather data by Open-Meteo.com (CC BY 4.0)","url":"https://open-meteo.com/"}}
"""#

private let watchJSON = #"""
{"seriesId":"weathertech","source":{"label":"NBC","url":"https://example.com"},"events":[{"eventId":"daytona-2027",
"name":"Rolex 24","track":"Daytona","note":null,
"broadcasts":[{"title":"Race","date":"2027-01-30","timeET":"1:30 PM ET","platforms":["NBC"],"watch":"NBC"}],
"sessions":[{"name":"Race","kind":"race","startsAt":4102444800000,"date":null,"platforms":["NBC"],"watch":"NBC"}]}]}
"""#

private func answers(_ path: String) async throws -> (Data, Int) {
    path.hasSuffix("weather") ? (Data(weatherJSON.utf8), 200) : (Data(watchJSON.utf8), 200)
}
private func offline(_ path: String) async throws -> (Data, Int) { throw URLError(.notConnectedToInternet) }

struct StintDecodingTests {
    @Test func liveCarsCarryTheirBattleAndStints() throws {
        let json = #"""
        {"live":{"event":"E","session":"Race","updatedAt":1000,"cars":[{"number":"7","classId":"GTP",
        "battle":{"ahead":null,"behind":{"number":"31","driver":null,"inPit":true,"gap":null,"text":"—"}},
        "pit":{"stops":1,"driverChanges":0,"driverChangesComplete":false,
        "stint":{"driver":"A","since":null,"seconds":720,"startSeen":false,"text":"12m+"},"inCar":null,
        "nextStop":{"estimatedAt":2000000,"minutes":12,"text":"in about 12 min","basedOnStints":2},
        "history":[{"number":1,"driver":null,"startedAt":null,"endedAt":2,"seconds":null,"text":"Not seen","current":false}],
        "missedStints":1}}]},"now":1}
        """#
        let car = try #require(JSONDecoder().decode(LiveFeed.self, from: Data(json.utf8)).live?.cars.first)
        let pit = try #require(car.pit)
        #expect(pit.summary == "Stint 12m+ · 1 stop" && pit.stint.atLeast)
        #expect(pit.driverChangesText == "Not known")
        let seen = json.replacingOccurrences(of: #""driverChanges":0"#, with: #""driverChanges":2"#)
        let other = try #require(JSONDecoder().decode(LiveFeed.self, from: Data(seen.utf8)).live?.cars.first?.pit)
        #expect(other.driverChangesText == "At least 2")
        #expect(car.battle?.summary == "Behind —")
        #expect(pit.nextStop?.shown(stale: false) == "in about 12 min")
        #expect(pit.nextStop?.shown(stale: true).contains("in about") == false)
    }

    @Test func aCarsHistoryIsKeptForNoSignalAndOnlyShownForItsSession() async throws {
        let server = try #require(RaceServer("history.local"))
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: root) }
        let body = #"""
        {"event":"E","session":"Race","updatedAt":1000,"number":"7",
        "history":[{"number":1,"driver":"A","startedAt":0,"endedAt":null,"seconds":60,"text":"1m","current":true}]}
        """#
        let fetched = await server.carHistory("7", in: root) { path in
            #expect(path == "series/weathertech/live/cars/7")
            return (Data(body.utf8), 200)
        }
        #expect(fetched?.history.first?.text == "1m")
        let lost = await server.carHistory("7", in: root) { _ in throw URLError(.notConnectedToInternet) }
        let missing = await server.carHistory("7", in: root) { _ in (Data(), 404) }
        #expect(lost == nil && missing == nil)
        let kept = try #require(server.keptCarHistory("7", in: root))

        func session(_ name: String, at updatedAt: Int) throws -> LiveFeed.Session {
            let json = #"{"event":"E","session":"\#(name)","updatedAt":\#(updatedAt),"cars":[]}"#
            return try JSONDecoder().decode(LiveFeed.Session.self, from: Data(json.utf8))
        }
        let same = try session("Race", at: 60_000)
        let practice = try session("Practice 1", at: 1000)
        let nextYear = try session("Race", at: 200_000_000)
        #expect(kept.belongs(to: same))
        #expect(!kept.belongs(to: practice) && !kept.belongs(to: nextYear))
    }

    @Test func anOlderServersCarsStillDecode() throws {
        let json = #"{"live":{"event":"E","session":"Race","updatedAt":1,"cars":[{"number":"7","classId":"GTP"}]}}"#
        let car = try #require(JSONDecoder().decode(LiveFeed.self, from: Data(json.utf8)).live?.cars.first)
        #expect(car.pit == nil && car.battle == nil)
    }
}

struct ConditionsTests {
    private func temporary() -> URL {
        URL.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
    }

    @Test func aKeptCopyIsReadBackAsOldAndSurvivesNoSignal() async throws {
        let server = try #require(RaceServer("weather.local"))
        let root = temporary()
        defer { try? FileManager.default.removeItem(at: root) }
        let (fresh, failure) = await RaceServer.conditions(.imsa, after: TrackConditions(), get: answers)
        #expect(failure == nil && !fresh.weatherIsOld(at: .now))
        #expect(fresh.weatherIsOld(at: .now.addingTimeInterval(29 * 60)))
        server.keep(fresh, .imsa, in: root)

        let kept = try #require(server.keptConditions(.imsa, in: root))
        #expect(kept.weatherFailed && kept.weatherIsOld(at: .now))
        let (next, lost) = await RaceServer.conditions(.imsa, after: kept, get: offline)
        #expect(lost != nil && next.weather?.track == "Daytona International Speedway")
        #expect(next.weatherChecked == fresh.weatherChecked && next.watch?.events.count == 1)
    }

    @Test func missingRoutesLeaveAQuietEmptyState() async {
        let (next, failure) = await RaceServer.conditions(.cup, after: TrackConditions()) { _ in
            (Data(#"{"error":"not found"}"#.utf8), 404)
        }
        #expect(failure == nil && next.weather == nil && next.watch == nil)
        #expect(next.weatherChecked != nil && !next.weatherFailed)
    }

    @Test func aServerThatLostNascarKeepsTheComingWeekend() async {
        let held = await RaceServer.conditions(.cup, after: TrackConditions(), get: answers).conditions
        let next = await RaceServer.conditions(.cup, after: held) { _ in
            (Data(#"{"error":"no upcoming race on the schedule"}"#.utf8), 404)
        }.conditions
        #expect(next.weather != nil && next.watch != nil && next.weatherFailed && next.watchFailed)
    }

    @Test func aServerThatSaysThereIsNoRaceIsBelieved() async {
        let held = await RaceServer.conditions(.cup, after: TrackConditions(), get: answers).conditions
        let next = await RaceServer.conditions(.cup, after: held) { _ in
            (Data(#"{"error":"no upcoming race on the schedule","code":"no-race"}"#.utf8), 404)
        }.conditions
        #expect(next.weather == nil && next.watch == nil && !next.weatherFailed && !next.watchFailed)
    }

    @Test func aWeekendWithNoStartTimeYetIsKeptUntilItsDayIsOver() async {
        func held(date: String) async -> TrackConditions {
            let timeTBA = watchJSON.replacingOccurrences(of: #""startsAt":4102444800000,"date":null"#,
                                                         with: #""startsAt":null,"date":"\#(date)""#)
            return await RaceServer.conditions(.cup, after: TrackConditions()) { _ in (Data(timeTBA.utf8), 200) }.conditions
        }
        func lost(_ path: String) async throws -> (Data, Int) {
            (Data(#"{"error":"no upcoming race on the schedule"}"#.utf8), 404)
        }
        let coming = await RaceServer.conditions(.cup, after: held(date: "2100-02-14"), get: lost).conditions
        #expect(coming.watch != nil && coming.watchFailed)
        let gone = await RaceServer.conditions(.cup, after: held(date: "2020-02-14"), get: lost).conditions
        #expect(gone.watch == nil && !gone.watchFailed)
    }

    @Test func pastHoursDropOffAndTheTrackComesFromTheRadarLink() throws {
        let weather = try JSONDecoder().decode(WeatherReport.self, from: Data(weatherJSON.utf8))
        #expect(weather.hours(after: .now).map(\.label) == ["2 AM"])
        #expect(weather.coordinate?.latitude == 29.186 && weather.coordinate?.longitude == -81.071)
    }

    @Test func coverageIsMatchedToItsSession() throws {
        let guide = try JSONDecoder().decode(WatchGuide.self, from: Data(watchJSON.utf8))
        let event = try #require(guide.events.first)
        #expect(event.watch(for: "Race", at: nil) == "NBC")
        #expect(event.watch(for: "Practice 1", at: nil) == nil)
    }

    @Test func deepRadarTilesAreCutFromZoomSeven() {
        let near = RadarTiles.parent(x: 5, y: 6, z: 7)
        #expect(near.x == 5 && near.z == 7 && near.part == CGRect(x: 0, y: 0, width: 1, height: 1))
        let deep = RadarTiles.parent(x: 141, y: 215, z: 9)
        #expect(deep.x == 35 && deep.y == 53 && deep.z == 7)
        #expect(deep.part == CGRect(x: 0.25, y: 0.75, width: 0.25, height: 0.25))
    }

    @Test func olderSavedFilesStillLoad() throws {
        let saved = #"{"savedAt":0,"schedule":true,"qualifying":false,"chase":true,"results":true,"pictures":3,"bytes":10}"#
        let info = try JSONDecoder().decode(NascarSaved.self, from: Data(saved.utf8))
        #expect(info.weather == nil && !info.summary.contains("weather"))
        let session = #"{"name":"Race","kind":"race","day":"Sun","time":"2:30 PM ET","startsAt":1,"done":false,"cancelled":false}"#
        #expect(try JSONDecoder().decode(NascarSchedule.Session.self, from: Data(session.utf8)).watch == nil)
    }

    @Test @MainActor func saveWeekendKeepsWeatherAndCoverageAndRefusesALostSignal() async throws {
        let server = try #require(RaceServer("save-weather.local"))
        let root = temporary()
        defer { try? FileManager.default.removeItem(at: root) }
        var lost = false
        func get(_ path: String) async throws -> (Data, Int) {
            if path.hasSuffix("weather") || path.hasSuffix("watch") {
                if lost { throw URLError(.notConnectedToInternet) }
                return try await answers(path)
            }
            if path.hasSuffix("pace-rankings") { return (Data(), 409) }
            if path.hasSuffix("results") {
                return (Data(#"{"raceName":"L","venue":"V","date":"Nov 8","summary":"","rows":[]}"#.utf8), 200)
            }
            return (Data(#"{"error":"no upcoming race"}"#.utf8), 404)
        }
        _ = try await NascarSaved.save(.cup, from: server, after: NascarWeekend(), in: root,
                                       get: get, progress: { _ in })
        let file = server.nascarFile(.cup, "saved.json", in: root)
        let first = try Data(contentsOf: file)
        #expect(try JSONDecoder().decode(NascarSaved.self, from: first).weather == true)
        #expect(server.keptConditions(.cup, in: root)?.watch != nil)

        lost = true
        await #expect(throws: URLError.self) {
            _ = try await NascarSaved.save(.cup, from: server, after: NascarWeekend(), in: root,
                                           get: get, progress: { _ in })
        }
        #expect(try Data(contentsOf: file) == first)
    }
}

struct StintTimelineTests {
    private func stint(_ number: Int, _ seconds: Double?, current: Bool = false) -> ImsaPit.Stint {
        ImsaPit.Stint(number: number, driver: "A", text: "", current: current, seconds: seconds)
    }

    @Test func stintsNeverSeenOrTimedGetNoDuration() {
        let blocks = StintBlock.blocks([stint(4, nil, current: true), stint(2, 600)])
        #expect(blocks.map(\.number) == [1, 2, 3, 4])
        #expect(blocks.map(\.missed) == [true, false, true, false])
        #expect(blocks.map(\.seconds) == [nil, 600, nil, nil])
    }

    @Test func widthsFollowTimeAndFitTheBar() {
        let blocks = StintBlock.blocks([stint(1, 100), stint(2, 300)] + (3...40).map { stint($0, nil) })
        let widths = StintBlock.widths(blocks, in: 400)
        let drawn: Double = widths.reduce(0, +) + 78
        #expect(abs(drawn - 400) < 0.001)
        #expect(abs(widths[1] - widths[0] * 3) < 0.001)
        let unknown: Double = widths.dropFirst(2).reduce(0, +)
        let share: Double = 322 * 0.4
        #expect(abs(unknown - share) < 0.001)
    }

    @Test @MainActor func overallOrderSurvivesARelaunch() throws {
        let defaults = try #require(UserDefaults(suiteName: UUID().uuidString))
        let store = RaceStore(defaults: defaults)
        #expect(!store.timingOverall)
        store.timingOverall = true
        #expect(RaceStore(defaults: defaults).timingOverall)
    }
}
