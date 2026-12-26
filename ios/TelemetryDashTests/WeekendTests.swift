import Testing
import Foundation
import SwiftUI
@testable import TelemetryDash

struct WeekendTests {
    @Test func daytonaCarNumbersKeepLeadingZeroes() throws {
        let archive = try #require(Bundle.main.url(forResource: "daytona-weekend", withExtension: "json"))
        let daytona = try #require(WeekendFixtures.load(daytonaArchive: Data(contentsOf: archive)).first)
        #expect(daytona.entries.count == 60)
        #expect(daytona.cars(matching: "04").map(\.number) == ["04"])
        #expect(daytona.cars(matching: "#4").map(\.number) == ["4"])
        #expect(daytona.cars(matching: "Tommy Milner").map(\.number) == ["4"])
        #expect(daytona.cars(matching: "04", raceClass: .gtdPro).isEmpty)
    }

    @Test func sebringDateUsesTrackTimeWithoutInventingASessionTime() throws {
        let archive = try #require(Bundle.main.url(forResource: "daytona-weekend", withExtension: "json"))
        let sebring = try #require(WeekendFixtures.load(daytonaArchive: Data(contentsOf: archive)).last)
        let session = try #require(sebring.sessions.first)
        #expect(sebring.track == "Sebring International Raceway")
        #expect(sebring.timeZone.identifier == "America/New_York")
        #expect(sebring.timeZone.secondsFromGMT(for: session.date) == -4 * 3600)
        #expect(!session.hasPublishedTime)
        #expect(sebring.entries.isEmpty && sebring.guide == nil)
    }

    @Test func duoLayoutUsesTheActiveHingeAndAvailableWidth() {
        let outer = RacePaneLayout(size: CGSize(width: 390, height: 700), division: nil,
                                   regularWidth: false, accessibilityText: false)
        let tent = RacePaneLayout(size: CGSize(width: 750, height: 380), division: nil,
                                  regularWidth: false, accessibilityText: false)
        let open = RacePaneLayout(size: CGSize(width: 660, height: 900), division: nil,
                                  regularWidth: true, accessibilityText: false)
        let split = RacePaneLayout(size: CGSize(width: 430, height: 600), division: nil,
                                   regularWidth: true, accessibilityText: false)
        let book = RacePaneLayout(size: CGSize(width: 660, height: 900),
                                  division: CGRect(x: 314, y: 0, width: 32, height: 900),
                                  regularWidth: true, accessibilityText: false)
        let tabletop = RacePaneLayout(size: CGSize(width: 900, height: 660),
                                      division: CGRect(x: 0, y: 310, width: 900, height: 36),
                                      regularWidth: true, accessibilityText: false)
        #expect(outer.mode == .single)
        #expect(tent.mode == .single)
        #expect(open.mode == .columns)
        #expect(split.mode == .single)
        #expect(book.mode == .columns && book.firstLength == 314 && book.gap == 32)
        #expect(tabletop.mode == .tabletop && tabletop.firstLength == 310 && tabletop.gap == 36)
    }

    /// The unfolded display held upright keeps a list pane wide enough for a timing row.
    @Test func uprightInnerDisplayKeepsAReadableList() {
        let upright = RacePaneLayout(size: CGSize(width: 669, height: 786), division: nil,
                                     regularWidth: true, accessibilityText: false)
        #expect(upright.mode == .columns && upright.firstLength >= 360)
        #expect(669 - upright.firstLength >= 300)
        let sideways = RacePaneLayout(size: CGSize(width: 867, height: 635), division: nil,
                                      regularWidth: true, accessibilityText: false)
        #expect(sideways.firstLength == 866 * 0.43)
    }

    @Test func aKeyboardWithNoHeightIsNotAKeyboard() {
        #expect(!RacePaneLayout.isKeyboard(CGRect(x: 0, y: 951, width: 669, height: 0)))
        #expect(!RacePaneLayout.isKeyboard(nil))
        #expect(RacePaneLayout.isKeyboard(CGRect(x: 0, y: 600, width: 669, height: 350)))
    }

