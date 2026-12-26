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

    // P8
    @Test func anUnsentAlertsOffStaysWithItsServer() async throws {
        let (first, second) = (host(), host())
        let store = store()
        var down: Set<String> = []
        var sent: [String] = []
        store.sendChoices = { server, choices in
            let name = server.base.host() ?? ""
            if down.contains(name) { throw URLError(.notConnectedToInternet) }
            if let choices { sent.append("\(name == first ? "first" : "second") \(choices.enabled)") }
            return AlertsAnswer(topic: name)
        }
        await store.connect(to: first)
        store.alertsOn = true
        await store.syncAlerts()
        down = [first]
        store.alertsOn = false
        await store.syncAlerts()

        sent = []
        await store.connect(to: second)
        await store.syncAlerts()
        #expect(sent.isEmpty)
        down = []
        await store.syncAlerts()
        #expect(sent == ["first false"])
        #expect(!store.alertsPending)
    }

    // P8
    @Test func changingServersTurnsTheOldOneOff() async throws {
        let (first, second) = (host(), host())
        let store = store()
        var sent: [String] = []
        store.sendChoices = { server, choices in
            let name = server.base.host() ?? ""
            if let choices { sent.append("\(name == first ? "first" : "second") \(choices.enabled)") }
            return AlertsAnswer(topic: name)
        }
        await store.connect(to: first)
        store.alertsOn = true
        await store.syncAlerts()

        sent = []
        await store.connect(to: second)
        await store.syncAlerts()
        #expect(sent.filter { $0 == "first false" }.count == 1)
        // The new server has the last word, in case both addresses are one server.
        #expect(sent.last == "second true")

        // Back again: it is turned on again, and the other one off.
        sent = []
        await store.connect(to: first)
        await store.syncAlerts()
        #expect(sent.contains("second false") && sent.last == "first true")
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

    // P4
    @Test func aSlowSaveKeepsWhatTheScreensReadMeanwhile() async throws {
        let server = try #require(RaceServer(host()))
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: root) }
        var polled = false
        let later = Date(timeIntervalSince1970: (Date.now.timeIntervalSince1970 + 100).rounded())
        let fake = FakeServer()
        let saved = try await NascarSaved.save(.cup, from: server, after: NascarWeekend(), in: root, get: { path in
            // The screens read again while the pictures are still coming.
            if path.hasSuffix(".png"), !polled {
                polled = true
                server.keepJSON(NascarTiming(problem: "newer"), at: server.nascarFile(.cup, "timing.json", in: root))
                let weekend = NascarWeekend(problem: "newer", checked: .now, chaseChecked: .now)
                server.keepJSON(weekend, at: server.nascarFile(.cup, "weekend.json", in: root))
                var conditions = TrackConditions()
                conditions.weatherChecked = later
                conditions.watchChecked = later
                server.keep(conditions, .cup, in: root)
            }
            return try await fake.get(path)
        }, progress: { _ in })
        func file<Value: Decodable>(_ name: String) throws -> Value {
            try JSONDecoder().decode(Value.self, from: Data(contentsOf: server.nascarFile(.cup, name, in: root)))
        }
        let timing: NascarTiming = try file("timing.json")
        let weekend: NascarWeekend = try file("weekend.json")
        #expect(timing.problem == "newer" && saved.timing.problem == "newer")
        #expect(weekend.problem == "newer" && saved.weekend.problem == "newer")
        SavedCopies.flush()
        let conditions = try #require(server.keptConditions(.cup, in: root))
        #expect(conditions.weatherChecked == later && conditions.watchChecked == later)
        #expect(saved.conditions.weatherChecked == later && saved.conditions.watchChecked == later)
    }
}
