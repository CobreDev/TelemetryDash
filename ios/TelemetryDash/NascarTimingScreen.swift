import SwiftUI

struct NascarTimingScreen: View {
    @Bindable var store: RaceStore
    let openSettings: () -> Void

    private var timing: NascarTiming? { store.nascarTiming[store.series] }

    var body: some View {
        RaceBrowser(title: "Timing", store: store, path: $store.nascarTimingPath,
                    openSettings: openSettings, pageTitle: { RaceData(path: $0)?.title }) { mode, select in
            // The tower is drawn again when the feed turns old; only the header runs each second.
            RedrawnAt(moments: [timing?.staleFrom]) {
            RaceScroll(spacing: 0, margin: 10, remember: store.scrollMemory("timing")) {
                if let status = timing?.status, let order = timing?.order {
                    live(status, order, mode: mode, select: select)
                } else if let results = timing?.results {
                    finished(results, mode: mode, select: select)
                } else if store.server == nil {
                    EmptyPanel(title: "No server", symbol: "network.slash",
                               message: "Add your server in Settings to see NASCAR.")
                } else if let problem = timing?.problem {
                    EmptyPanel(title: "No timing", symbol: "stopwatch", message: problem)
                    dataStrip(mode: mode, select: select)
                } else {
                    ProgressView("Loading…").frame(maxWidth: .infinity)
                }
            }
            .refreshable { await store.loadNascarTiming(store.series) }
            }
        } detail: { selected in
            if let screen = selected.flatMap(RaceData.init(path:)) {
                RaceDataScreen(screen: screen, store: store)
            } else {
                driver(selected)
            }
        }
    }

    @ViewBuilder private func dataStrip(mode: RacePaneLayout.Mode,
                                        select: @escaping (String) -> Void) -> some View {
        if RaceData.offered(timing) {
            RaceDataStrip(open: mode == .single ? nil : store.nascarTimingPath.last, select: select)
                .padding(.vertical, 6)
        }
    }

    // With nothing chosen, the second pane shows the leader.
    @ViewBuilder private func driver(_ selected: String?) -> some View {
        let number = selected ?? timing?.order?.rows.first(where: { $0.position == 1 })?.carNumber
            ?? timing?.results?.rows.first(where: { $0.position == 1 })?.carNumber
        if let row = timing?.order?.rows.first(where: { $0.carNumber == number }) {
            DriverStats(row: row, position: row.position, stats: stats(row), store: store)
        } else if let row = timing?.results?.rows.first(where: { $0.carNumber == number }) {
            DriverStats(row: row, position: row.position, finished: true, stats: [
                ("Started", row.start), ("Laps led", row.led), ("Status", row.status), ("Race pts", row.points)
            ], store: store)
        } else {
            ContentUnavailableView("Choose a driver", systemImage: "person")
        }
    }

    private func stats(_ row: NascarOrder.Row) -> [(String, String)] {
        timing?.order?.mode == "practice"
            ? [("Best lap", row.lastLap), ("To fastest", row.gapToLeader), ("To next", row.interval),
               ("Laps", row.lapsSincePit)]
            : [("Last lap", row.lastLap), ("To leader", row.gapToLeader), ("To next", row.interval),
               ("Laps since pit", row.lapsSincePit), ("10-lap average", row.avgLap)]
    }

    private func isStale(_ status: NascarStatus, at now: Date) -> Bool {
        timing?.isOld == true || (!status.final && timing?.isStale(at: now) == true)
    }

    private func liveHeader(_ status: NascarStatus, at now: Date) -> some View {
        let stale = isStale(status, at: now)
        // A stopped race is old news but not a lost connection, so its flag still shows.
        let lost = stale && timing?.running != false
        let figure = status.figure
        // A kept copy can be days old, so it carries its date.
        // A finished order read back from the phone says so, and when it is from.
        let saved = status.final && timing?.cached == true
        let updated = status.final && !saved ? nil : (timing?.asOf).map { asOf in
            "Updated \(stale ? Stamp.text(asOf, now: now) : asOf.formatted(date: .omitted, time: .standard))"
        }
        let details = (figure == nil ? [status.lapTitle] : status.details) + [updated].compactMap { $0 }
        return ScoreHeader(label: saved || lost ? "" : stale ? "Out of date" : status.final ? "Final" : "Live",
                    title: status.header.raceName,
                    flag: TowerFlag(status.flag), band: saved ? "Saved copy" : lost ? "Out of date" : status.flagTitle, stale: stale,
                    figure: figure?.value,
                    figureLabel: figure.map { stale ? "\($0.label) · last seen" : $0.label },
                    details: details)
    }

