import ActivityKit
import Testing
import Foundation
import UIKit
@testable import TelemetryDash

@MainActor
struct OvernightTests {
    private let store = RaceStore(defaults: UserDefaults(suiteName: UUID().uuidString)!)
    private let start = Date(timeIntervalSince1970: 1_800_000_000)

    private func answer(flag: String?, age: Double = 5, heard: Double? = nil, changed: Double? = nil) -> Data {
        let heardAt = (heard.map { "\"flagHeardAt\":\(5_000_000 - $0 * 1000)," } ?? "")
            + (changed.map { "\"feedChangedAt\":\(5_000_000 - $0 * 1000)," } ?? "")
        return Data(#"""
        {"now":5000000,"live":{"event":"E","session":"Race","updatedAt":\#(5_000_000 - age * 1000),\#(heardAt)
        "flag":\#(flag.map { "\"\($0)\"" } ?? "null"),"remaining":"09:42:16","cars":[
        {"number":"31","classId":"GTP","position":2,"classPosition":2,"classGap":"+1.569"},
        {"number":"7","classId":"GTP","position":1,"classPosition":1}]}}
        """#.utf8)
    }

    private func reading(_ red: Bool, heard: Double, session: String = "E · Race") -> RedFlagWatch.Reading {
        .init(red: red, session: session, heard: heard * 1000)
    }

    private func history(_ periods: [(String, Double, Double?)]) throws -> FlagHistory {
        let list = periods.map { flag, from, to in
            "{\"flag\":\"\(flag)\",\"from\":\(from * 1000),\"to\":\(to.map { "\($0 * 1000)" } ?? "null"),\"gapBefore\":false}"
        }.joined(separator: ",")
        return try JSONDecoder().decode(FlagHistory.self, from: Data(
            "{\"now\":9000000,\"live\":{\"event\":\"E\",\"session\":\"Race\",\"periods\":[\(list)]}}".utf8))
    }

    @Test func eachRedFlagRingsOnce() {
        var watch = RedFlagWatch(.init(red: false))
        func rings(_ readings: [Bool?]) -> [Bool] { readings.map { watch.saw($0.map { .init(red: $0) }) } }
        // A lost signal in the middle of one is not a new flag.
        #expect(rings([false, true, true, nil, true, false, true]) == [false, true, false, false, false, false, true])
        // One already out on opening has been seen; one that came out unseen rings.
        watch = RedFlagWatch(.init(red: true))
        #expect(rings([true]) == [false])
        watch = RedFlagWatch(nil)
        #expect(rings([true]) == [true])
    }

    @Test func aSecondRedDuringAGapRings() throws {
        var watch = RedFlagWatch(reading(false, heard: 10))
        func saw(_ next: RedFlagWatch.Reading?) -> Bool { watch.saw(next) }
        func confirm(_ flags: FlagHistory) -> Bool { watch.confirm(flags) }
        #expect(saw(reading(true, heard: 100)))
        #expect(!saw(nil))
        #expect(!saw(reading(true, heard: 900)) && watch.unsure)
        // The history can't be had yet, or is another session's: still to be settled.
        #expect(!confirm(try JSONDecoder().decode(FlagHistory.self, from: Data(#"{"now":1,"live":null}"#.utf8))))
        #expect(!saw(reading(true, heard: 910)) && watch.unsure)
        #expect(confirm(try history([("red", 90, 300), ("green", 300, 800), ("red", 800, nil)])))
        #expect(!watch.unsure && !saw(reading(true, heard: 920)))
    }

    @Test func aSecondRedBetweenTwoCloseAnswersRings() throws {
        var watch = RedFlagWatch(reading(false, heard: 10))
        func saw(_ next: RedFlagWatch.Reading?) -> Bool { watch.saw(next) }
        #expect(saw(reading(true, heard: 100)))
        // One poll missed: the green and the second red both fall within thirty seconds.
        #expect(!saw(reading(true, heard: 125)) && watch.unsure)
        let rang = watch.confirm(try history([("red", 90, 105), ("green", 105, 115), ("red", 115, nil)]))
        #expect(rang && !watch.unsure)
    }

    @Test func aSecondRedRingsWhenIMSAsClockRunsBehind() throws {
        var watch = RedFlagWatch(reading(false, heard: 10))
        func saw(_ next: RedFlagWatch.Reading?) -> Bool { watch.saw(next) }
        #expect(saw(reading(true, heard: 100)))
        #expect(!saw(reading(true, heard: 125)))
        // The green is dated before the red was last heard, but the server heard it afterwards.
        let history = try JSONDecoder().decode(FlagHistory.self, from: Data(#"""
            {"now":9000000,"live":{"event":"E","session":"Race","periods":[
            {"flag":"red","from":40000,"to":95000,"gapBefore":false,"seen":50000},
            {"flag":"green","from":95000,"to":115000,"gapBefore":false,"seen":110000},
            {"flag":"red","from":115000,"to":null,"gapBefore":false,"seen":120000}]}}
            """#.utf8))
        let rang = watch.confirm(history)
        #expect(rang)
    }

    @Test func theSameRedStaysQuietWhenIMSAsClockRunsAhead() throws {
        var watch = RedFlagWatch(reading(false, heard: 10))
        func saw(_ next: RedFlagWatch.Reading?) -> Bool { watch.saw(next) }
        #expect(saw(reading(true, heard: 100)))
        #expect(!saw(reading(true, heard: 110)))
        // The red's own start reads later than when the server first heard it.
        let rang = watch.confirm(try history([("green", 0, 120), ("red", 120, nil)]))
        #expect(!rang)
    }

    @Test func theSameRedStaysQuietAfterABreak() throws {
        var watch = RedFlagWatch(reading(false, heard: 10))
        func saw(_ next: RedFlagWatch.Reading?) -> Bool { watch.saw(next) }
        func confirm(_ flags: FlagHistory) -> Bool { watch.confirm(flags) }
        #expect(saw(reading(true, heard: 100)))
        // A restarted server has a break in its history, or only the red it found on starting.
        for (at, periods) in [(900.0, [("green", 0.0, 90.0), ("red", 90, 100), ("red", 900, nil)]),
                              (2000, [("red", 2000, nil)])] {
            #expect(!saw(nil))
            #expect(!saw(reading(true, heard: at)))
            #expect(!confirm(try history(periods)) && !watch.unsure)
        }
        // A new session's red is a new one.
        #expect(saw(reading(true, heard: 3000, session: "E · Practice")))
    }

    @Test func noSessionSaysNothingAboutTheFlag() throws {
        try store.showLive(answer(flag: "Red", heard: 5), at: start)
        #expect(store.redReading(at: start) == .init(red: true, session: "E · Race", heard: 4_995_000))
        // A server just restarted.
        try store.showLive(Data(#"{"now":5000000,"live":null}"#.utf8), at: start)
        #expect(store.redFlag(at: start) == nil)
    }

    @Test func onlyRecentAnswersSayAnything() throws {
        #expect(store.redFlag(at: start) == nil)
        try store.showLive(answer(flag: "Red", age: 300), at: start)
        // The file standing still under a red still counts.
        #expect(store.redFlag(at: start) == true)
        #expect(store.redFlag(at: start.addingTimeInterval(31)) == nil)
        try store.showLive(answer(flag: "Red", age: 900), at: start)
        #expect(store.redFlag(at: start) == nil)
        try store.showLive(answer(flag: nil), at: start)
        #expect(store.redFlag(at: start) == nil)
        try store.showLive(answer(flag: "Green"), at: start)
        #expect(store.redFlag(at: start) == false)
    }

    @Test func anOldGreenFromADeadFeedIsUnknown() throws {
        // The server answers, but IMSA hasn't changed anything for five minutes.
        try store.showLive(answer(flag: "Green", age: 300), at: start)
        #expect(store.redFlag(at: start) == nil)
    }

    @Test func lockingThePhoneOvernightKeepsTheLookFromWhenItWasOpened() throws {
        try store.showLive(answer(flag: "Green"), at: start)
        store.showsOvernight = true
        store.leftTiming(at: start)
        let opened = store.looks.left
        #expect(opened != nil)
        try store.showLive(answer(flag: "Red"), at: start.addingTimeInterval(3 * 3600))
        store.enteredBackground(at: start.addingTimeInterval(3 * 3600))
        #expect(store.looks.left == opened)
    }

    @Test func aStillLeaderboardAfterARedIsNotUnknownWhileTheClockRuns() throws {
        try store.showLive(answer(flag: "Green", age: 1200, heard: 5, changed: 5), at: start)
        #expect(store.redFlag(at: start) == false)
    }

    @Test func theServersWordOnTheFlagOutranksTheFilesAge() throws {
        // A red still heard rings however long the file has stood, as after a long loss of signal.
        try store.showLive(answer(flag: "Red", age: 3000, heard: 30), at: start)
        #expect(store.redFlag(at: start) == true && store.overnightSession)
        // IMSA out of reach: neither colour can be trusted.
        for flag in ["Red", "Green"] {
            try store.showLive(answer(flag: flag, age: 160, heard: 160), at: start)
            #expect(store.redFlag(at: start) == nil)
        }
        try store.showLive(answer(flag: "Green", age: 5, heard: 5), at: start)
        #expect(store.redFlag(at: start) == false)
        try store.showLive(answer(flag: "Checkered", age: 5), at: start)
        #expect(!store.overnightSession)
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

    @Test func overnightLeavesASaveHoldingTheScreen() {
        let save = SaveAwake()
        ScreenDim.restore()
        #expect(UIApplication.shared.isIdleTimerDisabled)
        save.end()
        #expect(!UIApplication.shared.isIdleTimerDisabled)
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

    @Test func theSirenIsAPlayableFile() {
        #expect(Alarm.siren.count == 44 + 22_050 * 2)
    }
}
