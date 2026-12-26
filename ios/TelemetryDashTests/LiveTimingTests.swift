import Testing
import Foundation
@testable import TelemetryDash

@MainActor
struct LiveTimingTests {
    private let store = RaceStore(defaults: UserDefaults(suiteName: UUID().uuidString)!)
    private let start = Date(timeIntervalSince1970: 1_800_000_000)

    /// An answer from a server whose clock is nothing like the phone's.
    private func answer(age: Double, flag: String? = "Green", session: String = "Race",
                        cars: Bool = true, live: Bool = true) -> Data {
        let now = 5_000_000.0
        let car = cars ? #"{"number":"7","classId":"GTP"}"# : ""
        let body = live ? #"""
        {"event":"E","session":"\#(session)","updatedAt":\#(now - age * 1000),
        "flag":\#(flag.map { "\"\($0)\"" } ?? "null"),"remaining":"01:00:00","elapsed":"23:00:00","cars":[\#(car)]}
        """# : "null"
        return Data(#"{"live":\#(body),"now":\#(now)}"#.utf8)
    }

    private func stale(_ after: Double) throws -> Bool {
        store.isStale(try #require(store.live?.live), at: start.addingTimeInterval(after))
    }

    @Test func dataIsOldAfterAMinuteByTheServersClock() throws {
        try store.showLive(answer(age: 20), at: start)
        #expect(try !stale(39))
        #expect(try stale(41))
    }

    @Test func oneLostPollChangesNothing() throws {
        try store.showLive(answer(age: 5), at: start)
        store.missedLive()
        #expect(try !stale(10))
        #expect(!store.liveFailed)
        #expect(store.livePollWait(at: start) == 10)
        store.missedLive()
        #expect(store.liveFailed)
        #expect(try !stale(50))
        #expect(try stale(61))
        // Still likely running, so it keeps trying often.
        #expect(store.livePollWait(at: start.addingTimeInterval(1200)) == 10)
    }

    @Test func aFinalResultNeverGetsOldAndOutlastsTheSession() throws {
        try store.showLive(answer(age: 5, flag: "Checkered"), at: start)
        store.missedLive()
        store.missedLive()
        #expect(try !stale(5 * 3600))
        try store.showLive(answer(age: 0, live: false), at: start.addingTimeInterval(4 * 3600))
        #expect(store.live?.live?.isFinished == true)
        // The flag dropped from the same session still reads as over.
        try store.showLive(answer(age: 300, flag: nil), at: start.addingTimeInterval(4 * 3600))
        #expect(store.live?.live?.isFinished == true)
        // The next session takes its place.
        try store.showLive(answer(age: 1, session: "Practice"), at: start.addingTimeInterval(5 * 3600))
        #expect(store.live?.live?.session == "Practice" && store.live?.live?.isFinished == false)
    }

    @Test func aFinalResultLeavesAfterADay() throws {
        try store.showLive(answer(age: 5, flag: "Checkered"), at: start)
        try store.showLive(answer(age: 0, live: false), at: start.addingTimeInterval(25 * 3600))
        #expect(store.live?.live == nil)
    }

    @Test func pollingSlowsWhenNothingIsRunning() throws {
        #expect(store.livePollWait(at: start) == 60)
        try store.showLive(answer(age: 5), at: start)
        #expect(store.livePollWait(at: start) == 10)
        #expect(store.livePollWait(at: start.addingTimeInterval(700)) == 60)
        try store.showLive(answer(age: 5, flag: "Checkered"), at: start)
        #expect(store.livePollWait(at: start) == 60)
    }

    /// The car table stands still under a red flag, while the server keeps hearing the flag.
    private func frozen(table: Double, heard: Double, changed: Double, flag: String = "Red") -> Data {
        let now = 5_000_000.0
        return Data(#"""
        {"now":\#(now),"live":{"event":"E","session":"Race","updatedAt":\#(now - table * 1000),
        "flagHeardAt":\#(now - heard * 1000),"feedChangedAt":\#(now - changed * 1000),
        "flag":"\#(flag)","remaining":"01:00:00","cars":[{"number":"7","classId":"GTP"}]}}
        """#.utf8)
    }

    @Test func aFreshRedFlagIsNotOldBecauseTheTableStandsStill() throws {
        try store.showLive(frozen(table: 900, heard: 5, changed: 20), at: start)
        let snapshot = try #require(RaceSnapshot(store))
        #expect(snapshot.flag == .red && !snapshot.isOld(at: start))
        #expect(snapshot.age(at: start, old: false).hasPrefix("positions from "))
        #expect(store.livePollWait(at: start) == 10)
        let session = try #require(store.live?.live)
        // The header keeps the flag, and the table is still marked old.
        #expect(store.flagFresh(session, at: start) && store.isStale(session, at: start))
        #expect(!store.flagFresh(session, at: start.addingTimeInterval(56)))
    }

    @Test func aFlagNotHeardLatelyIsLastSeen() throws {
        try store.showLive(frozen(table: 900, heard: 5, changed: 700), at: start)
        let snapshot = try #require(RaceSnapshot(store))
        // A widget goes old 90 seconds after the flag was last heard.
        #expect(snapshot.isOld(at: start.addingTimeInterval(86)))
        #expect(snapshot.age(at: start, old: true).hasPrefix("Last seen "))
        // A red is asked about quickly however long nothing has changed.
        #expect(store.livePollWait(at: start) == 10)
    }

    @Test func aDeadFeedUnderGreenIsNotCurrent() throws {
        try store.showLive(frozen(table: 900, heard: 5, changed: 700, flag: "Green"), at: start)
        let session = try #require(store.live?.live)
        #expect(!store.flagFresh(session, at: start) && store.isStale(session, at: start))
        let snapshot = try #require(RaceSnapshot(store))
        #expect(snapshot.isOld(at: start) && snapshot.positionsFrom == nil)
        #expect(store.livePollWait(at: start) == 60)
    }

    @Test func aMovingFeedUnderGreenOutlastsAStandingTable() throws {
        try store.showLive(frozen(table: 90, heard: 5, changed: 20, flag: "Green"), at: start)
        let session = try #require(store.live?.live)
        #expect(store.flagFresh(session, at: start))
        #expect(try #require(RaceSnapshot(store)).asOf == start.addingTimeInterval(-5))
    }
}
