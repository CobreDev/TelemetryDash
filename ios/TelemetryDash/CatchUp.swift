import SwiftUI

// "Catch me up": what changed since the app was last looked at. The standings are compared with
// a copy taken on leaving; the flags in between come from the server, which saw them.

/// The standings of one series as they were at one moment.
struct Look: Codable, Equatable {
    struct Car: Codable, Equatable {
        let number: String
        /// Empty for NASCAR, which has one class.
        var classId = ""
        /// In class for IMSA.
        var position: Int?
        var driver: String?
        var inPit = false
        var stops, driverChanges: Int?
        var changesComplete: Bool?
        /// NASCAR only.
        var lapsSincePit: Int?
    }

    let session: String
    /// When the server's data was current.
    let at: Date
    var lap: Int?
    var flag: String?
    let cars: [Car]

    var leaders: [String: Car] {
        Dictionary(cars.filter { $0.position == 1 }.map { ($0.classId, $0) }, uniquingKeysWith: { first, _ in first })
    }
}

/// The copy to compare with, and the one taken on leaving that may become it.
struct Looks: Codable, Equatable {
    var seen: Look?
    var left: Look?
    var leftAt: Date?

    /// Shorter absences are part of the same look, so a glance doesn't lose what happened in a long break.
    static let away: TimeInterval = 5 * 60

    mutating func leaving(_ now: Look?, at date: Date) {
        // With nothing on screen, or only an older copy kept for no signal, the last one stands.
        guard let now, now.at >= (left ?? seen)?.at ?? .distantPast else { return }
        left = now
        leftAt = date
    }

    mutating func startOver(_ now: Look?) {
        seen = now
        (left, leftAt) = (nil, nil)
    }

    /// Each departure is weighed once, so coming back from Control Center can't use it again.
    mutating func returning(at date: Date) {
        guard let left, let leftAt else { return }
        if seen == nil || date.timeIntervalSince(leftAt) >= Self.away { seen = left }
        (self.left, self.leftAt) = (nil, nil)
    }
}

struct PinnedChange: Equatable, Identifiable {
    let number: String
    let classId: String
    let lines: [String]
    var id: String { number }
}

struct LeaderChange: Equatable, Identifiable {
    let classId: String
    let text: String
    let changed: Bool
    var id: String { classId }
}

enum CatchUp {
    static func pinned(_ then: Look, _ now: Look, pins: Set<String>) -> [PinnedChange] {
        let order = pins.sorted { (Int($0) ?? .max, $0) < (Int($1) ?? .max, $1) }
        return order.compactMap { number in
            let old = then.cars.first { $0.number == number }
            let new = now.cars.first { $0.number == number }
            if old == nil, new == nil { return nil }
            guard let new else {
                return PinnedChange(number: number, classId: old?.classId ?? "", lines: ["No longer in the standings"])
            }
            var lines = [position(old?.position, new.position)]
            if let old, let pit = pits(old, new, laps: laps(then, now)) { lines.append(pit) }
            if new.inPit { lines.append("In the pits now") }
            if let old, let drivers = drivers(old, new) { lines.append(drivers) }
            return PinnedChange(number: number, classId: new.classId, lines: lines)
        }
    }

    private static func laps(_ then: Look, _ now: Look) -> Int? {
        guard let from = then.lap, let to = now.lap else { return nil }
        return to - from
    }

    static func position(_ old: Int?, _ new: Int?) -> String {
        guard let new else { return "Position not given" }
        guard let old else { return "Now P\(new)" }
        if old == new { return "P\(new), as before" }
        let moved = abs(old - new)
        return "P\(old) → P\(new), \(new < old ? "up" : "down") \(moved)"
    }

    private static func pits(_ old: Look.Car, _ new: Look.Car, laps: Int?) -> String? {
        if let before = old.stops, let after = new.stops {
            // A count that went down is a fault in the feed, so nothing is claimed.
            guard after >= before else { return nil }
            let made = after - before
            return made == 0 ? "No pit stop" : "\(made) pit \(made == 1 ? "stop" : "stops")"
        }
        // NASCAR says only how long ago the last stop was.
        guard let laps, laps > 0 else { return nil }
        guard let since = new.lapsSincePit, since < laps else { return "No pit stop" }
        return since == 0 ? "Pitted on this lap" : "Pitted, last \(since) \(since == 1 ? "lap" : "laps") ago"
    }

    private static func drivers(_ old: Look.Car, _ new: Look.Car) -> String? {
        let changes = max(0, (new.driverChanges ?? 0) - (old.driverChanges ?? 0))
        let atLeast = new.changesComplete == false ? "at least " : ""
        let count = changes > 1 ? " (\(atLeast)\(changes) driver changes)" : ""
        guard let after = new.driver else { return nil }
        if let before = old.driver, before != after { return "Driver: \(before) → \(after)\(count)" }
        return changes > 1 ? "\(after) driving again\(count)" : nil
    }

