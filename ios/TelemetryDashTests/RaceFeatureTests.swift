import Testing
import Foundation
@testable import TelemetryDash

private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(type, from: Data(json.utf8))
}

struct BattleTests {
    private static let json = #"""
        {"now":1,"within":1,"nascar":{"seriesId":"cup","event":"A 400","updatedAt":1,"paused":null,"battles":[{"classId":"","ahead":{"number":"19","driver":"Chase Briscoe","position":1},"behind":{"number":"11","driver":null,"position":2},"gap":0.214,"text":"0.214s"}]},"imsa":null}
        """#

    @Test func onlyAFreshBoardForTheSeriesOnScreenShows() throws {
        let received = Date(timeIntervalSince1970: 1_000)
        let feed = BattlesFeed(view: try decode(BattlesView.self, Self.json), received: received)
        #expect(feed.board(for: .cup, at: received + 20)?.battles.first?.text == "0.214s")
        // Old news is never the fight "now".
        #expect(feed.board(for: .cup, at: received + 26)?.event == nil)
        #expect(feed.board(for: .truck, at: received)?.event == nil)
        #expect(feed.board(for: .imsa, at: received)?.event == nil)
    }
}
