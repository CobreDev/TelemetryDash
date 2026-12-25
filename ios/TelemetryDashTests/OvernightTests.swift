import Testing
import Foundation
@testable import TelemetryDash

@MainActor
struct OvernightTests {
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
