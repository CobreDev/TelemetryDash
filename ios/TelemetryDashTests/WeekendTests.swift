import Testing
import Foundation
@testable import TelemetryDash

struct WeekendTests {
    @Test func daytonaCarNumbersKeepLeadingZeroes() throws {
        let archive = try #require(Bundle.main.url(forResource: "daytona-weekend", withExtension: "json"))
        let daytona = try #require(WeekendFixtures.load(daytonaArchive: Data(contentsOf: archive)).first)
        #expect(daytona.entries.count == 60)
        #expect(daytona.cars(matching: "04").map(\.number) == ["04"])
        #expect(daytona.cars(matching: "#4").map(\.number) == ["4"])
        #expect(daytona.cars(matching: "Tommy Milner").map(\.number) == ["4"])
        #expect(daytona.cars(matching: "04", raceClass: .gtdPro).isEmpty)
    }

    @Test func sebringDateUsesTrackTimeWithoutInventingASessionTime() throws {
        let archive = try #require(Bundle.main.url(forResource: "daytona-weekend", withExtension: "json"))
        let sebring = try #require(WeekendFixtures.load(daytonaArchive: Data(contentsOf: archive)).last)
        let session = try #require(sebring.sessions.first)
        #expect(sebring.track == "Sebring International Raceway")
        #expect(sebring.timeZone.identifier == "America/New_York")
        #expect(sebring.timeZone.secondsFromGMT(for: session.date) == -4 * 3600)
        #expect(!session.hasPublishedTime)
        #expect(sebring.entries.isEmpty && sebring.guide == nil)
    }

    @Test func duoLayoutUsesTheActiveHingeAndAvailableWidth() {
        let outer = RacePaneLayout(size: CGSize(width: 390, height: 700), division: nil,
                                   regularWidth: false, accessibilityText: false)
        let tent = RacePaneLayout(size: CGSize(width: 750, height: 380), division: nil,
                                  regularWidth: false, accessibilityText: false)
        let open = RacePaneLayout(size: CGSize(width: 660, height: 900), division: nil,
                                  regularWidth: true, accessibilityText: false)
        let split = RacePaneLayout(size: CGSize(width: 430, height: 600), division: nil,
                                   regularWidth: true, accessibilityText: false)
        let book = RacePaneLayout(size: CGSize(width: 660, height: 900),
                                  division: CGRect(x: 314, y: 0, width: 32, height: 900),
                                  regularWidth: true, accessibilityText: false)
        let tabletop = RacePaneLayout(size: CGSize(width: 900, height: 660),
                                      division: CGRect(x: 0, y: 310, width: 900, height: 36),
                                      regularWidth: true, accessibilityText: false)
        #expect(outer.mode == .single)
        #expect(tent.mode == .single)
        #expect(open.mode == .columns)
        #expect(split.mode == .single)
        #expect(book.mode == .columns && book.firstLength == 314 && book.gap == 32)
        #expect(tabletop.mode == .tabletop && tabletop.firstLength == 310 && tabletop.gap == 36)
    }
}
