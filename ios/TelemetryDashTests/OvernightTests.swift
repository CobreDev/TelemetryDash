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

    @Test func eachRedFlagRingsOnce() {
        var watch = RedFlagWatch(red: false)
        func rings(_ readings: [Bool?]) -> [Bool] { readings.map { watch.saw(red: $0) } }
        // A lost signal in the middle of one is not a new flag.
        #expect(rings([false, true, true, nil, true, false, true]) == [false, true, false, false, false, false, true])
        // One already out on opening has been seen; one that came out unseen rings.
        watch = RedFlagWatch(red: true)
        #expect(rings([true]) == [false])
        watch = RedFlagWatch(red: nil)
        #expect(rings([true]) == [true])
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