    @ViewBuilder private func live(_ status: NascarStatus, _ order: NascarOrder,
                                   mode: RacePaneLayout.Mode, select: @escaping (String) -> Void) -> some View {
        let stale = isStale(status, at: .now)
        let practice = order.mode == "practice"
        TimelineView(.periodic(from: .now, by: 1)) { context in liveHeader(status, at: context.date) }
        dataStrip(mode: mode, select: select)
        if !practice, !status.final { BattlesPanel(store: store) }
        let value = practice ? "To fastest" : "To leader"
        tower(order.rows, list: "live", value: value, rest: "Running order", stale: stale) { line in
            driverRow(line, position: line.row.position, stale: stale, mode: mode, select: select,
                      detail: "\(practice ? "Best" : "Last") \(line.row.lastLap)",
                      value: line.row.gapToLeader, caption: "",
                      spoken: "\(line.row.gapToLeader == "Leader" ? "leader" : "\(value.lowercased()) \(line.row.gapToLeader)"), \(practice ? "best" : "last") lap \(line.row.lastLap)")
        }
    }

    /// How long until the next race, when the schedule has been read.
    @ViewBuilder private var nextRace: some View {
        let weekend = store.nascar[store.series]
        if let schedule = weekend?.schedule, let start = schedule.nextStart() {
            NextRacePanel(race: schedule.raceName, start: start)
        } else if weekend?.schedule == nil, weekend?.answeredNoRace == true {
            NoteLine("No upcoming race")
        }
    }