    @Test @MainActor func aListReturnsToItsRowOnlyWhenItsWidthChanges() async throws {
        var remembered: String?
        var scrolled: [String] = []
        let place = ScrollPlace()
        place.remember = Binding(get: { remembered }, set: { remembered = $0 })
        let settle = { try await Task.sleep(for: .milliseconds(800)) }
        place.resized(to: 382) { scrolled.append($0) }
        try await settle()
        place.saw("row/7")
        try await settle()
        #expect(remembered == "row/7" && scrolled.isEmpty)
        // Back from a detail page: the same width, so the list stays where it is.
        place.resized(to: 382) { scrolled.append($0) }
        try await settle()
        #expect(scrolled.isEmpty)
        // A fold pushes another row to the top, before or after the new width is known.
        place.saw("row/3")
        place.resized(to: 446) { scrolled.append($0) }
        place.saw("row/4")
        try await settle()
        #expect(remembered == "row/7" && scrolled == ["row/7"])
        place.saw(nil)
        try await settle()
        #expect(remembered == nil)
    }

    private func weekends() throws -> [RaceWeekend] {
        let archive = try #require(Bundle.main.url(forResource: "daytona-weekend", withExtension: "json"))
        return try WeekendFixtures.load(daytonaArchive: Data(contentsOf: archive))
    }

