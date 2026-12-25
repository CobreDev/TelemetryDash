import Foundation
import Testing
@testable import TelemetryDash

@MainActor
struct ScannerTests {
    /// The shape the server promises, with made-up channels.
    private let sent = #"""
    {"updatedAt":"2026-12-25T21:10:00.000Z","revision":3,"removedSinceExport":[{"index":5,"tag":"OLD"}],"channels":[
    {"index":101,"frequency":"461.2000","modulation":"NFM","tag":"RACE CTRL 4","delay":2,"lockout":false,"priority":true,"tone":"DPL 432","car":null},
    {"index":59,"frequency":"451.0250","modulation":"NFM","tag":"#04 CROWD","delay":0,"lockout":false,"priority":false,"tone":null,"car":"04"},
    {"index":51,"frequency":"452.0000","modulation":"NFM","tag":"#4 VETTE","delay":0,"lockout":true,"priority":false,"tone":136.5,"car":"4"},
    {"index":50,"frequency":"453.0000","modulation":"NFM","tag":"#40 WTR","delay":0,"lockout":false,"priority":false,"tone":null,"car":"40"},
    {"index":1,"frequency":"454.0000","modulation":"FM","tag":"#4 SPOTTER","delay":0,"lockout":false,"priority":false,"tone":null,"car":"4"}]}
    """#
    private var list: ScannerList {
        get throws { try JSONDecoder().decode(ScannerList.self, from: Data(sent.utf8)) }
    }

    private func read(_ held: RaceCard<ScannerList>, _ body: String, _ status: Int) async -> RaceCard<ScannerList> {
        await RaceServer.scanner(after: held) { path in
            #expect(path == "scanner")
            return (Data(body.utf8), status)
        }
    }

    @Test func leadingZeroesAreAnotherCar() throws {
        let list = try list
        #expect(list.channels(for: "4").map(\.index) == [1, 51])
        #expect(list.channels(for: "04").map(\.index) == [59])
        #expect(list.channels(for: "004").isEmpty)
        #expect(list.channels(for: "").isEmpty)
    }

    @Test func searchFindsTheCarNumberThenWhatItBeginsThenNames() throws {
        let list = try list
        func found(_ typed: String) -> [Int] { list.matching(typed).map(\.index).sorted() }
        #expect(found("4") == [1, 51])
        #expect(found(" #04 ") == [59])
        #expect(found("0") == [59])
        #expect(found("vette") == [51])
        #expect(found("race") == [101])
        #expect(found("99").isEmpty)
        #expect(found("").count == 5)
    }

    @Test func banksHoldFiftyChannelsInOrder() throws {
        let banks = ScannerList.banks(try list.channels)
        #expect(banks.map(\.number) == [1, 2, 3])
        #expect(banks.map { $0.channels.map(\.index) } == [[1, 50], [51, 59], [101]])
        #expect(banks[1].title == "Bank 2 · channels 51–100")
    }

    @Test func marksTonesAndTheEditDateAreRead() throws {
        let list = try list
        #expect(list.channels.filter(\.priority).map(\.index) == [101])
        #expect(list.channels.filter(\.lockout).map(\.index) == [51])
        #expect(list.channels.map(\.tone) == ["DPL 432", nil, "136.5", nil, nil])
        #expect(list.edited == Date(timeIntervalSince1970: 1_798_233_000))
    }

    @Test func aFailureKeepsTheSavedCopyAndItsAge() async throws {
        let first = await read(RaceCard(), sent, 200)
        #expect(first.value?.channels.count == 5 && first.problem == nil)
        // As it comes back from the phone's storage.
        let saved = try JSONDecoder().decode(RaceCard<ScannerList>.self, from: JSONEncoder().encode(first))
        #expect(saved.value == first.value)

        for (body, status) in [("not found", 404), (#"{"error":"not found"}"#, 404), ("", 500), ("<html>", 200)] {
            let next = await read(saved, body, status)
            #expect(next.value == first.value && next.checked == saved.checked && next.problem != nil)
        }
        let lost = await RaceServer.scanner(after: saved) { _ in throw URLError(.notConnectedToInternet) }
        #expect(lost.value == first.value && lost.checked == saved.checked && lost.problem != nil)
    }

    @Test func noListYetIsAnAnswerButNeverErasesASavedOne() async throws {
        let none = #"{"updatedAt":null,"revision":0,"channels":[],"removedSinceExport":[]}"#
        let empty = await read(RaceCard(), none, 200)
        #expect(empty.value?.channels.isEmpty == true && empty.problem == nil)
        let held = await read(empty, sent, 200)
        let kept = await read(held, none, 200)
        #expect(kept.value?.channels.count == 5 && kept.problem != nil && kept.checked == held.checked)
        // One the owner emptied is their choice.
        let cleared = await read(held, none.replacingOccurrences(of: ":0,", with: ":4,"), 200)
        #expect(cleared.value?.channels.isEmpty == true && cleared.problem == nil)
    }
}
