import SwiftUI

struct NascarTimingScreen: View {
    @Bindable var store: RaceStore
    let openSettings: () -> Void

    private var timing: NascarTiming? { store.nascarTiming[store.series] }

    var body: some View {
        RaceBrowser(title: "Timing", series: $store.series, path: $store.nascarTimingPath,
                    openSettings: openSettings) { mode, select in
            // Redrawn each second so an old feed is marked old even when nothing new arrives.
            TimelineView(.periodic(from: .now, by: 1)) { context in
            RaceScroll(spacing: 0, margin: 10) {
                if let status = timing?.status, let order = timing?.order {
                    live(status, order, at: context.date, mode: mode, select: select)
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
            }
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

    @ViewBuilder private func live(_ status: NascarStatus, _ order: NascarOrder, at now: Date,
                                   mode: RacePaneLayout.Mode, select: @escaping (String) -> Void) -> some View {
        let stale = timing?.problem != nil || (!status.final && timing?.isStale(at: now) == true)
        // A stopped race is old news but not a lost connection, so its flag still shows.
        let lost = stale && timing?.running != false
        let practice = order.mode == "practice"
        let figure = status.figure
        // A kept copy can be days old, so it carries its date.
        let updated = status.final ? nil : (timing?.checked).map { checked in
            "Updated \((timing?.asOf ?? checked).formatted(date: stale ? .abbreviated : .omitted, time: .standard))"
        }
        let details = (figure == nil ? [status.lapTitle] : status.details) + [updated].compactMap { $0 }
        ScoreHeader(label: stale ? "Last standings" : status.final ? "Final" : "Live", title: status.header.raceName,
                    flag: TowerFlag(status.flag), band: lost ? "Offline or stale" : status.flagTitle, stale: stale,
                    figure: figure?.value,
                    figureLabel: figure.map { stale ? "\($0.label) · last seen" : $0.label },
                    details: details)
        let value = practice ? "To fastest" : "To leader"
        tower(order.rows, list: "live", value: value, rest: "Running order", stale: stale) { line in
            driverRow(line, position: line.row.position, stale: stale, mode: mode, select: select,
                      detail: "\(practice ? "Best" : "Last") \(line.row.lastLap)",
                      value: line.row.gapToLeader, caption: "",
                      spoken: "\(line.row.gapToLeader == "Leader" ? "leader" : "\(value.lowercased()) \(line.row.gapToLeader)"), \(practice ? "best" : "last") lap \(line.row.lastLap)")
        }
    }

    @ViewBuilder private func finished(_ results: NascarResults, mode: RacePaneLayout.Mode,
                                       select: @escaping (String) -> Void) -> some View {
        let old = timing?.problem != nil
        ScoreHeader(label: "Last race · \(results.date)", title: results.raceName,
                    flag: .checkered, band: old ? "Not updated" : "Final", stale: old,
                    details: [results.venue, results.summary])
        if let problem = timing?.problem {
            Label(problem, systemImage: "wifi.slash").font(.subheadline).padding(.top, 8)
        }
        if let timing {
            AgeNote(what: "Results", date: timing.asOf, failed: timing.problem != nil).padding(.top, 8)
        }
        tower(results.rows, list: "results", value: "Points", rest: "Results", stale: old) { line in
            driverRow(line, position: line.row.position, stale: old, mode: mode, select: select,
                      detail: line.row.status, value: line.row.points, caption: "pts",
                      spoken: "\(line.row.status), \(line.row.points) points")
        }
    }

    @ViewBuilder private func tower<Row: NascarDriver>(
        _ rows: [Row], list: String, value: String, rest: String, stale: Bool,
        @ViewBuilder row: @escaping (NascarLine<Row>) -> some View) -> some View {
        let lines = NascarLine.lines(rows, pins: store.nascarPins[store.series] ?? [], series: store.series, list: list)
        if !lines.pinned.isEmpty {
            TowerHeading(title: stale ? "Pinned drivers · last seen" : "Pinned drivers", value: value, symbol: "star.fill")
            ForEach(lines.pinned, content: row)
        }
        TowerHeading(title: stale ? "\(rest) · last seen" : rest, value: value)
        ForEach(lines.rest, content: row)
    }

    private func driverRow<Row: NascarDriver & ChaseMarked>(
        _ line: NascarLine<Row>, position: Int, stale: Bool, mode: RacePaneLayout.Mode,
        select: @escaping (String) -> Void, detail: String, value: String, caption: String,
        spoken: String) -> some View {
        let row = line.row
        let label = [stale ? "Last seen" : nil, "Position \(position)", "car \(row.carNumber)", row.name, spoken,
                     row.highlight ? "in the Chase" : nil].compactMap { $0 }.joined(separator: ", ")
        return TowerRow(position: "\(position)", edge: row.highlight ? TowerFlag.amber : RacePalette.line,
                        leaderFill: position == 1 && !stale ? (TowerFlag.amber, ink: .black) : nil,
                        name: row.name, detail: detail, tag: row.highlight ? "Chase" : nil,
                        value: value, caption: caption, stale: stale, pinned: line.pinned,
                        open: store.nascarTimingPath.last == row.carNumber && mode != .single,
                        label: label, select: { select(row.carNumber) }) {
            ArtPlate(number: row.carNumber, store: store)
        } pin: {
            PinButton(number: row.carNumber, store: store)
        }
    }
}

/// One line of the NASCAR tower. The id names the series and the list as well as the car: the
/// lazy stack reuses a row view by id, so a bare car number left last results' rows standing,
/// out of order, among the live ones.
struct NascarLine<Row: NascarDriver>: Identifiable {
    let id: String
    let row: Row
    let pinned: Bool

    static func lines(_ rows: [Row], pins: Set<String>, series: Series,
                      list: String) -> (pinned: [NascarLine], rest: [NascarLine]) {
        let all = rows.map { row in
            let pinned = pins.contains(row.carNumber)
            return NascarLine(id: "\(series.rawValue)/\(list)/\(pinned ? "pin" : "row")/\(row.carNumber)",
                              row: row, pinned: pinned)
        }
        return (all.filter(\.pinned), all.filter { !$0.pinned })
    }
}

/// NASCAR's number art, with a thin halo so art drawn in the page's own color still reads.
struct ArtPlate: View {
    let number: String
    let store: RaceStore
    @Environment(\.colorScheme) private var colorScheme
    @ScaledMetric(relativeTo: .headline) private var height: CGFloat = 28

    var body: some View {
        let halo = colorScheme == .dark ? Color.white.opacity(0.7) : .black.opacity(0.45)
        NumberArt(number: number, store: store, height: height)
            .minimumScaleFactor(0.6)
            .lineLimit(1)
            .shadow(color: halo, radius: 1)
    }
}

extension NascarStatus {
    /// The header's large figure: laps to go in a race. Practice and qualifying have none.
    var figure: (value: String, label: String)? {
        guard let progress else { return nil }
        if final { return ("\(progress.lap)", "Laps run") }
        return ("\(max(0, progress.totalLaps - progress.lap))", "Laps to go")
    }

    /// Beside the figure: the stage and the lap count.
    var details: [String] {
        guard let progress else { return [] }
        let lap = "Lap \(progress.lap) of \(progress.totalLaps)"
        return progress.stage.map { ["Stage \($0)", lap] } ?? [lap]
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

    @ScaledMetric(relativeTo: .largeTitle) private var artHeight: CGFloat = 96

    var body: some View {
        RaceScroll {
            hero
            if let timing = store.nascarTiming[store.series] {
                AgeNote(what: "Timing", date: timing.asOf, failed: timing.problem != nil)
                if !stats.isEmpty {
                    // Redrawn each second so old figures are marked.
                    TimelineView(.periodic(from: .now, by: 1)) { context in
                        let stale = timing.problem != nil
                            || (timing.status?.final == false && timing.isStale(at: context.date))
                        VStack(alignment: .leading, spacing: 8) {
                            if stale { PageHeading("At last update") }
                            Figures(items: stats.map { (label: $0.0, value: $0.1) }, stale: stale)
                        }
                    }
                }
            }
        }
    }

    private var hero: some View {
        let pinned = store.nascarPins[store.series]?.contains(row.carNumber) == true
        return VStack(alignment: .leading, spacing: 8) {
            Text(title.uppercased())
                .font(.tower(.title2, .black))
                .accessibilityLabel(title)
            NumberArt(number: row.carNumber, store: store, height: artHeight)
                .frame(maxWidth: .infinity)
                .padding(10)
                // Number art is drawn for a light page, and so is the text that stands in for it.
                .background(.white, in: .rect(cornerRadius: 6))
                .foregroundStyle(.black)
                .environment(\.colorScheme, .light)
            Text("#\(row.carNumber) \(row.name)")
                .font(.tower(.title))
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            Button(pinned ? "Unpin driver" : "Pin driver", systemImage: pinned ? "star.fill" : "star") {
                store.toggleNascarPin(row.carNumber)
            }
            .font(.tower(.headline, .bold))
            .buttonStyle(.plain)
            .frame(minHeight: 44)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .foregroundStyle(.white)
        .background(store.series.color, in: .rect(cornerRadius: 8))
        .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(RacePalette.line) }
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
