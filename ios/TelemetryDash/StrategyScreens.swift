import SwiftUI

// Strategy (who the cautions helped, and everyone's stints) and the fuel estimate.

struct StrategyCard: Codable {
    struct Stint: Codable {
        /// "start", "four", "two" or "fuel".
        let start: String
        let fromLap, toLap: Int
        var laps: Int { toLap - fromLap + 1 }
        var startTitle: String {
            switch start {
            case "four": "after 4 tires"
            case "two": "after 2 tires"
            case "fuel": "after fuel only"
            default: "from the start"
            }
        }
    }
    struct Row: Codable {
        let position: Int
        let stints: [Stint]
        let stops, laneTotal: String
    }
    let totalLaps, atLap: Int
    let stageEnds: [Int]
    let rows: [WithWho<Row>]
    let notes: [String]
}

struct CautionsCard: Codable {
    struct Reason: Codable { let kind, text: String }
    struct Car: Codable {
        let reasons: [Reason]
        let before, after, change, tires: String
    }
    struct Entry: Codable {
        let lap: Int
        let open: Bool
        let when: String
        let cause: String?
        let stops: String
        let fuel: String?
        let afterLabel: String
        let helped, hurt: [WithWho<Car>]
    }
    let cautions: [Entry]
    let notes: [String]

    /// The one picked, while no newer caution has come out since; else the latest.
    func shown(picked: (lap: Int, latest: Int)?) -> Entry? {
        guard let latest = cautions.first else { return nil }
        guard let picked, picked.latest == latest.lap else { return latest }
        return cautions.first { $0.lap == picked.lap } ?? latest
    }
}

struct FuelCard: Codable {
    struct Row: Codable {
        let position: Int
        let fuel: String
        let fuelValue: Double?
        let lapsLeft, sincePit, reaches, reachesStatus: String
    }
    let rows: [WithWho<Row>]
    let notes: [String]
}

struct StrategyScreen: View {
    let store: RaceStore
    @State private var stints = false
    @State private var picked: (lap: Int, latest: Int)?

    var body: some View {
        if stints {
            RaceCardScreen(store: store, title: "Strategy", endpoint: "strategy", racesOnly: true) {
                picker
            } content: { (card: StrategyCard, stale) in
                // No race length, as an older server says in practice, gives no scale to draw to.
                if card.totalLaps <= 0 {
                    NoteLine("For races only.")
                } else {
                    legend
                    ForEach(card.rows, id: \.who.carNumber) { row in
                        stintRow(row, card: card, stale: stale)
                    }
                    CardNotes(notes: ["Numbers on the bars are laps in the stint."] + card.notes)
                }
            }
        } else {
            RaceCardScreen(store: store, title: "Strategy", endpoint: "cautions") {
                picker
            } content: { (card: CautionsCard, stale) in
                if let entry = card.shown(picked: picked) {
                    PageHeading("Who benefits from this caution")
                    caution(entry, of: card, stale: stale)
                    CardNotes(notes: card.notes)
                } else {
                    NoteLine("No cautions yet.")
                }
            }
        }
    }

    private var picker: some View {
        Picker("Strategy", selection: $stints) {
            Text("Cautions").tag(false)
            Text("Stints").tag(true)
        }
        .pickerStyle(.segmented)
    }

    @ViewBuilder private func caution(_ entry: CautionsCard.Entry, of card: CautionsCard, stale: Bool) -> some View {
        if card.cautions.count > 1, let latest = card.cautions.first {
            Picker("Caution", selection: Binding(get: { entry.lap }, set: { picked = ($0, latest.lap) })) {
                ForEach(card.cautions, id: \.lap) { item in
                    Text(item.lap == latest.lap ? "Latest: lap \(item.lap)" : "Lap \(item.lap)").tag(item.lap)
                }
            }
            .frame(minHeight: 44)
        }
        VStack(alignment: .leading, spacing: 4) {
            Text(stale && entry.open ? "\(entry.when) when last read" : entry.when).font(.tower(.headline, .bold))
            if let cause = entry.cause { Text(cause).font(.subheadline) }
            Text(entry.stops).font(.subheadline)
            if let fuel = entry.fuel { Text(fuel).font(.footnote) }
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.leading, 17)
        .padding(.trailing, 12)
        .padding(.vertical, 10)
        .panel(edge: TowerFlag.amber)
        if entry.helped.isEmpty, entry.hurt.isEmpty { NoteLine("No car clearly gained or lost from it.") }
        // "Now" no longer holds for a kept copy.
        let after = stale && entry.open ? "Last seen" : entry.afterLabel
        cars("Helped", entry.helped, after: after, stale: stale)
        cars("Caught out", entry.hurt, after: after, stale: stale)
    }

