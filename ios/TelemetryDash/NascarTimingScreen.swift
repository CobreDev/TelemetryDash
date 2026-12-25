import SwiftUI

struct NascarTimingScreen: View {
    @Bindable var store: RaceStore
    let openSettings: () -> Void

    private var timing: NascarTiming? { store.nascarTiming[store.series] }

    var body: some View {
        RaceBrowser(title: "Timing", series: $store.series, path: $store.nascarTimingPath,
                    openSettings: openSettings) { mode, select in
            RaceScroll {
                if let status = timing?.status, let order = timing?.order {
                    live(status, order, mode: mode, select: select)
                } else if let results = timing?.results {
                    finished(results, mode: mode, select: select)
                } else if store.server == nil {
                    ContentUnavailableView("No server", systemImage: "network.slash",
                                           description: Text("Add your server in Settings to see NASCAR."))
                } else if let problem = timing?.problem {
                    ContentUnavailableView("No timing", systemImage: "stopwatch", description: Text(problem))
                } else {
                    ProgressView("Loading…").frame(maxWidth: .infinity)
                }
            }
            .refreshable { await store.loadNascarTiming(store.series) }
        } detail: { number in
            if let row = timing?.order?.rows.first(where: { $0.carNumber == number }) {
                DriverStats(row: row, title: "P\(row.position)", stats: stats(row), store: store)
            } else if let row = timing?.results?.rows.first(where: { $0.carNumber == number }) {
                DriverStats(row: row, title: "Finished P\(row.position)", stats: [
                    ("Started", row.start), ("Laps led", row.led), ("Status", row.status), ("Points", row.points)
                ], store: store)
            } else {
                ContentUnavailableView("Choose a driver", systemImage: "person")
            }
        }
    }

    private func stats(_ row: NascarOrder.Row) -> [(String, String)] {
        timing?.order?.mode == "practice"
            ? [("Best lap", row.lastLap), ("To fastest", row.gapToLeader), ("To next", row.interval),
               ("Laps", row.lapsSincePit)]
            : [("Last lap", row.lastLap), ("To leader", row.gapToLeader), ("To next", row.interval),
               ("Laps since pit", row.lapsSincePit), ("10-lap average", row.avgLap)]
    }

