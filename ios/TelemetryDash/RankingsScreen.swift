import SwiftUI

// Restart and pit crew rankings for the race on screen.

struct RankingsCard: Codable {
    struct Restart: Codable {
        let rank: Int?
        let restarts, average, total, spot: String
    }
    struct Crew: Codable {
        let rank: Int?
        let average, best, stops, gained: String
    }
    struct Restarts: Codable {
        let laps: [Int]
        let rows: [WithWho<Restart>]
        let notes: [String]
    }
    struct Crews: Codable {
        let rows: [WithWho<Crew>]
        let notes: [String]
    }
    let restarts: Restarts
    let crews: Crews
}

struct RankingsScreen: View {
    let store: RaceStore
    @State private var crews = false

    var body: some View {
        RaceCardScreen(store: store, title: "Rankings", endpoint: "rankings") {
            Picker("Rankings", selection: $crews) {
                Text("Restarts").tag(false)
                Text("Pit crews").tag(true)
            }
            .pickerStyle(.segmented)
        } content: { (card: RankingsCard, stale) in
            if crews {
                if card.crews.rows.isEmpty { NoteLine("No four-tire stops yet.") }
                ForEach(card.crews.rows, id: \.[list: "crew"]) { row in
                    let crew = row.extra
                    DataRow(position: crew.rank.map(String.init) ?? "–", number: row.who.carNumber,
                            name: row.who.name, chase: row.who.highlight, value: crew.average, caption: "avg",
                            stale: stale,
                            spoken: "\(spoken(crew.rank)), car \(row.who.carNumber), \(row.who.name), average "
                                + "\(crew.average), best \(crew.best), \(crew.stops) stops, positions \(crew.gained)",
                            store: store) {
                        RowDetail("Best \(crew.best) · \(crew.stops) stops · Places \(crew.gained)")
                    }
                    .opacity(crew.rank == nil ? 0.6 : 1)
                }
                CardNotes(notes: card.crews.notes)
            } else {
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
    }

    private func spoken(_ rank: Int?) -> String { rank.map { "Position \($0)" } ?? "Not ranked" }
}
