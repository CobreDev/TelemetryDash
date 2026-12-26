import Testing
import Foundation
@testable import TelemetryDash

/// Stage 3: right numbers on a weak signal.
@Suite(.serialized) @MainActor
struct WeakSignalTests {
    private let defaults = UserDefaults(suiteName: UUID().uuidString)!
    private let start = Date(timeIntervalSince1970: 1_800_000_000)

    /// A store whose server answers nothing until a test says what.
    private func store() -> RaceStore {
        let store = RaceStore(defaults: defaults)
        store.request = { _, _, _ in throw URLError(.notConnectedToInternet) }
        store.sendChoices = { _, _ in throw URLError(.notConnectedToInternet) }
        return store
    }

    private func host() -> String { "weak-\(UUID().uuidString.lowercased()).local" }

    private func answer(flag: String?) -> Data {
        Data(#"""
        {"now":5000000,"live":{"event":"E","session":"Race","updatedAt":4999000,
        "flag":\#(flag.map { "\"\($0)\"" } ?? "null"),"elapsed":"24:00:00","cars":[{"number":"7","classId":"GTP"}]}}
        """#.utf8)
    }

    private func season(_ id: String) -> Data {
        Data(#"""
        {"version":1,"radio":{},"events":[{"id":"\#(id)","name":"X","track":"T","starts":"2027-04-16",
        "ends":"2027-04-17","zone":"America/New_York","url":"https://example.com","sessions":[],"entries":[]}]}
        """#.utf8)
    }

    // P2
    @Test func liveTimingIsAsOldAsTheAskingAndAVeryLateAnswerIsDropped() async throws {
        let store = store()
        let body = answer(flag: "Green")
        var now = start
        var delay = 15.0
        store.clock = { now }
        store.request = { _, path, _ in
            guard path.hasSuffix("/live") else { throw URLError(.notConnectedToInternet) }
            now += delay
            return (body, 200)
        }
        await store.connect(to: host())
        await store.pollLive()
        #expect(store.live?.live?.updated == start.addingTimeInterval(-1))

        let asked = now
        delay = 45
        await store.pollLive()
        #expect(store.live?.live?.updated == start.addingTimeInterval(-1))
        #expect(store.liveChecked != asked && store.liveChecked == start)
    }

    // P10
    @Test func aFlagCarriedOverIsStillThereAfterARelaunch() async throws {
        let server = host()
        let store = store()
        await store.connect(to: server)
        try store.showLive(answer(flag: "Checkered"))
        try store.showLive(answer(flag: nil))
        #expect(store.live?.live?.isFinished == true)
        let relaunched = RaceStore(defaults: defaults)
        #expect(relaunched.live?.live?.isFinished == true)
        #expect(relaunched.live?.live?.elapsed == "24:00:00")
    }

    // Save weekend's first steps
    @Test func aTricklingConnectionStillSavesTheScheduleAndForecast() async throws {
        let store = store()
        let address = host()
        let server = try #require(RaceServer(address))
        defer { try? FileManager.default.removeItem(at: server.folder()) }
        let body = season("x-2027")
        var trickling = false
        var schedule = false
        var forecast = false
        // Once it trickles, only a request without the short limit arrives.
        store.request = { _, path, persistent in
            if trickling && !persistent { throw URLError(.timedOut) }
            if path.hasSuffix("/events") {
                schedule = trickling
                return (body, 200)
            }
            if trickling && path.hasSuffix("/weather") { forecast = true }
            return (Data(), 404)
        }
        await store.connect(to: address)
        let weekend = try #require(store.weekends.first)
        trickling = true
        let saving = Task { await store.save(weekend) }
        for _ in 0..<40 where !(schedule && forecast) {
            try await Task.sleep(for: .milliseconds(100))
        }
        saving.cancel()
        #expect(schedule)
        #expect(forecast)
        await saving.value
    }
}
