import SwiftUI

struct RaceSchedule: View {
    let weekends: [RaceWeekend]
    @Bindable var store: RaceStore
    let openSettings: () -> Void

    var body: some View {
        RaceBrowser(title: "Schedule", store: store, path: $store.schedulePath, openSettings: openSettings) { mode, select in
            RaceScroll(spacing: 10, margin: 10, remember: store.scrollMemory("schedule")) {
                let next = store.upcoming()
                if let next {
                    Button {
                        select(next.id)
                    } label: {
                        WeekendHeader(weekend: next, next: true)
                            .accessibilityElement(children: .combine)
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(store.schedulePath.last == next.id && mode != .single ? .isSelected : [])
                } else {
                    EmptyPanel(title: "No upcoming race", symbol: "calendar")
                }
                if store.server != nil {
                    RaceWeekStrip(path: store.schedulePath, mode: mode, select: select)
                }
                CalendarRow(store: store, path: store.schedulePath, mode: mode, select: select)
                ConditionsRows(store: store, path: store.schedulePath, mode: mode, select: select)
                PageHeading("Season")
                SeasonAge(what: "Schedule", store: store)
                VStack(spacing: 0) {
                    ForEach(weekends) { weekend in
                        if let year = SeasonYear.heading(weekend, in: weekends) { PageHeading(year) }
                        SeasonRow(weekend: weekend, next: weekend.id == next?.id,
                                  first: weekend.id == weekends.first?.id, last: weekend.id == weekends.last?.id,
                                  open: store.schedulePath.last == weekend.id && mode != .single) {
                            select(weekend.id)
                        }
                        .keepsPlace(weekend.id)
                    }
                }
            }
            .refreshable {
                await store.refresh()
                await store.loadConditions(.imsa, forced: true)
            }
        } detail: { selected in
            if selected == "weather" {
                WeatherScreen(store: store)
            } else if selected == "watch" {
                WatchScreen(store: store)
            } else if selected == "calendar" {
                CalendarScreen(store: store)
            } else if let selected, RaceWeekDetail.handles(selected) {
                RaceWeekDetail(path: selected, store: store)
            } else if let weekend = weekends.first(where: { $0.id == selected ?? store.upcoming()?.id }) {
                // With nothing chosen, the second pane shows the next weekend.
                WeekendDetail(weekend: weekend, store: store) { store.browse(weekend) }
            } else {
                ContentUnavailableView("Choose a weekend", systemImage: "calendar")
            }
        }
    }
}

/// A weekend's scoreboard: how long until it starts, or that it is over.
struct WeekendHeader: View {
    let weekend: RaceWeekend
    var label = ""
    /// The server can't be reached, so this is from the last calendar read.
    var offline = false
    /// This is the season's next event, not just one still to come.
    var next = false

    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { context in
            let start = weekend.nextStart(after: context.date)
            let countdown = start.flatMap { Countdown(to: $0, from: context.date) }
            let over = weekend.ends <= context.date
            ScoreHeader(label: label, title: weekend.name, flag: over ? .checkered : .none,
                        band: offline ? "Can't reach your server"
                            : over ? "Final" : countdown == nil ? "Race weekend" : next ? "Next event" : "Upcoming",
                        symbol: "calendar", stale: offline,
                        figure: countdown?.figure,
                        figureLabel: start.flatMap { countdown?.label($0.name) },
                        details: [weekend.dates, weekend.track])
        }
    }
}

/// The year above the first weekend of each.
enum SeasonYear {
    static func heading(_ weekend: RaceWeekend, in weekends: [RaceWeekend]) -> String? {
        func year(_ weekend: RaceWeekend) -> String {
            var style = Date.FormatStyle.dateTime.year()
            style.timeZone = weekend.timeZone
            return weekend.starts.formatted(style)
        }
        // In date order, so the first of its year is the one that gets the heading.
        return weekends.first { year($0) == year(weekend) }?.id == weekend.id ? year(weekend) : nil
    }
}

/// One weekend on the season's timeline.
private struct SeasonRow: View {
    @Environment(\.shownSeries) private var shown
    let weekend: RaceWeekend
    let next: Bool
    let first: Bool
    let last: Bool
    let open: Bool
    let select: () -> Void
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @ScaledMetric(relativeTo: .title2) private var dateWidth: CGFloat = 46

