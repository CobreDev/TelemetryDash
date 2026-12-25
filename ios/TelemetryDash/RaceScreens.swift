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

/// One weekend on the season's timeline.
private struct SeasonRow: View {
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
                            .fill(next ? RacePalette.action : past ? RacePalette.quiet : RacePalette.background)
                            .strokeBorder(next ? RacePalette.action : RacePalette.quiet, lineWidth: 2)
                            .frame(width: next ? 14 : 10, height: next ? 14 : 10)
                        Rectangle().fill(last ? .clear : RacePalette.line).frame(width: 2)
                    }
                    .frame(width: 14)
                }
                VStack(alignment: .leading, spacing: 2) {
                    if next || past {
                        Text(next ? "NEXT" : "FINAL")
                            .font(.tower(.caption, .heavy))
                            .foregroundStyle(next ? RacePalette.critical : RacePalette.quiet)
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
            .tint(RacePalette.action)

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
        let state = weekend.ends <= .now ? "Final" : nil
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
            let chosen: CarEntry? = if case .car(let car) = selected { car } else { nil }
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
                    LiveryThumbnail(car: car, weekend: weekend, archive: archive)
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

struct SampleStanding {
    /// The race started at 1:40 PM ET; with 09:42:16 left it is just before 4 AM.
    static let offlineNote = "last update 3:58 AM ET"

    let number: String
    let position: Int
    let gap: String
    let lastLap: String
    var driver: String?
    /// The server's live record of this car; nil in the demo.
    var live: LiveFeed.Car?

    static let race = [
        Self(number: "31", position: 1, gap: "Leader", lastLap: "1:36.019"),
        Self(number: "7", position: 2, gap: "+1.569", lastLap: "1:35.932"),
        Self(number: "24", position: 3, gap: "+4.386", lastLap: "1:36.281"),
        Self(number: "04", position: 1, gap: "Leader", lastLap: "1:39.602"),
        Self(number: "77", position: 1, gap: "Leader", lastLap: "1:46.849"),
        Self(number: "4", position: 2, gap: "+8.940", lastLap: "1:47.095"),
        Self(number: "57", position: 1, gap: "Leader", lastLap: "1:47.135")
    ]
}

struct RaceTiming: View {
    @Bindable var store: RaceStore
    let openSettings: () -> Void
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    private var session: LiveFeed.Session? { store.live?.live }

    /// The weekend whose roster and art go with the standings on screen.
    private var weekend: RaceWeekend? {
        guard store.server != nil else { return store.archive }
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

    /// Live cars are joined to the matched roster; the demo uses the 2026 one.
    private var timed: [(car: CarEntry, standing: SampleStanding?)] {
        if let session {
            return session.cars.compactMap { live in
                guard let raceClass = RaceClass(rawValue: live.classId) else { return nil }
                let entry = weekend?.entries.first { $0.number == live.number }
                    ?? CarEntry(number: live.number, classId: raceClass, team: live.team ?? "",
                                vehicle: live.vehicle ?? "", drivers: live.driver.map { [$0] } ?? [])
                let standing = SampleStanding(number: live.number, position: live.classPosition ?? 0,
                                              gap: live.classGap ?? "—", lastLap: live.lastLap ?? "—",
                                              driver: live.driver, live: live)
                return (entry, standing)
            }
        }
        guard store.server == nil else { return [] }
        return SampleStanding.race.compactMap { standing in
            weekend?.entries.first { $0.number == standing.number }.map { ($0, standing) }
        }
    }

    var body: some View {
        RaceBrowser(title: "Timing", store: store, path: $store.timingPath, openSettings: openSettings) { mode, select in
            // The tower is drawn again when the feed turns old; only the header runs each second.
            RedrawnAt(moments: [session.flatMap(store.staleFrom)]) {
            RaceScroll(spacing: 0, margin: 10, remember: store.scrollMemory("timing")) {
                let stale = isStale(at: .now)
                // Between sessions the second pane holds the next weekend, so the radio stays here.
                let idle = store.server != nil && session == nil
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
                let pinned: [(car: CarEntry, standing: SampleStanding?)] =
                    standings.filter { store.favorites.contains($0.car.number) }
                    + untimed.map { (car: $0, standing: nil) }
                if !pinned.isEmpty {
                    TowerHeading(title: stale ? "Pinned cars · last seen" : "Pinned cars", value: "Class gap",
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
                        let leader = group.first { $0.standing?.position == 1 }
                        ClassHeading(raceClass: raceClass, leader: leader.map {
                            (number: $0.car.number, name: $0.standing?.driver ?? $0.car.drivers.first ?? $0.car.team)
                        }, stale: stale)
                        ForEach(rows.map { TowerCar(id: "row/\($0.car.number)", car: $0.car, standing: $0.standing) }) {
                            carRow($0, pinned: false, overall: false, stale: stale, mode: mode, select: select)
                        }
                    }
                }
                if store.server == nil {
                    Text("Demo timing for \(standings.count) of \(weekend?.cars(matching: "", raceClass: store.timingClass).count ?? 0) cars")
                        .font(.caption)
                        .foregroundStyle(RacePalette.quiet)
                        .padding(.top, 10)
                }
                if ownHeader || idle {
                    radio.padding(.top, 14)
                }
            }
            }
        } detail: { car in
            if let car, let weekend = weekend ?? unmatched {
                CarDetail(car: car, weekend: weekend, store: store,
                          standing: timed.first { $0.car.number == car.number }?.standing)
            } else if store.server != nil, session == nil, let next = store.upcoming() {
                WeekendDetail(weekend: next, store: store, label: "No session running",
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
    private func ordered(_ cars: [(car: CarEntry, standing: SampleStanding?)],
                         overall: Bool) -> [(car: CarEntry, standing: SampleStanding?)] {
        guard overall else { return cars }
        return cars.sorted { ($0.standing?.live?.position ?? .max) < ($1.standing?.live?.position ?? .max) }
    }

    /// Whether what the rows show is old: a quiet feed, a failed read, or the demo switched off.
    private func isStale(at now: Date) -> Bool {
        if let session { return store.isStale(session, at: now) }
        return store.server == nil && !store.timingConnected
    }

    @ViewBuilder private func sessionHeader(at now: Date) -> some View {
        if let session, session.isFinished {
            ScoreHeader(label: "", title: session.event, flag: .checkered, band: "Final",
                        figure: session.elapsed, figureLabel: session.elapsed.map { _ in "Run" },
                        details: [session.session, "Updated \(Stamp.text(session.updated, now: now))"])
        } else if let session {
            let stale = store.isStale(session, at: now)
            ScoreHeader(label: stale ? "" : "Live", title: session.event,
                        flag: TowerFlag(session.flag),
                        band: stale ? "Out of date" : session.flag ?? "No flag", stale: stale,
                        figure: stale ? session.updated.formatted(date: .omitted, time: .shortened) : session.remaining,
                        figureLabel: stale ? "Last update" : "Left",
                        details: [session.session, "Updated \(Stamp.age(session.updated, now: now))"])
        } else if store.server != nil {
            // The server sends no IMSA results to the app, so there is no last winner to show.
            if let next = store.upcoming(at: now) {
                WeekendHeader(weekend: next, label: "No session running", offline: store.liveFailed, next: true)
            } else {
                ScoreHeader(label: "No session running", title: "IMSA WeatherTech",
                            band: store.liveFailed ? "Can't reach your server" : "No upcoming race",
                            symbol: "calendar", stale: store.liveFailed)
            }
        } else {
            let connected = store.timingConnected
            ScoreHeader(label: "Daytona · Race demo", title: "Rolex 24 at Daytona",
                        flag: .green, band: connected ? "Green" : "Offline", stale: !connected,
                        figure: connected ? "09:42:16" : "3:58 AM",
                        figureLabel: connected ? "Remaining" : "Last update, ET",
                        details: [connected ? "Updated 5s ago" : "Demo \(SampleStanding.offlineNote)"]) {
                if connected {
                    ProgressView(value: 0.6)
                        .tint(.green)
                        .accessibilityLabel("Simulated race progress")
                }
            }
        }
    }

    private var radio: some View {
        VStack(alignment: .leading, spacing: 4) {
            Button(store.radio.isOn ? "Pause IMSA Radio" : "Play IMSA Radio",
                   systemImage: store.radio.isOn ? "pause.fill" : "play.fill") {
                store.toggleRadio()
            }
            .font(.headline)
            .frame(minHeight: 44)
            .disabled(store.radioStream == nil)
            if let note = store.radio.note {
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
        let none = store.server == nil ? "No demo timing" : "No timing"
        let second = standing == nil ? none : pit?.summary ?? car.team
        let inClass = standing.flatMap { $0.position > 0 ? $0.position : nil }
        let rank = overall ? standing?.live?.position : inClass
        let position = rank.map(String.init) ?? "—"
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
                        value: standing?.gap ?? "—", caption: standing?.lastLap ?? "", stale: stale,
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
    let standing: SampleStanding?
}

/// A broadcast or session and the channels carrying it.
struct CoverageRow: View {
    let title: String
    var when = ""
    let watch: String

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title).font(.tower(.headline, .bold)).fixedSize(horizontal: false, vertical: true)
            if !when.isEmpty {
                Text(when).font(.tower(.footnote, .medium)).monospacedDigit().foregroundStyle(RacePalette.quiet)
            }
            ChannelTags(watch: watch)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.leading, 17)
        .padding(.trailing, 12)
        .padding(.vertical, 8)
        .panel(edge: RacePalette.line)
        .accessibilityElement(children: .combine)
    }
}