    /// Only the two ends are compared: the lead may also have changed in between.
    static func leaders(_ then: Look, _ now: Look) -> [LeaderChange] {
        let classes = RaceClass.allCases.map(\.rawValue) + [""]
        return classes.compactMap { classId in
            guard let new = now.leaders[classId] else { return nil }
            func named(_ car: Look.Car) -> String { "#\(car.number)" + (car.driver.map { " \($0)" } ?? "") }
            guard let old = then.leaders[classId] else {
                return LeaderChange(classId: classId, text: named(new), changed: false)
            }
            let changed = old.number != new.number
            return LeaderChange(classId: classId,
                                text: changed ? "#\(old.number) → \(named(new))" : "\(named(new)), as before",
                                changed: changed)
        }
    }
}

// MARK: - Flags

/// The flags the server saw in the running IMSA session.
struct FlagHistory: Decodable {
    struct Period: Decodable, Equatable {
        let flag: String
        /// Epoch milliseconds by the server's clock.
        let from: Double
        let to: Double?
        let gapBefore: Bool
    }
    struct Session: Decodable {
        let event, session: String
        let periods: [Period]
    }
    let live: Session?
    let now: Double
}

struct FlagLine: Equatable, Identifiable {
    let id: Int
    let title: String
    let detail: String
}

extension FlagHistory {
    static func title(_ flag: String) -> String {
        switch flag {
        case "green": "Green flag"
        case "yellow": "Caution"
        case "red": "Red flag"
        case "white": "White flag"
        case "checkered": "Checkered flag"
        default: flag
        }
    }

    /// The periods still running or begun after `since`, oldest first, in the phone's clock.
    func lines(since: Date, received: Date) -> (lines: [FlagLine], recordedFrom: Date?) {
        guard let periods = live?.periods else { return ([], nil) }
        func local(_ server: Double) -> Date { received.addingTimeInterval(-(now - server) / 1000) }
        func time(_ date: Date) -> String {
            Calendar.current.isDate(date, inSameDayAs: received)
                ? date.formatted(date: .omitted, time: .shortened) : Stamp.text(date, now: received)
        }
        let lines = periods.enumerated().compactMap { index, period -> FlagLine? in
            let from = local(period.from)
            let to = period.to.map(local)
            // Set when nothing was seen after this one until the next.
            var unseen: Date?
            if let to, index + 1 < periods.count, periods[index + 1].gapBefore {
                let next = local(periods[index + 1].from)
                if next > to { unseen = next }
            }
            if let to, (unseen ?? to) <= since { return nil }
            let atLeast = unseen == nil ? "" : "at least "
            var detail = to.map { "\(time(from)) to \(time($0)) · \(atLeast)\(max(1, Int($0.timeIntervalSince(from) / 60))) min" }
                ?? "since \(time(from))"
            if from <= since { detail += " · was already out" }
            if period.gapBefore { detail += " · may have begun earlier" }
            if let to, let unseen { detail += " · not seen from \(time(to)) to \(time(unseen))" }
            return FlagLine(id: index, title: Self.title(period.flag), detail: detail)
        }
        let first = periods.first.map { local($0.from) }
        return (lines, first.flatMap { $0 > since ? $0 : nil })
    }
}

/// NASCAR's flag changes come with its race control, labelled by lap.
struct NascarFlagHistory: Decodable {
    struct Entry: Decodable {
        let id: String
        let lap: Int
        let lapLabel, kind, flag, text: String
    }
    let entries: [Entry]

    /// Changes after the look, oldest first.
    func lines(since lap: Int, flag: String?) -> [FlagLine] {
        entries.filter { $0.kind == "flag" && ($0.lap > lap || ($0.lap == lap && $0.flag != flag)) }
            .reversed().enumerated()
            .map { FlagLine(id: $0.offset, title: $0.element.text, detail: $0.element.lapLabel) }
    }
}

// MARK: - The store's side

extension RaceStore {
    /// The standings on screen now, or nil when there are none worth comparing with.
    var currentLook: Look? { look(at: series) }

    private func look(at series: Series) -> Look? {
        if series == .imsa {
            guard let session = live?.live, !session.cars.isEmpty else { return nil }
            return Look(session: "\(session.event) · \(session.session)", at: session.updated, flag: session.flag,
                        cars: session.cars.map { car in
                            Look.Car(number: car.number, classId: car.classId, position: car.classPosition,
                                     driver: car.driver, inPit: car.pit?.stint.text == "In pit",
                                     stops: car.pit?.stops, driverChanges: car.pit?.driverChanges,
                                     changesComplete: car.pit?.driverChangesComplete)
                        })
        }
        // Races only: between practice and qualifying, positions mean different things.
        guard let timing = nascarTiming[series], let status = timing.status, let order = timing.order,
              let progress = status.progress, order.mode != "practice" else { return nil }
        return Look(session: status.header.raceName, at: timing.asOf, lap: progress.lap, flag: status.flag,
                    cars: order.rows.map { row in
                        Look.Car(number: row.carNumber, position: row.position, driver: row.name,
                                 lapsSincePit: Int(row.lapsSincePit))
                    })
    }

