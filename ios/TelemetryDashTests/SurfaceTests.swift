import ActivityKit
import Testing
import Foundation
@testable import TelemetryDash

@MainActor
struct SurfaceTests {
    private let store = RaceStore(defaults: UserDefaults(suiteName: UUID().uuidString)!)
    private let start = Date(timeIntervalSince1970: 1_800_000_000)

    private func answer(flag: String?, age: Double = 5) -> Data {
        Data(#"""
        {"now":5000000,"live":{"event":"E","session":"Race","updatedAt":\#(5_000_000 - age * 1000),
        "flag":\#(flag.map { "\"\($0)\"" } ?? "null"),"remaining":"09:42:16","cars":[
        {"number":"31","classId":"GTP","position":2,"classPosition":2,"classGap":"+1.569"},
        {"number":"7","classId":"GTP","position":1,"classPosition":1}]}}
        """#.utf8)
    }

    @Test func aFinalNascarResultSaysWhichDayItIsFrom() throws {
        func status(_ extra: String) throws -> NascarStatus {
            try JSONDecoder().decode(NascarStatus.self, from: Data(#"""
            {"header":{"raceName":"R","venue":"V"},"statusLines":[],"flag":"checkered","final":true\#(extra)}
            """#.utf8))
        }
        let day = start.formatted(Date.FormatStyle(timeZone: .gmt).month(.abbreviated).day())
        let sent = start.formatted(.iso8601.year().month().day())
        #expect(try RaceSnapshot.finalLabel(status(#","raceDate":"\#(sent)""#), nil) == "Race · \(day)")
        // An older server.
        #expect(try RaceSnapshot.finalLabel(status(""), nil) == "Race · date unknown")
    }

    @Test func onlyAnEarlyRemovalIsASwipe() {
        let began = start.addingTimeInterval(-3600)
        #expect(Surfaces.swiped(.dismissed, started: began, at: start))
        #expect(!Surfaces.swiped(.ended, started: began, at: start))
        // Cleared away after iOS's own time limit, while the app wasn't looking.
        #expect(!Surfaces.swiped(.dismissed, started: began, at: began.addingTimeInterval(9 * 3600)))
        #expect(!Surfaces.swiped(.dismissed, started: nil, at: start))
    }

    @Test func theSnapshotHoldsPinnedCarsAndGoesOld() throws {
        store.favorites = ["31"]
        try store.showLive(answer(flag: "Green"), at: start)
        let snapshot = try #require(RaceSnapshot(store))
        #expect(snapshot.flag == .green && snapshot.left == "9h 42m left")
        #expect(snapshot.cars == [.init(number: "31", place: "P2 GTP", gap: "+1.569")])
        #expect(snapshot.asOf == start.addingTimeInterval(-5))
        #expect(!snapshot.isOld(at: start.addingTimeInterval(80)))
        #expect(snapshot.isOld(at: start.addingTimeInterval(86)))
        var newer = snapshot
        newer.asOf += 10
        #expect(!newer.differs(from: snapshot))
        newer.flag = .red
        #expect(newer.differs(from: snapshot))
        try store.showLive(answer(flag: "Checkered"), at: start)
        let final = try #require(RaceSnapshot(store))
        #expect(final.left == nil && !final.isOld(at: start.addingTimeInterval(86_400)))
        let day = start.addingTimeInterval(-5).formatted(.dateTime.month(.abbreviated).day())
        #expect(final.age(at: start, old: false) == "Final · Race · \(day)")
    }

    /// What the widgets hold, in place of the app group's file.
    private final class Widgets { var shown: RaceSnapshot? }

    private func surfaces(_ widgets: Widgets) -> Surfaces {
        Surfaces(read: { widgets.shown }, write: { widgets.shown = $0 })
    }

    /// A store on its own server, holding what it last sent for NASCAR's Cup and Truck series.
    private func store(cup: NascarTiming? = nil, truck: NascarTiming? = nil) throws -> RaceStore {
        let address = "http://\(UUID().uuidString.lowercased()).local"
        let server = try #require(RaceServer(address))
        if let cup { server.keep(cup, .cup, "timing.json") }
        if let truck { server.keep(truck, .truck, "timing.json") }
        SavedCopies.flush()
        let defaults = try #require(UserDefaults(suiteName: UUID().uuidString))
        defaults.set(address, forKey: "serverAddress")
        return RaceStore(defaults: defaults)
    }

    private func oldResults() throws -> NascarTiming {
        NascarTiming(results: try JSONDecoder().decode(NascarResults.self, from: Data(#"""
        {"raceName":"Finale","venue":"V","date":"Nov 8","summary":"","rows":[]}
        """#.utf8)))
    }

    @Test func peekingAtNascarLeavesARunningImsaRaceOnTheWidgets() throws {
        let store = try store(cup: oldResults(), truck: NascarTiming(problem: "No results"))
        let widgets = Widgets(), surfaces = surfaces(widgets)
        try store.showLive(answer(flag: "Green"), at: .now)
        surfaces.update(store)
        #expect(widgets.shown?.series == "IMSA")
        // Old results, then a series with nothing at all.
        store.series = .cup
        surfaces.update(store)
        #expect(widgets.shown?.series == "IMSA")
        store.series = .truck
        surfaces.update(store)
        #expect(widgets.shown?.series == "IMSA")
    }

    @Test func aSeriesWithNoTimingClearsAFinishedRace() throws {
        let store = try store(truck: NascarTiming(problem: "No results"))
        let widgets = Widgets(), surfaces = surfaces(widgets)
        try store.showLive(answer(flag: "Checkered"), at: .now)
        surfaces.update(store)
        #expect(widgets.shown?.finished == true)
        store.series = .truck
        surfaces.update(store)
        #expect(widgets.shown == nil)
    }

    @Test func onlyItsOwnSessionEndsAnActivity() throws {
        try store.showLive(answer(flag: "Green"), at: .now)
        let running = try #require(RaceSnapshot(store))
        try store.showLive(answer(flag: "Checkered"), at: .now)
        let own = try #require(RaceSnapshot(store))
        #expect(own.sameSession(as: running) && own.replaces(running, at: .now))
        var other = own
        other.series = "NASCAR Cup"
        #expect(!other.sameSession(as: running) && !other.replaces(running, at: .now))
        // A live race on screen takes over, and another server's does whatever it is.
        other.finished = false
        other.asOf = .now
        #expect(other.replaces(running, at: .now))
        other.finished = true
        other.server = "http://elsewhere.local"
        #expect(other.replaces(running, at: .now))
        // A race nobody has heard from in hours gives way.
        other.server = running.server
        #expect(other.replaces(running, at: .now.addingTimeInterval(RaceSnapshot.runningFor)))
    }

    @Test func resultsEndAPracticeActivityButNotARunningRace() throws {
        let store = try store(cup: oldResults())
        store.series = .cup
        let results = try #require(RaceSnapshot(store))
        #expect(results.finished)
        // Between a practice ending and its race, all there is to show is last week's results.
        var practice = results
        practice.session = "This week|practice"
        practice.finished = false
        practice.asOf -= 600
        #expect(results.ends(practice, at: .now))
        // Last week's results during a dropout don't end this week's race.
        var race = practice
        race.session = "This week|race"
        #expect(!results.ends(race, at: .now))
        #expect(!results.replaces(race, at: .now) && results.replaces(practice, at: .now))
        // Nor does anything end another series', another server's, or newer timing.
        var imsa = practice
        imsa.series = "IMSA"
        imsa.session = "E|Practice 1"
        #expect(!results.ends(imsa, at: .now))
        var elsewhere = practice
        elsewhere.server = "http://elsewhere.local"
        #expect(!results.ends(elsewhere, at: .now))
        var newer = practice
        newer.asOf = results.asOf + 60
        #expect(!results.ends(newer, at: .now))
        // IMSA's session names, where a qualifying's finish can follow a practice that was missed.
        var qualifying = results
        qualifying.series = "IMSA"
        qualifying.session = "E|Qualifying"
        imsa.asOf = qualifying.asOf - 600
        #expect(qualifying.ends(imsa, at: .now))
        imsa.session = "E|WeatherTech Championship - Race"
        #expect(!qualifying.ends(imsa, at: .now))
    }

    @Test func anOldCardSaysWhenItsPlacesAreFromToo() throws {
        try store.showLive(answer(flag: "Red"), at: start)
        var held = try #require(RaceSnapshot(store))
        held.positionsFrom = start.addingTimeInterval(-38 * 60)
        let places = held.positionsFrom!.formatted(date: .omitted, time: .shortened)
        let text = held.age(at: start, old: true)
        #expect(text.hasPrefix("Last seen \(held.time(at: start))") && text.hasSuffix("positions \(places)"))
        #expect(held.placesTime(at: start) == places)
    }

    @Test func anotherServersRaceIsClearedBeforeTheNewOneAnswers() throws {
        try store.showLive(answer(flag: "Green"), at: .now)
        var held = try #require(RaceSnapshot(store))
        #expect(!held.isCleared(server: nil, series: "IMSA", answered: false, at: .now))
        held.server = "http://elsewhere.local"
        #expect(held.isCleared(server: nil, series: "IMSA", answered: false, at: .now))
    }

    @Test func anActivityFromAnotherServerIsEnded() throws {
        try store.showLive(answer(flag: "Green"), at: .now)
        var held = try #require(RaceSnapshot(store))
        #expect(!Surfaces.lingers(held, server: held.server))
        held.server = "http://elsewhere.local"
        #expect(Surfaces.lingers(held, server: nil))
    }

    @Test func theAppGroupComesFromTheSignersProfile() {
        let profile = Data("""
        \u{1}signature<?xml version="1.0" encoding="UTF-8"?>
        <plist version="1.0"><dict><key>Entitlements</key><dict>
        <key>com.apple.security.application-groups</key>
        <array><string>group.signer.2</string><string>group.signer.1</string></array>
        </dict></dict></plist>trailer
        """.utf8)
        #expect(AppGroup.candidates(profile: profile, built: "group.own")
                == ["group.signer.1", "group.signer.2", "group.own"])
        #expect(AppGroup.candidates(profile: nil, built: "group.own") == ["group.own"])
    }
}