    @ViewBuilder private func cars(_ title: String, _ rows: [WithWho<CautionsCard.Car>], after: String,
                                   stale: Bool) -> some View {
        if !rows.isEmpty { PageHeading(title) }
        ForEach(rows, id: \.[list: title]) { row in
            let car = row.extra
            DataRow(number: row.who.carNumber, name: row.who.name, chase: row.who.highlight,
                    value: car.change, stale: stale,
                    spoken: "Car \(row.who.carNumber), \(row.who.name), "
                        + car.reasons.map(\.text).joined(separator: ", ")
                        + ", position \(car.before) before, \(car.after) \(after.lowercased()), tires \(car.tires)",
                    store: store) {
                ForEach(car.reasons, id: \.kind) { Text($0.text).font(.tower(.subheadline, .semibold)) }
                RowDetail("Before P\(car.before) · \(after) P\(car.after) · Tires \(car.tires)")
            }
        }
    }

    private var legend: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) { legendItems }
            VStack(alignment: .leading, spacing: 4) { legendItems }
        }
    }

    @ViewBuilder private var legendItems: some View {
        ForEach([("Start", "start"), ("4 tires", "four"), ("2 tires", "two"), ("Fuel only", "fuel")], id: \.1) { item in
            HStack(spacing: 4) {
                RoundedRectangle(cornerRadius: 2).fill(StopColor.of(item.1)).frame(width: 12, height: 12)
                Text(item.0).font(.tower(.footnote, .medium))
            }
        }
    }

    private func stintRow(_ row: WithWho<StrategyCard.Row>, card: StrategyCard, stale: Bool) -> some View {
        let history = row.extra.stints.map { "laps \($0.fromLap) to \($0.toLap) \($0.startTitle)" }
        return DataRow(position: "\(row.extra.position)", number: row.who.carNumber, name: row.who.name,
                       chase: row.who.highlight, stale: stale,
                       spoken: "Position \(row.extra.position), car \(row.who.carNumber), \(row.who.name), "
                           + "stops \(row.extra.stops), lane time \(row.extra.laneTotal), "
                           + history.joined(separator: ", "),
                       store: store) {
            StintStrip(stints: row.extra.stints, totalLaps: card.totalLaps, atLap: card.atLap,
                       stageEnds: card.stageEnds)
            RowDetail("Stops \(row.extra.stops) · Lane \(row.extra.laneTotal)")
        }
    }
}

/// One car's race as stints, drawn to the race's length, with stage notches and the current lap.
private struct StintStrip: View {
    let stints: [StrategyCard.Stint]
    let totalLaps, atLap: Int
    let stageEnds: [Int]

    var body: some View {
        GeometryReader { geometry in
            let lap = geometry.size.width / Double(max(1, totalLaps))
            ZStack(alignment: .leading) {
                RacePalette.line.opacity(0.4)
                ForEach(stints, id: \.fromLap) { stint in
                    let width = max(1, lap * Double(stint.laps) - 2)
                    StopColor.of(stint.start)
                        .overlay {
                            if width >= 18 {
                                Text("\(stint.laps)").font(.system(size: 10, weight: .bold)).monospacedDigit()
                                    .foregroundStyle(.white)
                            }
                        }
                        .frame(width: width)
                        .offset(x: lap * Double(stint.fromLap - 1))
                }
                ForEach(stageEnds, id: \.self) { end in
                    Color.primary.frame(width: 1).offset(x: lap * Double(end))
                }
                if atLap < totalLaps {
                    TowerFlag.red.fill.frame(width: 2).offset(x: lap * Double(atLap))
                }
            }
        }
        .frame(height: 16)
        .accessibilityHidden(true)
    }
}

struct FuelScreen: View {
    let store: RaceStore

    var body: some View {
        RaceCardScreen(store: store, title: "Fuel", endpoint: "fuel", racesOnly: true) {
            EmptyView()
        } content: { (card: FuelCard, stale) in
            ForEach(card.rows, id: \.who.carNumber) { row in
                let fuel = row.extra
                DataRow(position: "\(fuel.position)", number: row.who.carNumber, name: row.who.name,
                        chase: row.who.highlight, value: fuel.fuel, caption: "\(fuel.lapsLeft) laps", stale: stale,
                        spoken: "Position \(fuel.position), car \(row.who.carNumber), \(row.who.name), "
                            + "estimated fuel \(fuel.fuel), \(fuel.lapsLeft) laps left, reaches \(fuel.reaches), "
                            + "\(fuel.sincePit) laps since pit",
                        store: store) {
                    ProgressView(value: min(1, max(0, fuel.fuelValue ?? 0)))
                        .tint(stale ? RacePalette.quiet : .primary)
                    Text(fuel.reaches)
                        .font(.tower(.subheadline, .bold))
                        .foregroundStyle(fuel.reachesStatus == "bad" ? RacePalette.critical
                                         : fuel.reachesStatus == "none" ? RacePalette.quiet : .primary)
                    RowDetail("Since pit \(fuel.sincePit)")
                }
            }
            CardNotes(notes: card.notes)
        }
    }
}
