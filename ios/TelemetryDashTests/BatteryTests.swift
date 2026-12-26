import Testing
import Foundation
import UIKit
@testable import TelemetryDash

/// Stage 4: what the phone asks for when there is nothing to get, or nobody is looking.
@MainActor
struct BatteryTests {
    private let defaults = UserDefaults(suiteName: UUID().uuidString)!
    private let start = Date(timeIntervalSince1970: 1_800_000_000)

    private func host() -> String { "battery-\(UUID().uuidString.lowercased()).local" }

    private func store() -> RaceStore {
        let store = RaceStore(defaults: defaults)
        store.request = { _, _, _ in throw URLError(.notConnectedToInternet) }
        store.sendChoices = { _, _ in throw URLError(.notConnectedToInternet) }
        return store
    }

    @Test func battlesAskLessOftenWhileNothingAnswers() async {
        let store = store()
        await store.connect(to: host())
        #expect(await store.loadBattles() == 10)
        #expect(await store.loadBattles() == 60)
        #expect(await store.loadBattles() == 60)
        store.request = { _, _, _ in (Data(#"{"within":1,"nascar":null,"imsa":null}"#.utf8), 200) }
        #expect(await store.loadBattles() == 60)
        // One lost answer after a good one is asked again soon.
        store.request = { _, _, _ in throw URLError(.timedOut) }
        #expect(await store.loadBattles() == 10)
    }

    @Test func theRadiosBackgroundPollWaitsAsTheScreenWould() throws {
        let radio = Radio(live: false) { _ in nil }
        let store = RaceStore(defaults: defaults, radio: radio)
        radio.play(try #require(URL(string: "https://radio.example.com")))
        let surfaces = Surfaces(read: { nil }, write: { _ in })
        // No session: once a minute.
        #expect(surfaces.due(store, at: start))
        #expect(!surfaces.due(store, at: start.addingTimeInterval(10)))
        #expect(surfaces.due(store, at: start.addingTimeInterval(60)))
    }

    @Test func theLockedRadioAsksLessAfterAMinuteWithNoSignal() throws {
        let radio = Radio(live: false) { _ in nil }
        let store = RaceStore(defaults: defaults, radio: radio)
        radio.play(try #require(URL(string: "https://radio.example.com")))
        try store.showLive(Data(#"""
        {"now":1800000000000,"live":{"event":"E","session":"Race","updatedAt":1799999999000,"flag":"Green",
        "cars":[{"number":"7","classId":"GTP"}]}}
        """#.utf8), at: start)
        let surfaces = Surfaces(read: { nil }, write: { _ in })
        for _ in 1...3 { store.missedLive() }
        #expect(surfaces.due(store, at: start))
        #expect(surfaces.due(store, at: start.addingTimeInterval(10)))
        for _ in 1...4 { store.missedLive() }
        #expect(!surfaces.due(store, at: start.addingTimeInterval(20)))
        #expect(surfaces.due(store, at: start.addingTimeInterval(40)))
    }

    @Test func theLockedRadioKeepsImsaOnTheLockScreenFromANascarTab() throws {
        let radio = Radio(live: false) { _ in nil }
        let store = RaceStore(defaults: defaults, radio: radio)
        radio.play(try #require(URL(string: "https://radio.example.com")))
        try store.showLive(Data(#"""
        {"now":5000000,"live":{"event":"E","session":"Race","updatedAt":4999000,"flag":"Red",
        "cars":[{"number":"7","classId":"GTP"}]}}
        """#.utf8))
        store.series = .cup
        var shown: RaceSnapshot?
        let surfaces = Surfaces(read: { nil }, write: { shown = $0 })
        #expect(surfaces.due(store, at: start))
        surfaces.update(store, background: true)
        #expect(shown?.series == "IMSA" && shown?.flag == .red)
    }

    @Test func alertsTurnedOffWhileAnOldAddressFailsStillReachTheServer() async {
        let (first, second) = (host(), host())
        let store = store()
        var last: Bool?
        var turnOff = true
        store.sendChoices = { server, choices in
            if server.base.host() == first, choices?.enabled == false {
                if turnOff {
                    turnOff = false
                    store.alertsOn = false
                }
                throw URLError(.cannotFindHost)
            }
            if let choices { last = choices.enabled }
            return AlertsAnswer(topic: "t")
        }
        await store.connect(to: first)
        store.alertsOn = true
        await store.syncAlerts()
        await store.connect(to: second)
        await store.syncAlerts()
        await store.syncAlerts()
        #expect(!turnOff)
        #expect(last == false)
    }

    @Test func aRetiredAddressIsTriedEveryFiveMinutesAndOnReturn() async {
        let (first, second) = (host(), host())
        let store = store()
        var now = start
        store.clock = { now }
        var old = 0, current = 0
        store.sendChoices = { server, choices in
            if server.base.host() == first, choices?.enabled == false {
                old += 1
                throw URLError(.cannotFindHost)
            }
            current += 1
            return AlertsAnswer(topic: "t")
        }
        await store.connect(to: first)
        store.alertsOn = true
        await store.syncAlerts()
        await store.connect(to: second)
        await store.syncAlerts()
        #expect(old == 1)

        now += 20
        #expect(!store.alertsDue)
        await store.syncAlerts()
        #expect(old == 1)
        // A change still goes out at once.
        current = 0
        store.alertKinds = [.red]
        await store.syncAlerts()
        #expect(current > 0 && old == 1)

        now += 300
        #expect(store.alertsDue)
        await store.syncAlerts()
        #expect(old == 2)
        store.retryRetiredAlerts()
        #expect(store.alertsDue)
        await store.syncAlerts()
        #expect(old == 3)
        store.retryRetiredAlerts()
        // Still waiting to be told.
        #expect(store.alertsDue)
    }

    @Test func anotherServerStartsTheBattlesQuickRetryAfresh() async {
        let store = store()
        await store.connect(to: host())
        _ = await store.loadBattles()
        _ = await store.loadBattles()
        await store.connect(to: host())
        #expect(await store.loadBattles() == 10)
    }

    @Test func theImageCachesHaveALimit() {
        #expect(LiveryThumbnail.cache.totalCostLimit > 0)
        #expect(RadarTiles.held.totalCostLimit > 0)
    }
}
