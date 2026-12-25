import SwiftUI

// Pace (with each car's fastest lap) and pit stops, as the server words them.

struct PaceCard: Codable {
    struct Row: Codable, Identifiable, NascarDriver {
        /// Nil for a car left out of the ranking.
        let rank: Int?
        let carNumber, firstName, lastName: String
        let markers: [String]
        let highlight: Bool
        let score, gapPercent: String
        let excluded: String?
        var id: String { carNumber }
    }
    struct Footer: Codable { let notes: [String] }
    let rows: [Row]
    let footer: Footer
}

/// The server's fields for one car in a data view.
struct CarWho: Codable {
    let carNumber, firstName, lastName: String
    let highlight: Bool
    var name: String { "\(firstName) \(lastName)".trimmingCharacters(in: .whitespaces) }
}

/// A row that adds its own fields to the car's.
struct WithWho<Extra: Codable>: Codable {
    let who: CarWho
    let extra: Extra

    init(from decoder: Decoder) throws {
        who = try CarWho(from: decoder)
        extra = try Extra(from: decoder)
    }

    func encode(to encoder: Encoder) throws {
        try who.encode(to: encoder)
        try extra.encode(to: encoder)
    }

    /// A row id per list: the lazy stack mixes rows up when two lists on a screen share car numbers.
    subscript(list list: String) -> String { "\(list) \(who.carNumber)" }
}

struct FastestLaps: Codable {
    struct Lap: Codable {
        let rank: Int
        let speed, lap, time: String
    }
    let rows: [WithWho<Lap>]
    let notes: [String]
}

struct PitRoad: Codable {
    struct Waiting: Codable { let now, entered, gained: String }
    struct Stop: Codable { let lap, kind, flag, box, lane, gained: String }
    struct Crew: Codable {
        let rank: Int
        let average, best, stops: String
    }
    /// Nil unless the race is running.
    let onPitRoad: [WithWho<Waiting>]?
    let latest: [WithWho<Stop>]
    let fourTire, twoTire: [WithWho<Crew>]
    let notes: [String]
}

struct PaceScreen: View {
    let store: RaceStore
    @State private var fastest = false

    var body: some View {
        if fastest {
            RaceCardScreen(store: store, title: "Fastest lap", endpoint: "top-speed") {
                picker
            } content: { (card: FastestLaps, stale) in
                ForEach(card.rows, id: \.who.carNumber) { row in
                    DataRow(position: "\(row.extra.rank)", number: row.who.carNumber, name: row.who.name,
                            chase: row.who.highlight, value: row.extra.speed, caption: "mph", stale: stale,
                            spoken: "Position \(row.extra.rank), car \(row.who.carNumber), \(row.who.name), "
                                + "\(row.extra.speed) miles per hour on lap \(row.extra.lap), \(row.extra.time)",
                            store: store) {
                        RowDetail("Lap \(row.extra.lap) · \(row.extra.time)")
                    }
                }
                CardNotes(notes: card.notes)
            }
        } else {
            RaceCardScreen(store: store, title: "Pace", endpoint: "cards/pace-rankings") {
                picker
            } content: { (card: PaceCard, stale) in
                ForEach(card.rows) { row in
                    DataRow(position: row.rank.map(String.init) ?? "–", number: row.carNumber, name: row.name,
                            chase: row.highlight, value: row.score,
                            caption: row.rank == 1 ? "Best" : row.gapPercent, stale: stale,
                            spoken: "\(row.rank.map { "Position \($0)" } ?? "Not ranked"), car \(row.carNumber), "
                                + "\(row.name), \(row.excluded ?? "pace \(row.score), gap \(row.gapPercent)")",
                            store: store) {
                        if let excluded = row.excluded { RowDetail("Not ranked: \(excluded)") }
                    }
                    .opacity(row.rank == nil ? 0.6 : 1)
                }
                CardNotes(notes: card.footer.notes)
            }
        }
    }

    private var picker: some View {
        Picker("Ranking", selection: $fastest) {
            Text("Pace").tag(false)
            Text("Fastest lap").tag(true)
        }
        .pickerStyle(.segmented)
    }
}

