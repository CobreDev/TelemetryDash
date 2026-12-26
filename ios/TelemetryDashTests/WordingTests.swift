import Foundation
import Testing
@testable import TelemetryDash

/// The rules behind what the screens show and hide.
struct WordingTests {
    @Test func timingButtonsShowOnlyWithFiguresBehindThem() throws {
        func read<Value: Decodable>(_ type: Value.Type, _ json: String) throws -> Value {
            try JSONDecoder().decode(type, from: Data(json.utf8))
        }
        #expect(!RaceData.offered(nil))
        // A failed first read can't say nothing is running.
        #expect(RaceData.offered(NascarTiming(problem: "No signal")))
        let results = try read(NascarResults.self, #"{"raceName":"R","date":"Nov 8","venue":"V","summary":"","rows":[]}"#)
        #expect(!RaceData.offered(NascarTiming(results: results, quiet: true)))
        // An ended practice gives way to the last results, but the server still has its figures.
        #expect(RaceData.offered(NascarTiming(results: results, quiet: false)))
        #expect(RaceData.offered(NascarTiming(results: results, problem: "No signal", quiet: true)))
        #expect(RaceData.offered(NascarTiming(results: results, cached: true, quiet: true)))
        let status = try read(NascarStatus.self, """
        {"header":{"raceName":"R","venue":"V"},"statusLines":[],"flag":"checkered","final":true}
        """)
        let order = try read(NascarOrder.self, #"{"mode":"race","rows":[]}"#)
        #expect(RaceData.offered(NascarTiming(status: status, order: order)))
    }

    @Test func theMapButtonGoesOnlyWhenNoneIsSavedAndTheServerSaysNone() {
        #expect(Trackside.offered(for: .imsa, savedMap: false, serverHasMap: false) == [.catchUp])
        #expect(Trackside.offered(for: .imsa, savedMap: true, serverHasMap: false) == [.catchUp, .map])
        #expect(Trackside.offered(for: .imsa, savedMap: false, serverHasMap: nil) == [.catchUp, .map])
        #expect(Trackside.offered(for: .imsa, savedMap: false, serverHasMap: true) == [.catchUp, .map])
        #expect(Trackside.offered(for: .nascar, savedMap: true, serverHasMap: true) == [.catchUp])
    }

    @Test func chaseStandingsNameTheChampionOnlyOnceTheServerSaysFinal() throws {
        func chase(_ extra: String) throws -> NascarChase {
            try JSONDecoder().decode(NascarChase.self, from: Data(#"{"title":"T","rows":[]\#(extra)}"#.utf8))
        }
        #expect(try chase("").first == "Leader")
        #expect(try chase(#","final":true"#).first == "Champion")
    }

    @Test func aWeekendWindowShowsBothDays() {
        func days(_ date: String, _ end: String, startsAt: Double? = nil) -> String {
            SeasonCalendar.Event(id: "a", seriesId: "weathertech", name: "Race", track: "Track", date: date,
                                 endDate: end, startsAt: startsAt, endsAt: nil, tv: nil, done: false).dayNumbers
        }
        #expect(days("2027-01-22", "2027-01-24") == "22–24")
        #expect(days("2027-01-22", "2027-01-22") == "22")
        #expect(days("2027-01-30", "2027-01-31", startsAt: 1) == "30")
    }

    @Test func driverIdsMatchTheServers() {
        #expect(FollowedDriver.id(for: "Daniel Suárez") == "daniel-suarez")
        #expect(FollowedDriver.id(for: "A.J. Allmendinger") == "aj-allmendinger")
        #expect(FollowedDriver.id(for: "Ricky Stenhouse Jr.") == "ricky-stenhouse-jr")
        #expect(FollowedDriver.id(for: "Shane van Gisbergen") == "shane-van-gisbergen")
    }

    @Test func replayOpensAtTheFirstLapRunAndStopsAtTheEnd() throws {
        func replay(laps: [Int]) throws -> Replay {
            let frames = laps.map { #"{"lap":\#($0),"flag":"green","rows":[]}"# }.joined(separator: ",")
            return try JSONDecoder().decode(Replay.self, from: Data(
                #"{"source":"nascar-laps","official":true,"cars":[],"frames":[\#(frames)],"notes":[]}"#.utf8))
        }
        #expect(try replay(laps: [0, 1, 2]).openingStep == 1)
        #expect(try replay(laps: [0]).openingStep == 0)
        #expect(Replay.playStep(after: 1, last: 2) == 2)
        #expect(Replay.playStep(after: 2, last: 2) == nil)
    }
}
