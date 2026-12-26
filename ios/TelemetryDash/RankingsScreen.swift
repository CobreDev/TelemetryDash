import SwiftUI

// Restart rankings for the race on screen.

struct RankingsCard: Codable {
    struct Restart: Codable {
        let rank: Int?
        let restarts, average, total, spot: String
    }
    struct Restarts: Codable {
        let laps: [Int]
        let rows: [WithWho<Restart>]
        let notes: [String]
    }
    let restarts: Restarts
}

struct RankingsScreen: View {
    let store: RaceStore
    var body: some View {
        RaceCardScreen(store: store, title: "Restart rankings", endpoint: "rankings") {
            EmptyView()
        } content: { (card: RankingsCard, stale) in
            if !card.restarts.laps.isEmpty {
                NoteLine("Restarts on lap \(card.restarts.laps.map(String.init).joined(separator: ", "))")
            }
            if card.restarts.rows.isEmpty { NoteLine("No restarts yet.") }
            ForEach(card.restarts.rows, id: \.[list: "restart"]) { row in
                let restart = row.extra
                DataRow(position: restart.rank.map(String.init) ?? "–", number: row.who.carNumber,
                        name: row.who.name, chase: row.who.highlight, value: restart.average,
                        caption: "avg ±", stale: stale,
                        spoken: "\(spoken(restart.rank)), car \(row.who.carNumber), \(row.who.name), "
                            + "average change \(restart.average), total \(restart.total) over "
                            + "\(restart.restarts) restarts, from position \(restart.spot)",
                        store: store) {
                    RowDetail("Total \(restart.total) · \(restart.restarts) restarts · From \(restart.spot)")
                }
                .opacity(restart.rank == nil ? 0.6 : 1)
            }
            CardNotes(notes: card.restarts.notes)
        }
    }

    private func spoken(_ rank: Int?) -> String { rank.map { "Position \($0)" } ?? "Not ranked" }
}