struct PitStopsScreen: View {
    let store: RaceStore
    @State private var averages = false

    var body: some View {
        RaceCardScreen(store: store, title: "Pit stops", endpoint: "pit-road") {
            Picker("Pit stops", selection: $averages) {
                Text("Latest").tag(false)
                Text("Crew averages").tag(true)
            }
            .pickerStyle(.segmented)
        } content: { (card: PitRoad, stale) in
            if averages {
                crews("Four-tire averages", card.fourTire, stale: stale)
                crews("Two-tire averages", card.twoTire, stale: stale)
                CardNotes(notes: card.notes)
            } else {
                // A kept copy can't say who is on pit road now.
                if let waiting = card.onPitRoad, !stale {
                    PageHeading("On pit road now")
                    if waiting.isEmpty { NoteLine("No one on pit road.") }
                    ForEach(waiting, id: \.[list: "waiting"]) { row in
                        DataRow(position: row.extra.now, number: row.who.carNumber, name: row.who.name,
                                chase: row.who.highlight, value: row.extra.gained,
                                spoken: "Car \(row.who.carNumber), \(row.who.name), position \(row.extra.now), "
                                    + "entered in \(row.extra.entered), change \(row.extra.gained)",
                                store: store) {
                            RowDetail("Came in P\(row.extra.entered)")
                        }
                    }
                    PageHeading("Latest stops")
                }
                if card.latest.isEmpty { NoteLine("No stops yet.") }
                ForEach(Array(card.latest.enumerated()), id: \.offset) { _, row in
                    stop(row, stale: stale)
                }
            }
        }
    }

    private func stop(_ row: WithWho<PitRoad.Stop>, stale: Bool) -> some View {
        let stop = row.extra
        let under = stop.flag == "green" ? "green" : "caution"
        return DataRow(number: row.who.carNumber, name: row.who.name, chase: row.who.highlight,
                       value: stop.box, caption: stop.gained, stale: stale,
                       spoken: "Lap \(stop.lap) under \(under), car \(row.who.carNumber), \(row.who.name), "
                           + "\(stop.kind), box \(stop.box), pit road \(stop.lane), positions \(stop.gained)",
                       store: store) {
            HStack(spacing: 5) {
                RoundedRectangle(cornerRadius: 2).fill(StopColor.of(stop.kind)).frame(width: 10, height: 10)
                RowDetail("Lap \(stop.lap) \(under) · \(stop.kind) · lane \(stop.lane)")
            }
        }
    }

    @ViewBuilder private func crews(_ title: String, _ rows: [WithWho<PitRoad.Crew>], stale: Bool) -> some View {
        PageHeading(title)
        if rows.isEmpty { NoteLine("No stops of this kind yet.") }
        ForEach(rows, id: \.[list: title]) { row in
            DataRow(position: "\(row.extra.rank)", number: row.who.carNumber, name: row.who.name,
                    chase: row.who.highlight, value: row.extra.average, caption: "avg", stale: stale,
                    spoken: "Position \(row.extra.rank), car \(row.who.carNumber), \(row.who.name), average "
                        + "\(row.extra.average), best \(row.extra.best), \(row.extra.stops) stops", store: store) {
                RowDetail("Best \(row.extra.best) · \(row.extra.stops) stops")
            }
        }
    }
}

/// The stint bars' colors, matching the web's, for a stop's service too.
enum StopColor {
    static let start = Color(red: 0.29, green: 0.318, blue: 0.376)
    static let four = Color(red: 0.184, green: 0.498, blue: 0.878)
    static let two = Color(red: 0.816, green: 0.478, blue: 0.102)
    static let fuel = Color(red: 0.541, green: 0.361, blue: 0.941)

    /// Either the server's name for a stop ("4 tires") or for a stint's start ("four").
    static func of(_ kind: String) -> Color {
        switch kind {
        case "4 tires", "four": four
        case "2 tires", "two": two
        case "Fuel only", "fuel": fuel
        default: start
        }
    }
}