    @Test @MainActor func browsingAlwaysShowsAFreshList() throws {
        let daytona = try #require(weekends().first)
        let store = RaceStore(defaults: try #require(UserDefaults(suiteName: UUID().uuidString)))
        store.carsPath = [.car(daytona.entries[0])]
        store.query = "04"
        store.carsClass = .gtd
        store.browse(daytona)
        #expect(store.carsPath.isEmpty && store.query.isEmpty && store.carsClass == nil)
        #expect(store.tab == .cars)
    }

    @Test @MainActor func pinnedCarsSurviveARelaunch() throws {
        let daytona = try #require(weekends().first)
        let defaults = try #require(UserDefaults(suiteName: UUID().uuidString))
        let store = RaceStore(defaults: defaults)
        #expect(store.favorites.isEmpty)
        let car = try #require(daytona.cars(matching: "04").first)
        store.toggleFavorite(car)
        #expect(RaceStore(defaults: defaults).favorites == ["04"])
        store.toggleFavorite(car)
        #expect(RaceStore(defaults: defaults).favorites.isEmpty)
    }

    @Test func listsAreOrdered() throws {
        let daytona = try #require(weekends().first)
        #expect(daytona.entries == daytona.entries.sorted(by: CarEntry.listOrder))
        #expect(daytona.entries.first?.classId == .gtp && daytona.entries.last?.classId == .gtd)
    }

    @Test func unpublishedTimesAreNeverShown() throws {
        let sebring = try #require(weekends().last)
        #expect(sebring.trackDate(try #require(sebring.sessions.first)).hasSuffix("Time TBA"))
    }

    @Test func theSeasonFeedKeepsUnknownTimesAndSkipsUnreadableCars() throws {
        let json = #"""
        {"version":1,"radio":{},"events":[{"id":"x-2027","name":"X","track":"T","starts":"2027-04-16",
        "ends":"2027-04-17","zone":"America/Los_Angeles","url":"https://example.com",
        "sessions":[{"name":"Race","date":"2027-04-17","race":true},
        {"name":"Practice","startsAt":"2027-04-16T09:00:00-07:00"}],
        "entries":[{"number":"04","classId":"LMP2","team":"A","vehicle":"V","drivers":[]},
        {"number":"1","classId":"NEW","team":"B","vehicle":"V","drivers":[]}]}]}
        """#
        let weekend = try #require(Season(feed: Data(json.utf8)).weekends.first)
        #expect(weekend.entries.map(\.number) == ["04"])
        #expect(weekend.sessions.map(\.hasPublishedTime) == [false, true])
        #expect(weekend.trackDate(weekend.sessions[0]).hasSuffix("Time TBA"))
        #expect(weekend.dates.contains("2027"))
    }

    @Test func serverAddressesAreNormalized() {
        #expect(RaceServer("192.168.1.20:8080")?.base.absoluteString == "http://192.168.1.20:8080")
        #expect(RaceServer(" https://dash.example.com/ ")?.base.absoluteString == "https://dash.example.com")
        #expect(RaceServer("dash.example.com")?.base.scheme == "https")
        #expect(RaceServer("tower.local:8080")?.base.scheme == "http")
        #expect(!RaceServer.isSafeID(".."))
        #expect(RaceServer("") == nil)
        #expect(RaceServer("ftp://example.com") == nil)
    }

    @Test @MainActor func theLatestRaceGuideIsTheNewestOneAlreadyRun() async throws {
        let listing = Data(#"""
        [{"id":"daytona-2026","label":"A","cars":["04"],"pdf":true},
         {"id":"road-atlanta-2026","label":"B","cars":["04"],"pdf":true,"raceDate":"2026-10-03","revision":"r1"},
         {"id":"sebring-2027","label":"C","cars":["04"],"pdf":true,"raceDate":"2027-03-20"},
         {"id":"empty","label":"D","cars":[],"pdf":true,"raceDate":"2026-12-01"}]
        """#.utf8)
        let latest = try await GuideDownload.latestRace(before: "2026-12-26", ends: [:]) { _ in (listing, 200) }
        #expect(latest?.event == "road-atlanta-2026")
        #expect(latest?.revision == "r1")
    }

    @Test @MainActor func oldArtStandsInOnlyForTheSameTeam() throws {
        let daytona = try #require(weekends().first)
        let car = try #require(daytona.cars(matching: "04").first)
        let sebring = try #require(weekends().last)
        #expect(GuideAssets.sources(for: car, weekend: sebring, archive: daytona) == ["sebring-2027", "daytona-2026"])
        let other = CarEntry(number: "04", classId: .lmp2, team: "Another team", vehicle: car.vehicle, drivers: [])
        #expect(GuideAssets.sources(for: other, weekend: sebring, archive: daytona) == ["sebring-2027"])
        let newCar = CarEntry(number: "04", classId: .lmp2, team: car.team, vehicle: "V", drivers: [])
        #expect(GuideAssets.sources(for: newCar, weekend: sebring, archive: daytona) == ["sebring-2027"])
    }
}

struct CountdownTests {
    private let zone = TimeZone(identifier: "America/New_York")!

    private func date(_ text: String) throws -> Date { try Date(text, strategy: .iso8601) }

    @Test func aDayWithoutATimeCountsOnlyDays() throws {
        let start = NextStart(name: "Race", date: try date("2027-03-20T12:00:00-04:00"), timed: false, zone: zone)
        #expect(Countdown(to: start, from: try date("2027-03-18T23:00:00-04:00"))?.figure == "2")
        #expect(Countdown(to: start, from: try date("2027-03-20T18:00:00-04:00"))?.label("Race") == "Race")
        #expect(Countdown(to: start, from: try date("2027-03-21T01:00:00-04:00")) == nil)
    }

    @Test func aPublishedTimeCountsDownToIt() throws {
        let start = NextStart(name: "Race", date: try date("2027-01-30T13:40:00-05:00"), timed: true, zone: zone)
        #expect(Countdown(to: start, from: try date("2027-01-20T23:00:00-05:00"))?.figure == "10")
        #expect(Countdown(to: start, from: try date("2027-01-29T13:00:00-05:00"))?.figure == "24h 40m")
        #expect(Countdown(to: start, from: try date("2027-01-30T13:39:30-05:00"))?.label("Race") == "min to Race")
        #expect(Countdown(to: start, from: try date("2027-01-30T13:40:00-05:00")) == nil)
    }

    @Test func theRaceIsCountedToAheadOfEarlierSessions() throws {
        let json = #"""
        {"version":1,"radio":{},"events":[{"id":"x-2027","name":"X","track":"T","starts":"2027-04-16",
        "ends":"2027-04-17","zone":"America/New_York","url":"https://example.com",
        "sessions":[{"name":"Practice","startsAt":"2027-04-16T09:00:00-04:00"},
        {"name":"Race","startsAt":"2027-04-17T12:00:00-04:00","race":true}],"entries":[]}]}
        """#
        let weekend = try #require(Season(feed: Data(json.utf8)).weekends.first)
        #expect(weekend.nextStart(after: try date("2027-04-01T00:00:00-04:00"))?.name == "Race")
        #expect(weekend.nextStart(after: try date("2027-04-17T13:00:00-04:00")) == nil)
        #expect(weekend.days().map(\.sessions.count) == [1, 1])
    }
}