    @ViewBuilder private func live(_ status: NascarStatus, _ order: NascarOrder, mode: RacePaneLayout.Mode,
                                   select: @escaping (String) -> Void) -> some View {
        // Redrawn each second so an old feed is marked old even when nothing new arrives.
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let stale = timing?.problem != nil || (!status.final && timing?.isStale(at: context.date) == true)
            EventHeader(label: stale ? "Last standings" : status.final ? "Final" : "Live",
                        title: status.header.raceName) {
                // A stopped race is old news but not a lost connection, so its flag still shows.
                let lost = stale && timing?.running != false
                Label(lost ? "Offline or stale" : status.flagTitle, systemImage: lost ? "wifi.slash" : "flag.fill")
                    .font(.subheadline.bold())
                Text(status.lapTitle).font(.headline.monospacedDigit())
                if !status.final, let checked = timing?.checked {
                    // A kept copy can be days old, so it carries its date.
                    Text("Updated \((timing?.asOf ?? checked).formatted(date: stale ? .abbreviated : .omitted, time: .standard))")
                        .font(.subheadline.monospacedDigit())
                        .foregroundStyle(RacePalette.quiet)
                }
            }
        }
        pinnedFirst(order.rows, rest: "Running order") { row in
            driverRow(row, position: row.position, detail: "\(row.gapToLeader) · \(row.lastLap)",
                      mode: mode, select: select)
        }
    }

    @ViewBuilder private func finished(_ results: NascarResults, mode: RacePaneLayout.Mode,
                                       select: @escaping (String) -> Void) -> some View {
        EventHeader(label: "Last race · \(results.date)", title: results.raceName) {
            Text(results.venue).foregroundStyle(RacePalette.quiet)
            Text(results.summary).font(.subheadline)
        }
        if let problem = timing?.problem {
            Label(problem, systemImage: "wifi.slash").font(.subheadline)
        }
        if let timing {
            AgeNote(what: "Results", date: timing.asOf, failed: timing.problem != nil)
        }
        pinnedFirst(results.rows, rest: "Results") { row in
            driverRow(row, position: row.position, detail: "\(row.status) · \(row.points) pts",
                      mode: mode, select: select)
        }
    }

    @ViewBuilder private func pinnedFirst<Row: NascarDriver>(
        _ rows: [Row], rest: String, @ViewBuilder row: @escaping (Row) -> some View) -> some View {
        let pins = store.nascarPins[store.series] ?? []
        let pinned = rows.filter { pins.contains($0.carNumber) }
        if !pinned.isEmpty {
            Text("Pinned drivers").font(.headline).accessibilityAddTraits(.isHeader)
            ForEach(pinned, id: \.carNumber, content: row)
            Text(rest).font(.headline).accessibilityAddTraits(.isHeader)
        }
        ForEach(rows.filter { !pins.contains($0.carNumber) }, id: \.carNumber, content: row)
    }

    @ViewBuilder private func driverRow(_ row: some NascarDriver & ChaseMarked, position: Int, detail: String,
                                        mode: RacePaneLayout.Mode,
                                        select: @escaping (String) -> Void) -> some View {
        HStack(spacing: 4) {
            Button {
                select(row.carNumber)
            } label: {
                RaceRow {
                    Text("\(position). #\(row.carNumber) \(row.name)").font(.headline)
                    Text(detail)
                        .font(.subheadline.monospacedDigit())
                        .foregroundStyle(RacePalette.quiet)
                    if row.highlight { ChaseBadge() }
                }
            }
            .buttonStyle(.plain)
            .openRow(store.nascarTimingPath.last == row.carNumber, in: mode)
            PinButton(number: row.carNumber, store: store)
        }
        Divider()
    }
}

/// Rows the server tints for drivers in the Chase.
protocol ChaseMarked {
    var highlight: Bool { get }
}
extension NascarOrder.Row: ChaseMarked {}
extension NascarResults.Row: ChaseMarked {}

struct ChaseBadge: View {
    var body: some View {
        Text("In the Chase").font(.caption.bold()).foregroundStyle(RacePalette.critical)
    }
}

struct DriverStats: View {
    let row: any NascarDriver
    let title: String
    let stats: [(String, String)]
    let store: RaceStore

    var body: some View {
        RaceScroll {
            EventHeader(label: title, title: "#\(row.carNumber) \(row.name)") {
                NumberArt(number: row.carNumber, store: store, height: 56)
                Button(store.nascarPins[store.series]?.contains(row.carNumber) == true ? "Unpin driver" : "Pin driver",
                       systemImage: "star") { store.toggleNascarPin(row.carNumber) }
                    .frame(minHeight: 44)
            }
            if let timing = store.nascarTiming[store.series] {
                AgeNote(what: "Timing", date: timing.asOf, failed: timing.problem != nil)
            }
            ForEach(stats, id: \.0) { label, value in
                LabeledContent(label) { Text(value).font(.headline.monospacedDigit()) }
                    .frame(minHeight: 36)
                Divider()
            }
        }
    }
}

struct ChaseList: View {
    let chase: NascarChase
    let checked: Date?
    let failed: Bool

    var body: some View {
        RaceScroll {
            EventHeader(label: "Chase", title: chase.title) {
                AgeNote(what: "Standings", date: checked, failed: failed)
            }
            ForEach(chase.rows, id: \.rank) { row in
                VStack(alignment: .leading, spacing: 4) {
                    Text("\(row.rank). #\(row.carNumber) \(row.firstName) \(row.lastName)").font(.headline)
                    Text("\(row.points) pts · \(row.rank == 1 ? "Leader" : "\(row.gap) to leader") · \(row.earned) last race")
                        .font(.subheadline.monospacedDigit())
                        .foregroundStyle(RacePalette.quiet)
                }
                .accessibilityElement(children: .combine)
                Divider()
            }
        }
    }
}
