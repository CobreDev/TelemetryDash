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
        // The old address is tried again five minutes on.
        store.clock = { .now.addingTimeInterval(300) }
        await store.syncAlerts()
        #expect(sent == ["first false"])
        store.retryRetiredAlerts()
        #expect(!store.alertsDue)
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

    // P8: both addresses may be one server, and an "off" it took can lose its reply.
    @Test func aLostReplyToTheOldOffStillLeavesAlertsOn() async throws {
        let (first, second) = (host(), host())
        let store = store()
        var sent: [String] = []
        store.sendChoices = { server, choices in
            let name = server.base.host() ?? ""
            if let choices { sent.append("\(name == first ? "first" : "second") \(choices.enabled)") }
            if choices?.enabled == false { throw URLError(.timedOut) }
            return AlertsAnswer(topic: "same")
        }
        await store.connect(to: first)
        store.alertsOn = true
        await store.syncAlerts()

        sent = []
        await store.connect(to: second)
        await store.syncAlerts()
        #expect(sent.contains("first false"))
        #expect(sent.last == "second true")
    }

    // P8: an old address nothing answers mustn't keep the current server being sent to again.
    @Test func anOldServerThatCannotBeReachedCausesNoResends() async throws {
        let (first, second) = (host(), host())
        let store = store()
        var sent: [String] = []
        store.sendChoices = { server, choices in
            let name = server.base.host() ?? ""
            if name == first, choices?.enabled == false { throw URLError(.cannotFindHost) }
            if let choices { sent.append("\(name == first ? "first" : "second") \(choices.enabled)") }
            return AlertsAnswer(topic: name)
        }
        await store.connect(to: first)
        store.alertsOn = true
        await store.syncAlerts()
        await store.connect(to: second)
        await store.syncAlerts()

        sent = []
        await store.syncAlerts()
        #expect(sent == ["second true"])
        #expect(!store.alertsUnsent)
        store.retryRetiredAlerts()
        #expect(store.alertsDue)
    }

    private func season(_ id: String) -> Data {
        Data(#"""
        {"version":1,"radio":{},"events":[{"id":"\#(id)","name":"X","track":"T","starts":"2027-04-16",
        "ends":"2027-04-17","zone":"America/New_York","url":"https://example.com","sessions":[],"entries":[]}]}
        """#.utf8)
    }

    // P12
    @Test func aChangedOrRemovedGuideChangesItsRosterAtOnce() async throws {
        let store = store()
        let address = host()
        let server = try #require(RaceServer(address))
        defer { try? FileManager.default.removeItem(at: server.folder()) }
        let folder = server.folder().appending(path: "guides/x-2027")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        func roster(_ team: String) throws {
            try JSONEncoder().encode([CarEntry(number: "7", classId: .gtp, team: team, vehicle: "V", drivers: [])])
                .write(to: folder.appending(path: "entries.json"))
        }
        try roster("Old team")
        let body = season("x-2027")
        store.request = { _, path, _ in
            guard path.hasSuffix("/events") else { throw URLError(.notConnectedToInternet) }
            return (body, 200)
        }
        await store.connect(to: address)
        let weekend = try #require(store.weekends.first)
        #expect(weekend.entries.map(\.team) == ["Old team"])

        try roster("New team")
        store.fillRosters()
        #expect(store.weekends.first?.entries.map(\.team) == ["New team"])

        store.removeSaved(weekend)
        #expect(store.weekends.first?.entries.isEmpty == true)
    }

    // S8
    @Test func aPartBoardNamesNoLeaderOrMissingNeighbour() throws {
        #expect(RaceTiming.unbroken([2, 1, 0, 3]))
        #expect(!RaceTiming.unbroken([1, 3]))
        #expect(!RaceTiming.unbroken([2, 3]))
        let part = try JSONDecoder().decode(ImsaBattles.self, from: Data(#"{"behindUnknown":true}"#.utf8))
        #expect(part.noneBehind == "Not known")
        #expect(ImsaBattles.noneAhead(position: 3) == "Not known")
        #expect(ImsaBattles.noneAhead(position: 1) == "Leads the class")
    }

    // P12
    @Test func aRunningCarIsListedInTheClassTheFeedGives() throws {
        let car = try JSONDecoder().decode(LiveFeed.Car.self, from: Data(#"{"number":"7","classId":"GTD"}"#.utf8))
        let roster = [CarEntry(number: "7", classId: .lmp2, team: "T", vehicle: "V", drivers: ["A"], guidePage: 3)]
        let entry = try #require(RaceTiming.entry(for: car, in: roster))
        #expect(entry.classId == .gtd)
        #expect(entry.team == "T" && entry.drivers == ["A"] && entry.guidePage == 3)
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