    var body: some View {
        let past = weekend.ends <= .now
        let large = dynamicTypeSize.isAccessibilitySize
        let layout = large
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 10))
        Button(action: select) {
            layout {
                date
                    .frame(width: large ? nil : dateWidth, alignment: .leading)
                if !large {
                    // The season's line, with a dot for this weekend.
                    VStack(spacing: 0) {
                        Rectangle().fill(first ? .clear : RacePalette.line).frame(width: 2)
                        Circle()
                            .fill(next ? shown.accent : past ? RacePalette.quiet : RacePalette.background)
                            .strokeBorder(next ? shown.accent : RacePalette.quiet, lineWidth: 2)
                            .frame(width: next ? 14 : 10, height: next ? 14 : 10)
                        Rectangle().fill(last ? .clear : RacePalette.line).frame(width: 2)
                    }
                    .frame(width: 14)
                }
                VStack(alignment: .leading, spacing: 2) {
                    if next || past {
                        Text(next ? "NEXT" : "FINAL")
                            .font(.tower(.caption, .heavy))
                            .foregroundStyle(next ? shown.accent : RacePalette.quiet)
                    }
                    Text(weekend.name)
                        .font(.tower(next ? .title3 : .headline, next ? .black : .bold))
                        .foregroundStyle(past ? RacePalette.quiet : .primary)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(weekend.dates).font(.tower(.footnote, .medium)).foregroundStyle(RacePalette.quiet)
                }
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, alignment: .leading)
                if !large {
                    Image(systemName: "chevron.forward").font(.caption.bold())
                        .foregroundStyle(RacePalette.quiet)
                }
            }
            .padding(.horizontal, 10)
            .padding(.top, large ? 14 : 0)
            .frame(minHeight: 56)
            .fixedSize(horizontal: false, vertical: true)
            .background(open ? RacePalette.line.opacity(0.5) : .clear, in: .rect(cornerRadius: 6))
            .contentShape(Rectangle())
            .accessibilityElement(children: .ignore)
            .accessibilityLabel([next ? "Next" : past ? "Final" : nil, weekend.name, weekend.dates]
                .compactMap { $0 }.joined(separator: ", "))
            .accessibilityAddTraits(.isButton)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(open ? .isSelected : [])
    }

    private var date: some View {
        var month = Date.FormatStyle.dateTime.month(.abbreviated)
        var day = Date.FormatStyle.dateTime.day()
        month.timeZone = weekend.timeZone
        day.timeZone = weekend.timeZone
        // Side by side at large text, so the date reads as the heading of the row below it.
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 6))
            : AnyLayout(VStackLayout(alignment: .leading, spacing: -3))
        return layout {
            Text(weekend.starts.formatted(month).uppercased())
                .font(.tower(.caption, .heavy))
                .foregroundStyle(RacePalette.quiet)
            Text(weekend.starts.formatted(day)).font(.tower(.title2, .black)).monospacedDigit()
        }
    }
}

struct WeekendDetail: View {
    @Environment(\.shownSeries) private var shown
    let weekend: RaceWeekend
    let store: RaceStore
    var label = ""
    var offline = false
    let browse: () -> Void