    var pinnedNumbers: Set<String> { series == .imsa ? favorites : nascarPins[series] ?? [] }

    var looks: Looks {
        get { looks(of: series) }
        set { keep(newValue, of: series) }
    }

    private func looksKey(_ series: Series) -> String { "looks|\(server?.base.absoluteString ?? "")|\(series.rawValue)" }

    private func looks(of series: Series) -> Looks {
        _ = looksRevision
        return defaults.data(forKey: looksKey(series)).flatMap { try? JSONDecoder().decode(Looks.self, from: $0) } ?? Looks()
    }

    private func keep(_ looks: Looks, of series: Series) {
        guard looks != self.looks(of: series), let data = try? JSONEncoder().encode(looks) else { return }
        defaults.set(data, forKey: looksKey(series))
        looksRevision += 1
    }

    private func updateEveryLooks(_ change: (inout Looks, Series) -> Void) {
        for series in Series.allCases {
            var next = looks(of: series)
            change(&next, series)
            keep(next, of: series)
        }
    }

    /// Called as the app is left. Every series that was on screen is kept, not only the last one.
    /// What was only polled in the background since was never seen.
    func leftTiming(at date: Date = .now) {
        let shown = shownSeries.union([series])
        updateEveryLooks { looks, series in
            if shown.contains(series) { looks.leaving(look(at: series), at: date) }
        }
        shownSeries = []
    }

    func backToTiming(at date: Date = .now) {
        updateEveryLooks { looks, _ in looks.returning(at: date) }
    }

    func enteredBackground(at date: Date = .now) {
        leftTiming(at: date)
        // iOS may end a suspended app, so nothing is left waiting to be written.
        SavedCopies.flush()
    }
}

// MARK: - Screen

struct CatchUpScreen: View {
    let store: RaceStore
    @State private var flags: [FlagLine]?
    @State private var recordedFrom: Date?
    @State private var flagProblem: String?
    /// Times started over, so flags are read again even from the same data.
    @State private var restarts = 0
    @Environment(\.scenePhase) private var scenePhase

    private var then: Look? { store.looks.seen }
    private var now: Look? { store.currentLook }

    var body: some View {
        TimelineView(.periodic(from: .now, by: 5)) { context in
            RaceScroll(spacing: 8, margin: 10) {
                // Each is rebuilt on every read.
                content(at: context.date, then: then, now: now)
            }
        }
        .task(id: "\(now == nil) \(recapPath)") {
            // NASCAR's last results are usually held already; only the recap gives IMSA's.
            if now == nil, lastResults == nil { await store.loadCard(recapPath, as: RaceRecap.self, race: nil) }
        }
        .task(id: "\(then?.at.timeIntervalSince1970 ?? 0) \(now?.session ?? "") \(restarts) \(scenePhase != .background)") {
            while scenePhase != .background, !Task.isCancelled {
                await loadFlags()
                try? await Task.sleep(for: .seconds(30))
            }
        }
    }

    @ViewBuilder private func content(at date: Date, then: Look?, now: Look?) -> some View {
        if let then, let now {
            if old(at: date) { StaleBanner(detail: Stamp.updated(now.at, now: date)) }
            if then.session != now.session {
                NoteLine("A new session has started since you last looked.")
                startOver
            } else {
                Text("Since \(Stamp.text(then.at, now: date)) · \(Stamp.age(then.at, now: date))")
                    .font(.tower(.title3, .black))
                    .accessibilityAddTraits(.isHeader)
                PageHeading("Pinned cars")
                let changes = CatchUp.pinned(then, now, pins: store.pinnedNumbers)
                if changes.isEmpty { NoteLine("Pin cars with the star to follow them here.") }
                ForEach(changes) { row($0) }
                flagSection
                PageHeading(store.series == .imsa ? "Class leaders" : "Leader")
                ForEach(CatchUp.leaders(then, now)) { leader in
                    VStack(alignment: .leading, spacing: 1) {
                        if let raceClass = RaceClass(rawValue: leader.classId) {
                            Text(raceClass.title).font(.tower(.caption, .heavy)).foregroundStyle(RacePalette.quiet)
                        }
                        Text(leader.text).font(.tower(.headline, leader.changed ? .black : .semibold))
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.leading, 17)
                    .padding(.trailing, 12)
                    .padding(.vertical, 8)
                    .panel(edge: RaceClass(rawValue: leader.classId)?.color ?? RacePalette.line)
                    .accessibilityElement(children: .combine)
                }
                startOver
            }
        } else {
            EmptyPanel(title: "Nothing to compare yet", symbol: "clock.arrow.circlepath",
                       message: now == nil
                           ? "There are no standings for a race or IMSA session right now."
                           : "This compares with the standings as they were when you last left the app. Leave it for 5 minutes or more, then look again.")
            if now == nil {
                if let nextRace { NoteLine("Next: \(nextRace)") }
                if let lastRace { NoteLine("Last race: \(lastRace)") }
            }
        }
    }

