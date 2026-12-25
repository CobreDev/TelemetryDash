import SwiftUI

// Race control and penalties, both read by the server from NASCAR's race notes and lap flags.

struct RaceControlLog: Codable {
    struct Entry: Codable, Identifiable {
        struct Stage: Codable {
            struct Scorer: Codable {
                let carNumber, name: String
                let points: Int
            }
            let results: [Scorer]
        }
        let id, lapLabel, kind, flag, text: String
        let stage: Stage?

        /// Car numbers in bold, as on the web.
        var styled: AttributedString {
            var out = AttributedString(text)
            for match in text.matches(of: /#\d+/) {
                if let range = Range(match.range, in: out) { out[range].inlinePresentationIntent = .stronglyEmphasized }
            }
            return out
        }
    }
    let title, cautions: String
    let entries: [Entry]
}

struct PenaltyLog: Codable {
    struct Row: Codable, Identifiable, NascarDriver {
        let id: String
        let lap: Int
        let carNumber, firstName, lastName, penalty, punishment: String
        let punishmentStated: Bool
        var markers: [String] { [] }
    }
    let rows: [Row]
    let notes: [String]
}

struct RaceControlScreen: View {
    let store: RaceStore

    var body: some View {
        RaceCardScreen(store: store, title: "Race control", endpoint: "race-control") {
            EmptyView()
        } content: { (log: RaceControlLog, _) in
            NoteLine(log.cautions)
            if log.entries.isEmpty { NoteLine("No notes yet.") }
            ForEach(log.entries) { entry in
                row(entry)
            }
        }
    }

    private func row(_ entry: RaceControlLog.Entry) -> some View {
        let flagged = entry.kind == "flag" || entry.kind == "stage"
        return VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 6) {
                Text(entry.lapLabel.uppercased())
                    .font(.tower(.caption, .heavy))
                    .monospacedDigit()
                    .foregroundStyle(RacePalette.quiet)
                if entry.kind == "info" {
                    Text("STAT").font(.tower(.caption, .heavy)).foregroundStyle(RacePalette.quiet)
                }
            }
            Text(entry.styled)
                .font(.tower(.body, flagged ? .bold : .regular))
                .fixedSize(horizontal: false, vertical: true)
            if let stage = entry.stage {
                Text(stage.results.map { "#\($0.carNumber) \($0.name) \($0.points)" }.joined(separator: " · "))
                    .font(.tower(.footnote, .medium))
                    .monospacedDigit()
                    .foregroundStyle(RacePalette.quiet)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.leading, 17)
        .padding(.trailing, 12)
        .padding(.vertical, 8)
        // The flag is named in the text too, so the edge's color isn't the only mark.
        .panel(edge: entry.flag == "none" ? RacePalette.line
               : entry.flag == "checkered" ? Color.primary : TowerFlag(entry.flag).fill)
        .accessibilityElement(children: .combine)
    }
}

struct PenaltiesScreen: View {
    let store: RaceStore

    var body: some View {
        RaceCardScreen(store: store, title: "Penalties", endpoint: "penalties") {
            EmptyView()
        } content: { (log: PenaltyLog, stale) in
            if log.rows.isEmpty { NoteLine("No penalties.") }
            ForEach(log.rows) { row in
                DataRow(number: row.carNumber, name: row.name, value: "L\(row.lap)", stale: stale,
                        spoken: "Lap \(row.lap), car \(row.carNumber), \(row.name), \(row.penalty), "
                            + "\(row.punishment)\(row.punishmentStated ? "" : ", standard punishment")",
                        store: store) {
                    Text(row.penalty).font(.tower(.subheadline, .bold))
                    RowDetail(row.punishmentStated ? row.punishment : "\(row.punishment) (standard)")
                }
            }
            CardNotes(notes: log.notes)
        }
    }
}

/// The data screen a Timing path names.
struct RaceDataScreen: View {
    let screen: RaceData
    let store: RaceStore

    var body: some View {
        switch screen {
        case .raceControl: RaceControlScreen(store: store)
        case .penalties: PenaltiesScreen(store: store)
        case .pace: PaceScreen(store: store)
        case .pitStops: PitStopsScreen(store: store)
        case .strategy: StrategyScreen(store: store)
        case .fuel: FuelScreen(store: store)
        case .headToHead: HeadToHeadScreen(store: store)
        case .rankings: RankingsScreen(store: store)
        }
    }
}