    var body: some View {
        let conditions = store.conditions[.imsa]
        let coverage = conditions?.watch?.events.first { $0.eventId == weekend.id }
        RaceScroll(spacing: 8, margin: 10) {
            WeekendHeader(weekend: weekend, label: label, offline: offline,
                          next: weekend.id == store.upcoming()?.id)

            Button(action: browse) {
                Label("Browse cars", systemImage: "car")
                    .font(.tower(.headline, .bold))
                    .frame(minHeight: 36)
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .tint(shown.accent)

            SeasonAge(what: "Schedule", store: store)
            saving

            PageHeading("On track")
            if let problem = store.reminderProblem {
                Text(problem).font(.subheadline)
            }
            if weekend.sessions.isEmpty {
                Text("Session times TBA").foregroundStyle(RacePalette.quiet)
            }
            ForEach(weekend.days(), id: \.day) { day in
                Text(day.day.uppercased())
                    .font(.tower(.footnote, .heavy))
                    .foregroundStyle(RacePalette.quiet)
                    .accessibilityAddTraits(.isHeader)
                    .padding(.top, 4)
                VStack(spacing: 2) {
                    ForEach(day.sessions) { session in
                        row(session, watch: coverage?.watch(for: session.name,
                                                            at: session.hasPublishedTime ? session.date : nil))
                    }
                }
            }
            // Pre-race and broadcast windows are on Where to watch; this dates the TV lines above.
            if coverage != nil {
                AgeNote(what: "TV listings", date: conditions?.watchChecked, failed: conditions?.watchFailed == true)
            }
            Link(destination: weekend.source) {
                Label(weekend.sourceTitle, systemImage: "arrow.up.right")
            }
            .frame(minHeight: 44)
        }
    }

    private func row(_ session: RaceSession, watch: String?) -> some View {
        let time = weekend.trackTime(session)
        let state = weekend.ends <= .now ? "Finished" : nil
        let spoken = [session.name, state, weekend.trackDate(session), watch.map { "TV: \($0)" }]
            .compactMap { $0 }.joined(separator: ", ")
        return SessionRow(time: time.time, zone: time.zone, name: session.name, state: state, watch: watch,
                          race: session.isRace, spoken: spoken) {
            if session.hasPublishedTime, session.date.timeIntervalSinceNow > 15 * 60 {
                ReminderButton(name: session.name, on: store.reminders.contains("\(weekend.id)/\(session.id)")) {
                    Task { await store.toggleReminder(session, in: weekend) }
                }
            }
        }
    }

    @ViewBuilder private var saving: some View {
        PageHeading("For no signal")
        VStack(alignment: .leading, spacing: 4) {
            if store.server == nil {
                Text("Add your server in Settings to save for no signal.")
                    .font(.subheadline)
                    .foregroundStyle(RacePalette.quiet)
                    .padding(.vertical, 8)
            } else if let downloading = store.downloading, downloading.weekend == weekend.id {
                ProgressView("Saving…", value: downloading.progress)
                    .padding(.vertical, 8)
            } else {
                if let saved = store.saved(weekend) {
                    Text("Saved \(Stamp.text(saved.savedAt)): schedule, entry list, "
                         + "\(saved.pictures) pictures\(saved.hasPDF ? " and the PDF" : "") from the \(saved.label) guide, "
                         + ByteCountFormatter.string(fromByteCount: Int64(saved.bytes), countStyle: .file) + ".")
                        .font(.subheadline)
                        .foregroundStyle(RacePalette.quiet)
                        .padding(.top, 8)
                    if let kept = store.keptAlso(.imsa) {
                        Text(kept).font(.subheadline).foregroundStyle(RacePalette.quiet)
                    }
                    Button("Remove saved files", systemImage: "trash") { store.removeSaved(weekend) }
                        .frame(minHeight: 44)
                        .disabled(store.downloading != nil)
                }
                Button(store.saved(weekend) == nil ? "Save weekend" : "Update saved copy",
                       systemImage: "arrow.down.circle") {
                    Task { await store.save(weekend) }
                }
                .font(.tower(.headline, .bold))
                .frame(minHeight: 44)
                .disabled(store.downloading != nil)
                if let problem = store.downloadProblem {
                    Text(problem).font(.subheadline).padding(.bottom, 8)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.leading, 17)
        .padding(.trailing, 12)
        .padding(.vertical, 2)
        .panel(edge: RacePalette.line)
    }
}

extension RaceWeekend {
    func trackDate(_ session: RaceSession) -> String {
        var day = Date.FormatStyle().weekday(.abbreviated).month(.abbreviated).day()
        day.timeZone = timeZone
        guard session.hasPublishedTime else {
            return "\(session.date.formatted(day)) · Time TBA"
        }
        var time = Date.FormatStyle().hour().minute().timeZone(.genericName(.short))
        time.timeZone = timeZone
        return "\(session.date.formatted(day)) · \(session.date.formatted(time))"
    }

    /// The session's time and zone apart, for the large time on its row.
    func trackTime(_ session: RaceSession) -> (time: String, zone: String) {
        guard session.hasPublishedTime else { return ("TBA", "") }
        var time = Date.FormatStyle().hour().minute()
        time.timeZone = timeZone
        return (session.date.formatted(time), timeZone.localizedName(for: .shortGeneric, locale: .current) ?? "")
    }

    /// Sessions grouped by the day at the track, in time order.
    func days() -> [(day: String, sessions: [RaceSession])] {
        var style = Date.FormatStyle().weekday(.abbreviated).month(.abbreviated).day()
        style.timeZone = timeZone
        var days: [(day: String, sessions: [RaceSession])] = []
        for session in sessions.sorted(by: { $0.date < $1.date }) {
            let day = session.date.formatted(style)
            if days.last?.day == day {
                days[days.count - 1].sessions.append(session)
            } else {
                days.append((day, [session]))
            }
        }
        return days
    }
}

/// What the Cars list opens.
enum CarsRoute: Hashable {
    case car(CarEntry)
    case myDrivers
}

struct RaceCars: View {
    let weekend: RaceWeekend
    let archive: RaceWeekend?
    @Bindable var store: RaceStore
    let openSettings: () -> Void
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @FocusState private var searching: Bool

    var body: some View {
        RaceBrowser(title: "Cars", store: store, path: $store.carsPath, openSettings: openSettings) { mode, select in
            if weekend.entries.isEmpty {
                RaceScroll(spacing: 8, margin: 10) {
                    WeekendHeader(weekend: weekend)
                    MyDriversRow(store: store, open: store.carsPath.last == .myDrivers && mode != .single) {
                        select(.myDrivers)
                    }
                    EmptyPanel(title: "No entry list or spotter guide yet", symbol: "car")
                    SeasonAge(what: "Entry list", store: store)
                    if let archive {
                        Button("Browse \(archive.name) cars", systemImage: "car") { store.browse(archive) }
                            .frame(minHeight: 44)
                    }
                }
            } else {
                // A class's grid is built only as the list nears it, so a restore goes to the class first.
                RaceScroll(spacing: 8, margin: 10, remember: store.scrollMemory("cars"), section: { number in
                    store.favorites.contains(number) ? nil : weekend.entries.first { $0.number == number }?.classId
                }) {
                    // A short screen with the keyboard up only has room for search and results.
                    let compactSearch = searching && (verticalSizeClass == .compact || mode == .tabletop)
                    if !compactSearch {
                        // One line on a short, wide display, so more cars show under it.
                        let heading = verticalSizeClass == .compact && mode == .single
                            ? AnyLayout(HStackLayout(spacing: 12))
                            : AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
                        heading {
                            Text(weekend.name)
                                .font(.tower(.title2, .black))
                                .accessibilityAddTraits(.isHeader)
                            SeasonAge(what: "Entry list", store: store)
                        }
                    }
                    if !compactSearch, store.query.isEmpty {
                        MyDriversRow(store: store, open: store.carsPath.last == .myDrivers && mode != .single) {
                            select(.myDrivers)
                        }
                    }
                    SearchField(prompt: "Car number, team, or driver", text: $store.query,
                                identifier: "car-search", focus: $searching)
                    // An active class filter stays on screen so it can't silently narrow results.
                    if !compactSearch || store.carsClass != nil {
                        ClassFilters(raceClass: $store.carsClass)
                    }
                    let cars = weekend.cars(matching: store.query, raceClass: store.carsClass)
                    if cars.isEmpty {
                        if let raceClass = store.carsClass, !weekend.cars(matching: store.query).isEmpty {
                            Text("No \(raceClass.title) matches.")
                                .foregroundStyle(RacePalette.quiet)
                            Button("Show all classes") { store.carsClass = nil }
                                .frame(minHeight: 44)
                        } else {
                            ContentUnavailableView.search(text: store.query)
                        }
                    }
                    let pinned = cars.filter { store.favorites.contains($0.number) }
                    if !pinned.isEmpty {
                        PageHeading("Pinned cars")
                        grid(pinned, mode: mode, select: select)
                    }
                    ForEach(RaceClass.allCases, id: \.self) { raceClass in
                        let group = cars.filter { $0.classId == raceClass && !store.favorites.contains($0.number) }
                        if !group.isEmpty {
                            ClassHeading(raceClass: raceClass, leader: nil, stale: false)
                            grid(group, mode: mode, select: select)
                        }
                    }
                }
            }
        } detail: { selected in
            let chosen: CarEntry? = if case .car(let car) = selected {
                weekend.current(car)
            } else {
                nil
            }
            if selected == .myDrivers {
                MyDriversScreen(store: store)
            } else if let car = chosen ?? weekend.entries.first(where: { store.favorites.contains($0.number) }) {
                CarDetail(car: car, weekend: weekend, store: store)
            } else if !weekend.entries.isEmpty {
                ContentUnavailableView("Choose a car", systemImage: "car")
            } else {
                ContentUnavailableView("No spotter guide yet", systemImage: "photo")
            }
        }
    }

    private func grid(_ cars: [CarEntry], mode: RacePaneLayout.Mode,
                      select: @escaping (CarsRoute) -> Void) -> some View {
        PictureGrid(minimum: 160) {
            ForEach(cars) { car in
                CarCard(car: car, weekend: weekend, archive: archive, store: store,
                        open: store.carsPath.last == .car(car) && mode != .single) { select(.car(car)) }
                    .keepsPlace(car.id)
            }
        }
    }
}

/// A car in the grid: its plate, picture and team, with the pin beside the plate.
private struct CarCard: View {
    let car: CarEntry
    let weekend: RaceWeekend
    let archive: RaceWeekend?
    let store: RaceStore
    let open: Bool
    let select: () -> Void

    var body: some View {
        ZStack(alignment: .topTrailing) {
            Button(action: select) {
                VStack(alignment: .leading, spacing: 5) {
                    NumberPlate(number: car.number, raceClass: car.classId, style: .title3)
                        .frame(minHeight: 36)
                        .padding(.trailing, 44)
                    LiveryThumbnail(car: car, weekend: weekend, archive: archive, revision: store.savedRevision)
                    Text(car.team)
                        .font(.tower(.headline, .bold))
                        .fixedSize(horizontal: false, vertical: true)
                    Text(car.vehicle)
                        .font(.tower(.footnote, .medium))
                        .foregroundStyle(RacePalette.quiet)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .multilineTextAlignment(.leading)
                .padding(8)
                .padding(.top, 4)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .panel(open: open)
                .overlay(alignment: .top) { car.classId.color.frame(height: 4).accessibilityHidden(true) }
                .contentShape(Rectangle())
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Car \(car.number), \(car.team), \(car.classId.title), \(car.vehicle)")
                .accessibilityAddTraits(open ? [.isButton, .isSelected] : .isButton)
            }
            .buttonStyle(.plain)
            FavoriteButton(car: car, store: store)
                .padding(.top, 8)
                .padding(.trailing, 2)
        }
    }
}

struct TimedStanding {
    let position: Int
    let gap: String
    let lastLap: String
    var driver: String?
    /// The server's live record of this car.
    var live: LiveFeed.Car?
}

struct RaceTiming: View {
    @Bindable var store: RaceStore
    let openSettings: () -> Void
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    private var session: LiveFeed.Session? { store.live?.live }

    /// The weekend whose roster and art go with the standings on screen.
    private var weekend: RaceWeekend? {
        guard session != nil else { return store.upcoming() ?? store.archive }
        return store.weekends.first { $0.id == store.live?.eventId }
    }

    /// A live session the calendar doesn't know gets its own weekend, so old art still needs a team match.
    private var unmatched: RaceWeekend? {
        session.map {
            RaceWeekend(id: "live", name: $0.event, track: "", dates: "", timeZone: .current,
                        source: URL(string: "https://www.imsa.com")!, sourceTitle: "", sessions: [],
                        entries: [], guide: nil)
        } ?? store.archive
    }

    /// Nil for a class this app doesn't know.
    static func entry(for live: LiveFeed.Car, in roster: [CarEntry]) -> CarEntry? {
        guard let raceClass = RaceClass(rawValue: live.classId) else { return nil }
        let listed = roster.first { $0.number == live.number }
        // Listed in the class it is running in, whatever the entry list says.
        return CarEntry(number: live.number, classId: raceClass, team: listed?.team ?? live.team ?? "",
                        vehicle: listed?.vehicle ?? live.vehicle ?? "",
                        drivers: listed?.drivers ?? live.driver.map { [$0] } ?? [], guidePage: listed?.guidePage)
    }

    /// Whether a class's positions run 1, 2, 3 with no hole, as a part board's don't.
    /// Zero stands for a car with no position.
    static func unbroken(_ positions: [Int]) -> Bool {
        positions.filter { $0 > 0 }.sorted().enumerated().allSatisfy { $0.element == $0.offset + 1 }
    }

    /// Live cars are joined to the matched roster.
    private var timed: [(car: CarEntry, standing: TimedStanding?)] {
        guard let session else { return [] }
        return session.cars.compactMap { live in
            guard let entry = Self.entry(for: live, in: weekend?.entries ?? []) else { return nil }
            let standing = TimedStanding(position: live.classPosition ?? 0,
                                          gap: live.classGap ?? "—", lastLap: live.lastLap ?? "—",
                                          driver: live.driver, live: live)
            return (entry, standing)
        }
    }

    var body: some View {
        RaceBrowser(title: "Timing", store: store, path: $store.timingPath, openSettings: openSettings) { mode, select in
            // The tower is drawn again when the feed turns old; only the header runs each second.
            RedrawnAt(moments: [session.flatMap(store.staleFrom)]) {
            RaceScroll(spacing: 0, margin: 10, remember: store.scrollMemory("timing")) {
                let stale = isStale(at: .now)
                // Between sessions the second pane holds the next weekend, so the radio stays here.
                let idle = session == nil
                let ownHeader = mode == .single || store.timingPath.last != nil
                if ownHeader {
                    TimelineView(.periodic(from: .now, by: 1)) { context in sessionHeader(at: context.date) }
                }
                // With no session there are no cars to filter.
                let raceClass = idle ? nil : store.timingClass
                let all = timed
                // Only a feed that gives overall positions can be listed by them.
                let ranked = all.contains { $0.standing?.live?.position != nil }
                let overall = ranked && store.timingOverall
                if !idle {
                    // One line on a short, wide display, so more rows show under it.
                    let short = verticalSizeClass == .compact && !dynamicTypeSize.isAccessibilitySize
                    let controls = short
                        ? AnyLayout(HStackLayout(spacing: 12))
                        : AnyLayout(VStackLayout(spacing: 8))
                    controls {
                        ClassFilters(raceClass: $store.timingClass)
                        if ranked {
                            Picker("Order", selection: $store.timingOverall) {
                                Text("Class order").tag(false)
                                Text("Overall order").tag(true)
                            }
                            .pickerStyle(.segmented)
                            .frame(maxWidth: short ? 250 : .infinity)
                        }
                    }
                }
                if !idle, store.server != nil { BattlesPanel(store: store, raceClass: raceClass) }
                let standings = ordered(all.filter { raceClass == nil || $0.car.classId == raceClass },
                                        overall: overall)
                // Pinned cars stay listed even when there is no timing for them.
                let untimed = (weekend?.cars(matching: "", raceClass: raceClass) ?? []).filter { car in
                    store.favorites.contains(car.number) && !all.contains { $0.car.number == car.number }
                }
                let pinned: [(car: CarEntry, standing: TimedStanding?)] =
                    standings.filter { store.favorites.contains($0.car.number) }
                    + untimed.map { (car: $0, standing: nil) }
                if !pinned.isEmpty {
                    // With nothing timed there is no gap column to name.
                    TowerHeading(title: stale ? "Pinned cars · last seen" : "Pinned cars",
                                 value: pinned.contains { $0.standing != nil } ? "Class gap" : "",
                                 symbol: "star.fill")
                    ForEach(pinned.map { TowerCar(id: "pin/\($0.car.number)", car: $0.car, standing: $0.standing) }) {
                        carRow($0, pinned: true, overall: overall, stale: stale, mode: mode, select: select)
                    }
                }
                if overall {
                    let rows = standings.filter { !store.favorites.contains($0.car.number) }
                    if !rows.isEmpty {
                        TowerHeading(title: stale ? "Overall order · last seen" : "Overall order", value: "Class gap")
                        ForEach(rows.map { TowerCar(id: "all/\($0.car.number)", car: $0.car, standing: $0.standing) }) {
                            carRow($0, pinned: false, overall: true, stale: stale, mode: mode, select: select)
                        }
                    }
                }
                ForEach(overall ? [] : RaceClass.allCases, id: \.self) { raceClass in
                    let group = standings.filter { $0.car.classId == raceClass }
                    let rows = group.filter { !store.favorites.contains($0.car.number) }
                    if !rows.isEmpty {
                        let whole = RaceTiming.unbroken(group.compactMap { $0.standing?.position })
                        let leader = whole ? group.first { $0.standing?.position == 1 } : nil
                        ClassHeading(raceClass: raceClass, leader: leader.map {
                            (number: $0.car.number, name: $0.standing?.driver ?? $0.car.drivers.first ?? $0.car.team)
                        }, stale: stale)
                        ForEach(rows.map { TowerCar(id: "row/\($0.car.number)", car: $0.car, standing: $0.standing) }) {
                            carRow($0, pinned: false, overall: false, stale: stale, mode: mode, select: select)
                        }
                    }
                }
                if ownHeader || idle {
                    radio.padding(.top, 14)
                }
            }
            }
        } detail: { car in
            if let car, let weekend = weekend ?? unmatched {
                let now = timed.first { $0.car.number == car.number }
                CarDetail(car: now?.car ?? weekend.current(car),
                          weekend: weekend, store: store, standing: now?.standing)
            } else if session == nil, let next = store.upcoming() {
                WeekendDetail(weekend: next, store: store, label: noSession,
                              offline: store.liveFailed) { store.browse(next) }
            } else {
                TimelineView(.periodic(from: .now, by: 1)) { context in
                    RaceScroll {
                        sessionHeader(at: context.date)
                        radio
                    }
                }
            }
        }
    }

    /// Overall order goes by overall position; class order keeps the server's.
    private func ordered(_ cars: [(car: CarEntry, standing: TimedStanding?)],
                         overall: Bool) -> [(car: CarEntry, standing: TimedStanding?)] {
        guard overall else { return cars }
        return cars.sorted { ($0.standing?.live?.position ?? .max) < ($1.standing?.live?.position ?? .max) }
    }

    /// Whether what the rows show is old: a quiet feed or a failed read.
    private func isStale(at now: Date) -> Bool {
        session.map { store.isStale($0, at: now) } ?? false
    }

    @ViewBuilder private func sessionHeader(at now: Date) -> some View {
        if let session, session.isFinished {
            ScoreHeader(label: "", title: session.event, flag: .checkered, band: "Final",
                        figure: session.elapsed, figureLabel: session.elapsed.map { _ in "Run" },
                        details: [session.session, "Updated \(Stamp.text(session.updated, now: now))"])
        } else if let session {
            let stale = store.isStale(session, at: now)
            // A red flag stops the cars, not the flag and clock: those stay while they're heard.
            let fresh = store.flagFresh(session, at: now)
            let old = stale && !fresh
            let flag = TowerFlag(session.flag)
            let name = RaceSnapshot.Flag(flag).title
            let from = session.updated.formatted(date: .omitted, time: .shortened)
            ScoreHeader(label: stale ? "" : "Live", title: session.event, flag: flag,
                        band: old ? flag == .none ? "Out of date" : "Last seen: \(name)"
                            : stale ? "\(name), positions from \(from)" : session.flag ?? "No flag",
                        stale: old,
                        figure: old ? from : session.remaining,
                        figureLabel: old ? "Last update" : "Left",
                        details: [session.session,
                                  "\(stale && fresh ? "Positions updated" : "Updated") \(Stamp.age(session.updated, now: now))"])
        } else if let next = store.upcoming(at: now) {
            // The server sends no IMSA results to the app, so there is no last winner to show.
            WeekendHeader(weekend: next, label: noSession, offline: store.liveFailed, next: true)
        } else {
            ScoreHeader(label: noSession, title: "IMSA WeatherTech",
                        band: store.liveFailed ? "Can't reach your server" : "No upcoming race",
                        symbol: "calendar", stale: store.liveFailed)
        }
    }

    private var noSession: String { store.server == nil ? "No server set" : "No session running" }

    private var radio: some View {
        VStack(alignment: .leading, spacing: 4) {
            Button(store.radio.isOn ? "Pause IMSA Radio" : "Play IMSA Radio",
                   systemImage: store.radio.isOn ? "pause.fill" : "play.fill") {
                store.toggleRadio()
            }
            .font(.headline)
            .frame(minHeight: 44)
            .disabled(store.radioStream == nil)
            if let note = store.radio.note(sessionOn: store.sessionOn()) {
                Text(note).font(.subheadline)
            }
            if let frequency = weekend?.frequency, let track = weekend?.track {
                Text("\(frequency) at \(track)").font(.subheadline).foregroundStyle(RacePalette.quiet)
            }
            Link(destination: URL(string: "https://www.imsa.com/imsa-radio")!) {
                Label("Official player", systemImage: "arrow.up.right").font(.subheadline)
            }
            .frame(minHeight: 44)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.leading, 17)
        .padding(.trailing, 12)
        .padding(.vertical, 4)
        .panel(edge: RacePalette.line)
    }

    private func carRow(_ item: TowerCar, pinned: Bool, overall: Bool, stale: Bool, mode: RacePaneLayout.Mode,
                        select: @escaping (CarEntry) -> Void) -> some View {
        let car = item.car
        let standing = item.standing
        let name = standing?.driver ?? car.drivers.first ?? car.team
        let pit = standing?.live?.pit
        let none = "No timing"
        // With no driver listed the team is already the name.
        let second = standing == nil ? (car.drivers.isEmpty ? none : car.team) : pit?.summary ?? car.team
        let inClass = standing.flatMap { $0.position > 0 ? $0.position : nil }
        let rank = overall ? standing?.live?.position : inClass
        // A car with no timing has no place or gap, not even a dash.
        let position = standing == nil ? "" : rank.map(String.init) ?? "—"
        let classPlace = inClass.map { "\(car.classId.title) P\($0)" } ?? car.classId.title
        let spoken: [String?] = [
            stale ? "Last seen" : nil,
            overall ? "\(rank.map { "Position \($0) overall" } ?? "No overall position"), \(classPlace)"
                : standing.map { "Position \($0.position) in \(car.classId.title)" } ?? car.classId.title,
            "car \(car.number)", name, car.team,
            standing.map { "class gap \($0.gap), last lap \($0.lastLap)" } ?? none,
            standing?.live?.battle?.summary, pit?.summary,
            pit?.stint.atLeast == true ? "stint is at least that long" : nil
        ]
        return TowerRow(position: position, edge: car.classId.color,
                        leaderFill: rank == 1 && !stale ? (car.classId.color, ink: car.classId.ink) : nil,
                        name: name,
                        // A pinned car is out of its class section, so the row names the class.
                        // In overall order it also gives the place in class.
                        detail: overall ? "\(classPlace) · \(second)"
                            : pinned ? "\(car.classId.title) · \(second)" : second,
                        value: standing.map(\.gap) ?? "", caption: standing?.lastLap ?? "", stale: stale,
                        pinned: pinned, open: store.timingPath.last == car && mode != .single,
                        label: spoken.compactMap { $0 }.joined(separator: ", "),
                        select: { select(car) }) {
            NumberPlate(car: car)
        } pin: {
            FavoriteButton(car: car, store: store)
        }
        .keepsPlace(item.id)
    }
}

/// One line of the IMSA tower. The id says whether it is in the pinned block.
private struct TowerCar: Identifiable {
    let id: String
    let car: CarEntry
    let standing: TimedStanding?
}

/// A broadcast or session and the channels carrying it.
struct CoverageRow: View {
    let title: String
    var when = ""
    let watch: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title).font(.tower(.headline, .bold)).fixedSize(horizontal: false, vertical: true)
            if !when.isEmpty {
                Text(when).font(.tower(.footnote, .medium)).monospacedDigit().foregroundStyle(RacePalette.quiet)
            }
            if let watch { ChannelTags(watch: watch) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.leading, 17)
        .padding(.trailing, 12)
        .padding(.vertical, 8)
        .panel(edge: RacePalette.line)
        .accessibilityElement(children: .combine)
    }
}

private extension RaceWeekend {
    /// The roster's entry for this car now, which a guide saved since may have changed.
    func current(_ car: CarEntry) -> CarEntry { entries.first { $0.number == car.number } ?? car }
}
