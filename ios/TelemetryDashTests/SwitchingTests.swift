import Testing
import Foundation
@testable import TelemetryDash

@MainActor
private final class SilentLink: RadioLink {
    var state = RadioLinkState.playing
    var closed = false
    func close() { closed = true }
}

/// Stage 4: switching between series and sports.
@MainActor
struct SwitchingTests {
    private let defaults = UserDefaults(suiteName: UUID().uuidString)!

    @Test func choosingAutomaticFollowsTheServerWithACarOpen() {
        let store = RaceStore(defaults: defaults)
        store.chooseNascar(.truck)
        store.nascarTimingPath = ["91"]
        store.nascarDriversPath = ["11"]
        store.chooseNascar(nil)
        #expect(store.nascarTimingPath.isEmpty && store.nascarDriversPath.isEmpty)
        store.showHome("cup")
        #expect(store.series == .cup)
    }

    @Test func aSelectionInASecondPaneDoesNotBlockFollowing() {
        let store = RaceStore(defaults: defaults)
        store.sport = .nascar
        // On one pane the car is a page being read.
        store.nascarTimingPath = ["91"]
        store.showHome("craftsman")
        #expect(store.series == .cup)
        store.showsPanes = true
        store.showHome("craftsman")
        #expect(store.series == .truck)
    }

    @Test func theSeriesIsNotAskedForWhileOneIsPicked() async {
        let store = RaceStore(defaults: defaults)
        var asked: [String] = []
        store.request = { _, path, _ in
            asked.append(path)
            throw URLError(.notConnectedToInternet)
        }
        await store.connect(to: "switching-\(UUID().uuidString.lowercased()).local")
        store.chooseNascar(.truck)
        asked = []
        await store.followHome()
        #expect(!asked.contains("home"))
    }

    @Test func theRadioPlaysOnThroughASportSwitchUntilStopped() throws {
        var links: [SilentLink] = []
        let radio = Radio(live: false) { _ in
            links.append(SilentLink())
            return links.last
        }
        let store = RaceStore(defaults: defaults, radioStream: try #require(URL(string: "https://radio.example.com")),
                              radio: radio)
        store.toggleRadio()
        radio.tick()
        store.sport = .nascar
        #expect(radio.phase == .playing && links.count == 1 && !links[0].closed)
        store.sport = .imsa
        #expect(radio.phase == .playing)
        store.sport = .nascar
        radio.stop()
        #expect(links[0].closed && !radio.isOn)
    }
}
