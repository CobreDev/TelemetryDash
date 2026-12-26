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