    @ViewBuilder private func finished(_ results: NascarResults, mode: RacePaneLayout.Mode,
                                       select: @escaping (String) -> Void) -> some View {
        let saved = timing?.cached == true
        let old = saved || timing?.problem != nil
        ScoreHeader(label: "Last race · \(results.date)", title: results.raceName,
                    flag: .checkered, band: saved ? "Saved copy" : old ? "Out of date" : "Final", stale: old,
                    details: [results.venue, results.summary])
        if let timing {
            AgeNote(what: "Results", date: timing.asOf, failed: old, reason: timing.problem, marked: true)
                .padding(.top, 8)
        }
        dataStrip(mode: mode, select: select)
        VStack(spacing: 2) {
            nextRace
            LastWinner(store: store)
        }
        .padding(.top, 8)
        tower(results.rows, list: "results", value: "Race pts", rest: "Results", stale: old) { line in
            driverRow(line, position: line.row.position, stale: old, mode: mode, select: select,
                      detail: line.row.status, value: line.row.points, caption: "Race pts",
                      spoken: "\(line.row.status), \(line.row.points) race points")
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
        .keepsPlace(line.id)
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

struct DriverStats: View {
    let row: any NascarDriver
    /// Where they run or finished. The Drivers list has none.
    var position: Int?
    var finished = false
    var stats: [(String, String)] = []
    /// Adds the driver's season below, on the Drivers tab.
    var season = false
    let store: RaceStore

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @ScaledMetric(relativeTo: .largeTitle) private var artHeight: CGFloat = 88
    @ScaledMetric(relativeTo: .largeTitle) private var positionSize: CGFloat = 80

    var body: some View {
        RaceScroll {
            // Redrawn each second so old figures are marked.
            TimelineView(.periodic(from: .now, by: 1)) { context in
                let timing = store.nascarTiming[store.series]
                let stale = timing.map {
                    $0.isOld || ($0.status?.final == false && $0.isStale(at: context.date))
                } ?? false
                VStack(alignment: .leading, spacing: 14) {
                    if stale, let timing { StaleBanner(detail: Stamp.updated(timing.asOf, now: context.date)) }
                    hero(stale: stale)
                    if let timing {
                        if !stale { AgeNote(what: "Timing", date: timing.asOf) }
                        if !stats.isEmpty {
                            Figures(items: stats.map { (label: $0.0, value: $0.1) }, stale: stale)
                        }
                    }
                }
            }
            if season { DriverSeason(name: "\(row.firstName) \(row.lastName)", store: store) }
        }
    }

    /// The position and the number art straight on the series color, then the name.
    private func hero(stale: Bool) -> some View {
        let pinned = store.nascarPins[store.series]?.contains(row.carNumber) == true
        let large = dynamicTypeSize.isAccessibilitySize
        let layout = large
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(spacing: 12))
        // On a short display the name sits beside the number, leaving room for the figures.
        let outer = verticalSizeClass == .compact && !large
            ? AnyLayout(HStackLayout(spacing: 16))
            : AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
        return outer {
            layout {
                if let position {
                    positionFigure(position, stale: stale && !finished)
                    if !large { Spacer(minLength: 0) }
                }
                art
            }
            VStack(alignment: .leading, spacing: 8) {
                Text(row.name)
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
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .foregroundStyle(.white)
        .background(store.series.color, in: .rect(cornerRadius: 8))
        .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(RacePalette.line) }
    }

    private func positionFigure(_ position: Int, stale: Bool) -> some View {
        let caption = finished ? "Final position" : stale ? "Position · last seen" : "Position"
        let spoken = finished ? "Final position" : stale ? "Last seen position" : "Position"
        return VStack(alignment: .leading, spacing: -6) {
            Text("P\(position)")
                .font(.system(size: min(positionSize, 120), weight: .black).width(.condensed))
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.5)
                .foregroundStyle(stale ? Color.white.opacity(0.6) : .white)
            Text(caption.uppercased())
                .font(.tower(.caption, .heavy))
                .foregroundStyle(Color.white.opacity(0.75))
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(spoken) \(position)")
    }

    /// A thin white edge, so art drawn in any color reads on the dark, green or red hero.
    private var art: some View {
        let height = min(artHeight, 130)
        return NumberArt(number: row.carNumber, store: store, height: height,
                         fallback: .system(size: height * 0.75, weight: .black).width(.condensed))
            .lineLimit(1)
            .minimumScaleFactor(0.5)
            .shadow(color: .white, radius: 0, x: 1.5)
            .shadow(color: .white, radius: 0, x: -1.5)
            .shadow(color: .white, radius: 0, y: 1.5)
            .shadow(color: .white, radius: 0, y: -1.5)
    }
}

struct ChaseList: View {
    let chase: NascarChase
    let checked: Date?
    let failed: Bool
    let store: RaceStore

    var body: some View {
        let shares = PointsBar.shares(chase.rows.map(\.points))
        RaceScroll(spacing: 8, margin: 10) {
            ScoreHeader(label: "", title: chase.title, band: chase.final == true ? "Final" : "Chase", symbol: "trophy.fill", stale: failed) {
                AgeNote(what: "Standings", date: checked, failed: failed)
            }
            VStack(spacing: 2) {
                ForEach(Array(zip(chase.rows, shares)), id: \.0.rank) { row, share in
                    let name = "\(row.firstName) \(row.lastName)"
                    let behind = row.rank == 1 ? chase.first : row.gap
                    StandingRow(position: row.rank, number: row.carNumber, name: name,
                                detail: "\(row.earned) last race", value: row.points, caption: behind, share: share,
                                label: "Position \(row.rank), car \(row.carNumber), \(name), \(row.points) points, "
                                    + "\(row.rank == 1 ? chase.first.lowercased() : "\(row.gap) to leader"), \(row.earned) last race",
                                store: store)
                }
            }
            Text("Bars start just below last place, not at zero.")
                .font(.caption)
                .foregroundStyle(RacePalette.quiet)
        }
    }
}