    private var recapPath: String { "series/\(store.series.rawValue)/recap" }

    private var nextRace: String? {
        if store.series == .imsa {
            return store.upcoming().map { "\($0.name), \($0.dates)" }
        }
        guard let schedule = store.nascar[store.series]?.schedule, let start = schedule.nextStart() else { return nil }
        var style = Date.FormatStyle.dateTime.weekday(.abbreviated).month(.abbreviated).day().year()
        style.timeZone = NascarSchedule.zone
        return "\(schedule.raceName), \(start.date.formatted(style))"
    }

    /// From the recap, or else the last results; nil when neither has been read.
    private var lastResults: NascarResults? {
        store.series == .imsa ? nil : store.nascarTiming[store.series]?.results
    }

    private var lastRace: String? {
        if let results = lastResults { return "\(results.raceName), \(results.date)" }
        return store.card(recapPath, as: RaceRecap.self).value.map { "\($0.name), \(RaceDayText.day($0.date))" }
    }

    private var startOver: some View {
        Button("Start over from now", systemImage: "arrow.counterclockwise") {
            var next = store.looks
            next.startOver(now)
            store.looks = next
            (flags, recordedFrom, flagProblem) = (nil, nil, nil)
            restarts += 1
        }
        .frame(minHeight: 44)
    }

    @ViewBuilder private var flagSection: some View {
        PageHeading("Flags")
        if let flagProblem { NoteLine(flagProblem) }
        if let flags {
            if flags.isEmpty { NoteLine(store.series == .imsa ? "No flags recorded in this time." : "No flag changes.") }
            ForEach(flags) { line in
                VStack(alignment: .leading, spacing: 1) {
                    Text(line.title).font(.tower(.headline, .bold))
                    Text(line.detail).font(.tower(.footnote, .medium)).monospacedDigit()
                        .foregroundStyle(RacePalette.quiet)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.leading, 17)
                .padding(.trailing, 12)
                .padding(.vertical, 8)
                .panel(edge: RacePalette.line)
                .accessibilityElement(children: .combine)
            }
            if let recordedFrom {
                NoteLine("Flags before \(Stamp.text(recordedFrom)) weren't recorded.")
            }
        } else if flagProblem == nil {
            ProgressView("Loading flags…")
        }
    }

    private func row(_ change: PinnedChange) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            if let raceClass = RaceClass(rawValue: change.classId) {
                NumberPlate(number: change.number, raceClass: raceClass)
            } else {
                Text("#\(change.number)").font(.tower(.headline, .black))
            }
            ForEach(change.lines, id: \.self) { Text($0).font(.tower(.subheadline, .semibold)) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.leading, 17)
        .padding(.trailing, 12)
        .padding(.vertical, 8)
        .panel(edge: RaceClass(rawValue: change.classId)?.color ?? RacePalette.line)
        .accessibilityElement(children: .combine)
    }

    private func old(at date: Date) -> Bool {
        if store.series == .imsa { return store.live?.live.map { store.isStale($0, at: date) } ?? false }
        return store.nascarTiming[store.series]?.isStale(at: date) ?? false
    }

    private func loadFlags() async {
        guard let server = store.server, let then, let now, then.session == now.session else { return }
        let path = store.series == .imsa
            ? "series/weathertech/flags" : "series/\(store.series.rawValue)/race-control"
        do {
            let (data, status) = try await server.fetch(path)
            guard status == 200 else {
                flagProblem = status == 404 && store.series == .imsa
                    ? "The server needs an update to list flags." : "Flags couldn't be loaded."
                return
            }
            if store.series == .imsa {
                let history = try JSONDecoder().decode(FlagHistory.self, from: data)
                guard history.live.map({ "\($0.event) · \($0.session)" }) == now.session else {
                    flags = nil
                    flagProblem = "The server has no flags for this session."
                    return
                }
                (flags, recordedFrom) = history.lines(since: then.at, received: .now)
            } else {
                flags = try JSONDecoder().decode(NascarFlagHistory.self, from: data)
                    .lines(since: then.lap ?? 0, flag: then.flag)
            }
            flagProblem = nil
        } catch {
            flagProblem = "Flags couldn't be loaded. \(RaceServer.problem(reading: error))"
        }
    }
}
