import Testing
import Foundation
@testable import TelemetryDash

/// One row of each view, as the server sent it for a replayed race.
private enum ServerViews {
    static let pace = #"""
        {"rows":[{"carNumber":"19","carBadge":"/api/v1/series/cup/car-badges/19.png","firstName":"Chase","lastName":"Briscoe","markers":[],"highlight":true,"rank":1,"score":"30.276s","gapPercent":"0.00%","isLeader":true}],"footer":{"notes":["Pace score: avg green-flag lap, adjusted to fresh tires"]}}
        """#
    static let fastest = #"""
        {"rows":[{"carNumber":"11","carBadge":"/api/v1/series/cup/car-badges/11.png","firstName":"Denny","lastName":"Hamlin","highlight":true,"rank":1,"speed":"182.605","lap":"3","time":"29.572s"}],"notes":["Average speed on each car's fastest lap, not top speed."]}
        """#
    static let pitRoad = #"""
        {"onPitRoad":[{"carNumber":"97","carBadge":"/api/v1/series/cup/car-badges/97.png","firstName":"Shane","lastName":"Van Gisbergen","highlight":false,"now":"12","entered":"12","gained":"–","gainedDir":"same"}],"latest":[{"carNumber":"41","carBadge":"/api/v1/series/cup/car-badges/41.png","firstName":"Cole","lastName":"Custer","highlight":false,"lap":"169","kind":"Fuel only","flag":"yellow","box":"6.74s","lane":"35.15s","gained":"+1","gainedDir":"up"}],"fourTire":[{"carNumber":"38","carBadge":"/api/v1/series/cup/car-badges/38.png","firstName":"Zane","lastName":"Smith","highlight":false,"rank":1,"average":"9.08s","best":"8.78s","stops":"3"}],"twoTire":[{"carNumber":"48","carBadge":"/api/v1/series/cup/car-badges/48.png","firstName":"Alex","lastName":"Bowman","highlight":false,"rank":1,"average":"3.91s","best":"3.82s","stops":"2"}],"notes":["Averages leave out stops over 1.5× the field median (repairs, penalties)."]}
        """#
    static let strategy = #"""
        {"totalLaps":267,"atLap":170,"stageEnds":[80],"rows":[{"carNumber":"19","carBadge":"/api/v1/series/cup/car-badges/19.png","firstName":"Chase","lastName":"Briscoe","highlight":true,"position":1,"stints":[{"fromLap":1,"toLap":34,"start":"start"}],"stops":"4","laneTotal":"2:29.440"}],"notes":[]}
        """#
    static let cautions = #"""
        {"cautions":[{"lap":166,"open":true,"when":"Out since lap 166","cause":"End of stage 2","stops":"25 lead-lap cars pitted, 0 haven’t","fuel":null,"afterLabel":"Now","helped":[{"carNumber":"43","carBadge":"/api/v1/series/cup/car-badges/43.png","firstName":"Erik","lastName":"Jones","highlight":false,"reasons":[{"kind":"free-pass","text":"Free pass: a lap back"}],"before":"27","after":"26","change":"+1","changeDir":"up","tires":"4 new"}],"hurt":[]}],"notes":["Free passes and most wave-arounds are from NASCAR’s race notes. The rest is worked out from lap times and pit stops."]}
        """#
    static let fuel = #"""
        {"rows":[{"carNumber":"19","carBadge":"/api/v1/series/cup/car-badges/19.png","firstName":"Chase","lastName":"Briscoe","highlight":true,"position":1,"fuel":"98%","fuelValue":0.9849462365591398,"lapsLeft":"~68","sincePit":"3","reaches":"Short 29 laps","reachesStatus":"bad"}],"notes":["Estimate; NASCAR publishes no fuel data. Assumes full tanks at each stop, caution laps at 35%, 70 green laps a tank (longest run so far) and green from here."]}
        """#
    static let raceControl = #"""
        {"title":"Race control","cautions":"4 cautions · 22 laps","entries":[{"id":"n67893","lap":168,"lapLabel":"Lap 168","kind":"note","flag":"yellow","text":"All lead lap cars pit. #19 gets off pit road first followed by #12 and #2."}]}
        """#
    static let penalties = #"""
        {"title":"Penalties","rows":[{"id":"67849-13-54","lap":35,"carNumber":"54","carBadge":"/api/v1/series/cup/car-badges/54.png","firstName":"Ty","lastName":"Gibbs","penalty":"Speeding","punishment":"Pass-through","punishmentStated":false}],"notes":["From NASCAR's race notes. If a note names no punishment, the standard one is shown: pass-through under green, tail of the field under caution."]}
        """#
    static let rankings = #"""
        {"restarts":{"laps":[50],"minimum":2,"rows":[{"carNumber":"4","carBadge":"/api/v1/series/cup/car-badges/4.png","firstName":"Noah","lastName":"Gragson","highlight":false,"rank":1,"restarts":"3","average":"+3.0","averageDir":"up","total":"+9","spot":"25.7"}],"notes":["Positions gained or lost in the first green-flag lap after each caution. Lead-lap cars that didn’t pit on that lap and completed it."]},"crews":{"minimum":2,"rows":[{"carNumber":"38","carBadge":"/api/v1/series/cup/car-badges/38.png","firstName":"Zane","lastName":"Smith","highlight":false,"rank":1,"average":"9.08s","best":"8.78s","stops":"3","gained":"–","gainedDir":"same"}],"notes":["Average time stopped in the box on four-tire stops, fuel included. Stops over 1.5× the field median are left out. Ranked with 2 or more."]}}
        """#
    static let laps = #"""
        {"atLap":170,"lapFlags":["green","green","green","green","green"],"cars":[{"carNumber":"19","carBadge":"/api/v1/series/cup/car-badges/19.png","firstName":"Chase","lastName":"Briscoe","highlight":true,"position":1,"laps":[32.639,29.796,29.918,29.849,30.417]}]}
        """#
}

private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(type, from: Data(json.utf8))
}

private func answering(_ status: Int, _ json: String) -> RaceGet {
    { _ in (Data(json.utf8), status) }
}

private struct Words: Codable { let word: String }

struct RaceDataTests {
    @Test func everyServerViewDecodes() throws {
        _ = try decode(PaceCard.self, ServerViews.pace)
        _ = try decode(FastestLaps.self, ServerViews.fastest)
        _ = try decode(PitRoad.self, ServerViews.pitRoad)
        _ = try decode(StrategyCard.self, ServerViews.strategy)
        _ = try decode(CautionsCard.self, ServerViews.cautions)
        _ = try decode(FuelCard.self, ServerViews.fuel)
        _ = try decode(RaceControlLog.self, ServerViews.raceControl)
        _ = try decode(PenaltyLog.self, ServerViews.penalties)
        _ = try decode(RankingsCard.self, ServerViews.rankings)
        _ = try decode(LapsCard.self, ServerViews.laps)
    }

    @Test func aRowKeepsItsCarAndItsOwnFieldsThroughAKeptCopy() throws {
        let card = try decode(RankingsCard.self, ServerViews.rankings)
        let kept = try JSONDecoder().decode(RankingsCard.self, from: JSONEncoder().encode(card))
        let row = try #require(kept.restarts.rows.first)
        #expect(row.who.carNumber == card.restarts.rows.first?.who.carNumber)
        #expect(row.extra.average == card.restarts.rows.first?.extra.average)
        #expect(row[list: "restart"] != row[list: "crew"])
    }

    @Test func anAnswerReplacesTheCopyAndAFailureKeepsIt() async {
        var card: RaceCard<Words> = await RaceServer.card("x", after: RaceCard(), race: "A",
                                                          get: answering(200, #"{"word":"held"}"#))
        #expect(card.value?.word == "held" && card.race == "A" && card.problem == nil)

        for get in [answering(503, "{}"), answering(404, #"{"error":"not found"}"#),
                    answering(200, "<html>"), { _ in throw URLError(.notConnectedToInternet) }] as [RaceGet] {
            card = await RaceServer.card("x", after: card, race: "B", get: get)
            #expect(card.value?.word == "held" && card.race == "A" && card.problem != nil)
            #expect(card.isOld(at: .now, running: false))
        }
    }

    @Test func nothingOnTrackReplacesTheCopyWithTheReason() async {
        let held = RaceCard(value: Words(word: "last race"), checked: .now, race: "A")
        let none = await RaceServer.card("x", after: held, race: nil, get: answering(409,
            #"{"error":"no-live-session","next":{"raceName":"Clash","track":"Daytona","startsET":"2027-02-13T00:00:00"}}"#))
        #expect(none.value == nil && none.problem == nil)
        #expect(none.none?.hasPrefix("Nothing on track. Next: Clash at Daytona") == true)

        let practice = await RaceServer.card("x", after: held, race: "P",
                                             get: answering(404, #"{"error":"not a race"}"#))
        #expect(practice.value == nil && practice.none == "For races only.")
    }

    @Test func onlyARunningRaceGoesOldByTime() {
        let now = Date(timeIntervalSince1970: 1000)
        let card = RaceCard(value: Words(word: ""), checked: now.addingTimeInterval(-91))
        #expect(card.isOld(at: now, running: true))
        #expect(!card.isOld(at: now, running: false))
    }

    @Test func anEndedPracticeIsNamedByTheCardNotCalledTheLastRace() async {
        let now = Date.now
        let card: RaceCard<Words> = await RaceServer.card("x", after: RaceCard(), race: nil, get: answering(200,
            #"{"word":"w","session":{"race":"South Point 400","run":"Practice 1","state":"ended","age":1200}}"#))
        #expect(card.race == "South Point 400" && card.session?.run == "Practice 1")
        // Between sessions the Timing tab has only the last results, so it has no status.
        let results = NascarTiming()
        #expect(!card.isStale(at: now, timing: results))
        #expect(card.heading(at: now, timing: results) == (label: "", band: "Session ended"))
        // An older server names nothing: nothing is claimed.
        let unnamed = RaceCard(value: Words(word: ""), checked: now)
        #expect(unnamed.heading(at: now, timing: results) == (label: "", band: "Session not confirmed"))
    }

    @Test func aStoppedFeedMarksHeaderAndRowsOldAndDatesThemByTheFeed() throws {
        let now = Date(timeIntervalSince1970: 10_000)
        let stopped = RaceCard(value: Words(word: ""), checked: now,
                               session: CardSession(race: "R", run: nil, state: "stopped", age: 2400))
        #expect(stopped.isStale(at: now, timing: nil))
        #expect(stopped.heading(at: now, timing: nil) == (label: "", band: "Feed stopped"))
        #expect(stopped.figuresDate(nil) == now.addingTimeInterval(-2400))

        // An older server: the Timing tab's feed age and state decide.
        let status = #"{"header":{"raceName":"R","venue":"V"},"progress":null,"statusLines":[],"flag":"yellow","updatedAt":null,"final":false}"#
        let timing = NascarTiming(status: try decode(NascarStatus.self, status), feedAge: 600, checked: now,
                                  running: false)
        let old = RaceCard(value: Words(word: ""), checked: now, race: "R")
        #expect(old.isStale(at: now, timing: timing))
        #expect(old.figuresDate(timing) == now.addingTimeInterval(-600))

        let live = RaceCard(value: Words(word: ""), checked: now,
                            session: CardSession(race: "R", run: nil, state: "live", age: 5))
        #expect(!live.isStale(at: now, timing: nil))
        #expect(live.isStale(at: now.addingTimeInterval(86), timing: nil))
    }

    @Test func keptRacesKeepTheirOwnAge() {
        let first = Date(timeIntervalSince1970: 100)
        let held = SeasonCalendar(events: [event("cup", date: "2027-03-01")], unavailable: [])
        let partial = SeasonCalendar(events: [], unavailable: ["cup"])
        let once = partial.keeping(held, from: first)
        #expect(once.kept == ["cup": first])
        #expect(partial.keeping(once, from: Date(timeIntervalSince1970: 900)).kept == ["cup": first])
        #expect(once.describe(["cup"]).contains("list updated"))
    }

    @Test func aHoleInTheFlagsIsWordedAsUnseen() {
        let history = FlagHistory(live: .init(event: "E", session: "S", periods: [
            .init(flag: "green", from: 0, to: 600_000, gapBefore: true),
            .init(flag: "green", from: 4_800_000, to: nil, gapBefore: true),
        ]), now: 6_000_000)
        let lines = history.lines(since: Date(timeIntervalSince1970: 1200), received: Date(timeIntervalSince1970: 6000)).lines
        #expect(lines.count == 2)
        #expect(lines.first?.detail.contains("at least 10 min") == true)
        #expect(lines.first?.detail.contains("not seen from") == true)
    }

    @Test func subscribingUsesACalendarAddress() throws {
        let server = try #require(RaceServer("https://example.invalid:8899"))
        #expect(server.calendarSubscribeURL("cup").absoluteString
                == "webcal://example.invalid:8899/api/v1/calendar.ics?series=cup")
    }

    @Test func headToHeadLeavesOutCautionRestartAndSlowLaps() {
        let car = LapsCard.Car(position: 1, carNumber: "5", firstName: "", lastName: "",
                               laps: [40, 30, 55, 31, 30.5, 45, 30.2])
        let card = LapsCard(atLap: 7, lapFlags: ["green", "green", "yellow", "green", "green", "green", "green"],
                            cars: [car])
        // Lap 1 has no lap before it, 3 is the caution, 4 the restart, 6 too slow.
        #expect(card.clean(car) == [nil, 30, nil, nil, 30.5, nil, 30.2])
        #expect(card.cautions(from: 1) == [3...3])
        #expect(card.first(of: 3) == 5 && card.first(of: 0) == 1)
        #expect(Set(card.points(car, from: 1).map(\.run)).count == 3)
        #expect(LapsCard.lapTime(29.5) == "29.500s")
        #expect(LapsCard.lapTime(119.9999) == "2:00.000")
    }

    @Test func aPickedCautionGivesWayToANewerOne() throws {
        let entry = { (lap: Int) in
            #"{"lap":\#(lap),"open":false,"when":"","cause":null,"stops":"","fuel":null,"afterLabel":"","helped":[],"hurt":[]}"#
        }
        let card = try decode(CautionsCard.self, #"{"cautions":[\#(entry(90)),\#(entry(40))],"notes":[]}"#)
        #expect(card.shown(picked: nil)?.lap == 90)
        #expect(card.shown(picked: (lap: 40, latest: 90))?.lap == 40)
        #expect(card.shown(picked: (lap: 40, latest: 40))?.lap == 90)
    }

    private func event(_ series: String, date: String, end: String? = nil, startsAt: Double? = nil,
                       endsAt: Double? = nil) -> SeasonCalendar.Event {
        SeasonCalendar.Event(id: "\(series)-\(date)", seriesId: series, name: "Race", track: "Track", date: date,
                             endDate: end ?? date, startsAt: startsAt, endsAt: endsAt, tv: "FOX", done: false)
    }

    @Test func aSeriesTheServerCouldNotReadKeepsItsRaces() {
        let held = SeasonCalendar(events: [event("cup", date: "2027-03-01"), event("weathertech", date: "2027-01-30")],
                                  unavailable: [])
        let next = SeasonCalendar(events: [event("weathertech", date: "2027-01-31")], unavailable: ["cup"])
        #expect(next.keeping(held, from: nil).events.map(\.id) == ["weathertech-2027-01-31", "cup-2027-03-01"])
    }

    @Test func aRaceWithoutATimeGoesInAsAllDayOnThePrintedDays() throws {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = try #require(TimeZone(identifier: "Pacific/Auckland"))
        let draft = try #require(event("cup", date: "2027-02-20", end: "2027-02-21").draft(in: calendar))
        #expect(draft.allDay && draft.title == "NASCAR Cup: Race (time TBA)")
        #expect(calendar.component(.day, from: draft.start) == 20)
        #expect(calendar.component(.day, from: draft.end) == 21)
        #expect(draft.notes == "Start time not announced.\nTV: FOX")
    }

    @Test func aTimedRaceNeverGetsAMadeUpLength() throws {
        let open = try #require(event("cup", date: "2027-02-21", startsAt: 5_000_000).draft())
        #expect(!open.allDay && open.start == Date(timeIntervalSince1970: 5000) && open.end == open.start)
        let ended = try #require(event("weathertech", date: "2027-01-30", startsAt: 1000, endsAt: 9000).draft())
        #expect(ended.end == Date(timeIntervalSince1970: 9) && ended.title == "IMSA: Race")
    }

    @Test func theSubscriptionAddressNamesOneSeriesOrNone() throws {
        let server = try #require(RaceServer("http://example.invalid:8899"))
        #expect(server.calendarFileURL("cup").absoluteString
                == "http://example.invalid:8899/api/v1/calendar.ics?series=cup")
        #expect(server.calendarFileURL("all").absoluteString == "http://example.invalid:8899/api/v1/calendar.ics")
    }
}
