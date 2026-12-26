import Testing
import Foundation
@testable import TelemetryDash

@MainActor
private final class FakeLink: RadioLink {
    var state = RadioLinkState.waiting
    var closed = false
    func close() { closed = true }
}

@MainActor
private final class Links {
    var all: [FakeLink] = []
    lazy var radio = Radio(live: false) { [unowned self] _ in
        all.append(FakeLink())
        return all[all.count - 1]
    }
    var latest: FakeLink { all[all.count - 1] }
    let url = URL(string: "https://radio.example.com/stream")!

    func tick(_ times: Int = 1) { for _ in 0..<times { radio.tick() } }
    func playing() {
        radio.play(url)
        latest.state = .playing
        tick()
    }
}

@MainActor
struct RadioTests {
    private let links = Links()
    private var radio: Radio { links.radio }

    @Test func aStalledStreamReconnectsWithLongerWaits() {
        links.playing()
        #expect(radio.phase == .playing && radio.note(sessionOn: false) == "No session on now")
        #expect(radio.note(sessionOn: true) == "Live commentary")
        #expect(radio.note(sessionOn: nil) == nil)
        links.latest.state = .waiting
        links.tick(12)
        #expect(radio.phase == .playing)
        links.tick()
        #expect(radio.phase == .waitingToRetry(1) && radio.note(sessionOn: false) == "Reconnecting…")
        #expect(links.all[0].closed && radio.isOn)
        links.tick()
        #expect(links.all.count == 2 && radio.phase == .connecting)
        links.latest.state = .lost
        links.tick()
        #expect(radio.phase == .waitingToRetry(2))
        #expect((0...9).map(Radio.delay) == [1, 2, 4, 8, 15, 30, 30, 30, 30, 30])
    }

    @Test func stopAndPauseEndTheRetries() {
        for end in [radio.stop, radio.pause] {
            links.playing()
            links.latest.state = .lost
            links.tick()
            let made = links.all.count
            end()
            links.tick(60)
            radio.retryNow()
            radio.interruptionEnded(shouldResume: true)
            #expect(!radio.isOn && links.all.count == made && links.latest.closed)
        }
    }

    @Test func aCallPausesAndReturnsOnlyWhenTheSystemSaysSo() {
        links.playing()
        radio.interrupted()
        links.tick(60)
        #expect(links.all.count == 1 && radio.phase == .interrupted)
        radio.interruptionEnded(shouldResume: false)
        #expect(!radio.isOn)
        radio.interruptionEnded(shouldResume: true)
        #expect(radio.phase == .connecting && links.all.count == 2)
    }

    @Test func pullingHeadphonesPausesUntilAskedAgain() {
        links.playing()
        radio.headphonesRemoved()
        links.tick(60)
        radio.interruptionEnded(shouldResume: true)
        #expect(radio.phase == .headphonesRemoved && links.all.count == 1)
        radio.resume()
        #expect(radio.isOn && links.all.count == 2)
    }

    // P9: a locked phone is suspended soon after the sound stops.
    @Test func backgroundTimeIsHeldFromTheFirstStall() {
        links.playing()
        #expect(!radio.holdingTime)
        links.latest.state = .waiting
        links.tick()
        #expect(radio.holdingTime && radio.phase == .playing)
        links.latest.state = .playing
        links.tick()
        #expect(!radio.holdingTime)
    }

    @Test func playAndReturningRetryAtOnceWhileStalled() {
        links.playing()
        // Sound is coming, so neither one drops it.
        radio.resume()
        radio.retryNow()
        #expect(links.all.count == 1)
        for retry in [radio.resume, radio.retryNow] {
            links.latest.state = .waiting
            links.tick(2)
            let made = links.all.count
            retry()
            #expect(links.all.count == made + 1 && radio.phase == .connecting)
            links.latest.state = .playing
            links.tick()
        }
        links.latest.state = .lost
        links.tick()
        let made = links.all.count
        radio.resume()
        #expect(links.all.count == made + 1)
    }

    @Test func playAndReturningLeaveAConnectionStillStartingAlone() {
        links.playing()
        links.latest.state = .lost
        links.tick()
        links.tick()
        #expect(radio.phase == .connecting && links.all.count == 2)
        links.tick(5)
        radio.retryNow()
        radio.resume()
        #expect(links.all.count == 2)
        links.tick(5)
        radio.retryNow()
        #expect(links.all.count == 3)
    }

    @Test func nothingPlaysAfterStop() {
        links.playing()
        radio.stop()
        radio.resume()
        #expect(radio.phase == .stopped && links.all.count == 1)
    }
}
