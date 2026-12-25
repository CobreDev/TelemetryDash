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

struct RaceDayTests {
    static let preview = #"""
        {"seriesId":"weathertech","name":"Rolex 24 at Daytona","venue":"Daytona","location":null,"date":"2027-01-30","startsAt":null,"facts":[{"label":"Length","value":"24 hours"}],"sessions":[{"name":"Race","date":"2027-01-30","startsAt":1801420800000,"watch":null}],"groups":[{"title":"Class winners in 2026","classId":"","rows":[{"label":"2026","number":"7","name":"Penske","value":"GTP"}]}],"notes":[]}
        """#
    static let recap = #"""
        {"seriesId":"cup","name":"A 400","venue":"Phoenix","date":"2026-11-08","official":false,"facts":[],"groups":[{"title":"Order at the last lap","classId":"","rows":[{"label":"1","number":"19","name":"Chase Briscoe","value":""}]}],"notes":["n"]}
        """#

    @Test func previewAndRecapDecode() throws {
        #expect(try decode(RacePreview.self, Self.preview).sessions.first?.watch == nil)
        #expect(try !decode(RaceRecap.self, Self.recap).official)
        #expect(RaceDayText.start("2027-01-30", nil).hasSuffix("Time TBA"))
        #expect(RaceDayText.start("2027-01-30", 1_801_420_800_000).hasSuffix("ET"))
    }

    @Test @MainActor func noRaceIsAnAnswerAndALostServerKeepsTheOldOneMarked() async throws {
        let read = await RaceServer.card("p", after: RaceCard<RaceRecap>(), race: nil) { _ in
            (Data(Self.recap.utf8), 200)
        }
        #expect(!read.isKept(at: .now))
        #expect(read.isKept(at: .now + 700))
        let lost = await RaceServer.card("p", after: read, race: nil) { _ in throw URLError(.timedOut) }
        #expect(lost.value?.name == "A 400" && lost.isKept(at: .now))
        let none = await RaceServer.card("p", after: read, race: nil) { _ in
            (Data(#"{"error":"no finished race yet","code":"no-race"}"#.utf8), 404)
        }
        #expect(none.value == nil && none.none == "No finished race yet.")
    }
}
