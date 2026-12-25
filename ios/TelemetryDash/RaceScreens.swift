import SwiftUI

struct RaceSchedule: View {
    let weekends: [RaceWeekend]
    @Bindable var store: RaceStore
    let openSettings: () -> Void

    var body: some View {
        RaceBrowser(title: "Schedule", series: $store.series, path: $store.schedulePath, openSettings: openSettings) { mode, select in
            RaceScroll {
                ConditionsRows(store: store, path: store.schedulePath, mode: mode, select: select)
                Text("WeatherTech weekends")
                    .font(.title2.bold())
                    .accessibilityAddTraits(.isHeader)
                SeasonAge(what: "Schedule", store: store)
                ForEach(weekends) { weekend in
                    Button {
                        select(weekend.id)
                    } label: {
                        RaceRow {
                            Text(weekend.name).font(.headline)
                            Text(weekend.dates).font(.subheadline).foregroundStyle(RacePalette.quiet)
                        }
                    }
                    .buttonStyle(.plain)
                    .openRow(store.schedulePath.last == weekend.id, in: mode)
                    Divider()
                }
            }
            .refreshable {
                await store.refresh()
                await store.loadConditions(.imsa)
            }
        } detail: { selected in
            if selected == "weather" {
                WeatherScreen(store: store)
            } else if selected == "watch" {
                WatchScreen(store: store)
            } else if let weekend = weekends.first(where: { $0.id == selected }) {
                WeekendDetail(weekend: weekend, store: store) { store.browse(weekend) }
            } else {
                ContentUnavailableView("Choose a weekend", systemImage: "calendar")
            }
        }
    }
}

struct WeekendDetail: View {
    let weekend: RaceWeekend
    let store: RaceStore
    let browse: () -> Void

    var body: some View {
        let conditions = store.conditions[.imsa]
        let coverage = conditions?.watch?.events.first { $0.eventId == weekend.id }
        RaceScroll {
            EventHeader(label: weekend.track, title: weekend.name) {
                Text(weekend.dates).foregroundStyle(RacePalette.quiet)
                if let zone = weekend.timeZone.localizedName(for: .generic, locale: .current) {
                    Label(zone, systemImage: "clock").font(.subheadline).foregroundStyle(RacePalette.quiet)
                }
            }

            Button(action: browse) {
                Label("Browse cars", systemImage: "car")
                    .font(.headline)
                    .frame(minHeight: 36)
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .tint(RacePalette.action)

            SeasonAge(what: "Schedule", store: store)
            offline

            if let problem = store.reminderProblem {
                Text(problem).font(.subheadline)
            }
            Text("On track").font(.headline).accessibilityAddTraits(.isHeader)
            if weekend.sessions.isEmpty {
                Text("Session times are not published yet.").foregroundStyle(RacePalette.quiet)
            }
            ForEach(weekend.sessions) { session in
                HStack {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(session.name).font(.headline)
                        Text(weekend.trackDate(session))
                            .font(.subheadline.monospacedDigit())
                            .foregroundStyle(RacePalette.quiet)
                        if let watch = coverage?.watch(for: session.name,
                                                       at: session.hasPublishedTime ? session.date : nil) {
                            Label("TV: \(watch)", systemImage: "tv").font(.subheadline)
                        }
                    }
                    .accessibilityElement(children: .combine)
                    Spacer(minLength: 0)
                    if session.hasPublishedTime, session.date.timeIntervalSinceNow > 15 * 60 {
                        ReminderButton(name: session.name,
                                       on: store.reminders.contains("\(weekend.id)/\(session.id)")) {
                            Task { await store.toggleReminder(session, in: weekend) }
                        }
                    }
                }
                Divider()
            }
            if let coverage {
                Text("Coverage").font(.headline).accessibilityAddTraits(.isHeader)
                ForEach(Array(coverage.broadcasts.enumerated()), id: \.offset) { _, show in
                    Text([show.title, show.when, show.watch].filter { !$0.isEmpty }.joined(separator: " · "))
                        .font(.subheadline)
                }
                if let note = coverage.note {
                    Text(note).font(.caption).foregroundStyle(RacePalette.quiet)
                }
                AgeNote(what: "Coverage", date: conditions?.watchChecked, failed: conditions?.watchFailed == true)
            }
            Link(destination: weekend.source) {
                Label(weekend.sourceTitle, systemImage: "arrow.up.right")
            }
            .frame(minHeight: 44)
        }
    }

    @ViewBuilder private var offline: some View {
        Text("Offline").font(.headline).accessibilityAddTraits(.isHeader)
        if store.server == nil {
            Text("Add your server in Settings to save this weekend's car art and guide.")
                .font(.subheadline)
                .foregroundStyle(RacePalette.quiet)
        } else if let downloading = store.downloading, downloading.weekend == weekend.id {
            ProgressView("Saving…", value: downloading.progress)
        } else {
            if let saved = store.saved(weekend) {
                Text("Saved \(saved.savedAt.formatted(date: .abbreviated, time: .shortened)): schedule, entry list, "
                     + "\(saved.pictures) pictures\(saved.hasPDF ? " and the PDF" : "") from the \(saved.label) guide, "
                     + ByteCountFormatter.string(fromByteCount: Int64(saved.bytes), countStyle: .file) + ".")
                    .font(.subheadline)
                    .foregroundStyle(RacePalette.quiet)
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
            .frame(minHeight: 44)
            .disabled(store.downloading != nil)
            if let problem = store.downloadProblem {
                Text(problem).font(.subheadline)
            }
        }
    }
}

extension RaceWeekend {
    func trackDate(_ session: RaceSession) -> String {
        var day = Date.FormatStyle().weekday(.abbreviated).month(.abbreviated).day()
        day.timeZone = timeZone
        guard session.hasPublishedTime else {
            return "\(session.date.formatted(day)) · Time TBA"
        }
        var time = Date.FormatStyle().hour().minute().timeZone(.specificName(.short))
        time.timeZone = timeZone
        return "\(session.date.formatted(day)) · \(session.date.formatted(time))"
    }
}

struct RaceCars: View {
    let weekend: RaceWeekend
    let archive: RaceWeekend?
    @Bindable var store: RaceStore
    let openSettings: () -> Void
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @FocusState private var searching: Bool

    var body: some View {
        RaceBrowser(title: "Cars", series: $store.series, path: $store.carsPath, openSettings: openSettings) { mode, select in
            if weekend.entries.isEmpty {
                RaceScroll {
                    EventHeader(label: weekend.track, title: weekend.name) {
                        Text("The entry list and spotter guide are pending.")
                            .foregroundStyle(RacePalette.quiet)
                        SeasonAge(what: "Entry list", store: store)
                    }
                    if let archive {
                        Button("Browse \(archive.name) cars", systemImage: "car") { store.browse(archive) }
                            .frame(minHeight: 44)
                    }
                }
            } else {
                RaceScroll {
                    // A short screen with the keyboard up only has room for search and results.
                    let compactSearch = searching && (verticalSizeClass == .compact || mode == .tabletop)
                    if !compactSearch {
                        Text(weekend.name)
                            .font(.title2.bold())
                            .accessibilityAddTraits(.isHeader)
                        SeasonAge(what: "Entry list", store: store)
                    }
                    searchField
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
                    ForEach(cars) { car in
                        Button {
                            select(car)
                        } label: {
                            RaceRow {
                                CarArtTitle(car: car, weekend: weekend, archive: archive)
                                Text(car.team).font(.headline)
                                Text("\(car.classId.title) · \(car.vehicle)")
                                    .font(.subheadline)
                                    .foregroundStyle(RacePalette.quiet)
                            }
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Car \(car.number), \(car.team), \(car.classId.title), \(car.vehicle)")
                        .openRow(store.carsPath.last == car, in: mode)
                        Divider()
                    }
                }
            }
        } detail: { car in
            if let car {
                CarDetail(car: car, weekend: weekend, store: store)
            } else if !weekend.entries.isEmpty {
                ContentUnavailableView("Choose a car", systemImage: "car")
            } else {
                ContentUnavailableView("Spotter guide pending", systemImage: "photo")
            }
        }
    }

    private var searchField: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass").foregroundStyle(RacePalette.quiet).accessibilityHidden(true)
            TextField("Car number, team, or driver", text: $store.query)
                .focused($searching)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .accessibilityIdentifier("car-search")
            if !store.query.isEmpty {
                Button("Clear search", systemImage: "xmark.circle.fill") { store.query = "" }
                    .labelStyle(.iconOnly)
                    .frame(minWidth: 44, minHeight: 44)
            }
        }
        .padding(.horizontal, 12)
        .frame(minHeight: 48)
        .background(RacePalette.panel, in: .rect(cornerRadius: 10))
        .overlay {
            RoundedRectangle(cornerRadius: 10).strokeBorder(RacePalette.line)
                .allowsHitTesting(false)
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
        RaceBrowser(title: "Timing", series: $store.series, path: $store.timingPath, openSettings: openSettings) { mode, select in
            RaceScroll {
                if mode == .single || store.timingPath.last != nil {
                    sessionHeader
                }
                ClassFilters(raceClass: $store.timingClass)
                let all = timed
                let standings = all.filter { store.timingClass == nil || $0.car.classId == store.timingClass }
                // Pinned cars stay listed even when there is no timing for them.
                let untimed = (weekend?.cars(matching: "", raceClass: store.timingClass) ?? []).filter { car in
                    store.favorites.contains(car.number) && !all.contains { $0.car.number == car.number }
                }
                let pinned: [(car: CarEntry, standing: SampleStanding?)] =
                    standings.filter { store.favorites.contains($0.car.number) }
                    + untimed.map { (car: $0, standing: nil) }
                standingRows(pinned, title: "Pinned cars", mode: mode, select: select)
                standingRows(standings.filter { !store.favorites.contains($0.car.number) },
                             title: store.timingClass?.title ?? "Standings", mode: mode, select: select)
                if store.server == nil {
                    Text("Demo timing for \(standings.count) of \(weekend?.cars(matching: "", raceClass: store.timingClass).count ?? 0) cars")
                        .font(.caption)
                        .foregroundStyle(RacePalette.quiet)
                }
                if mode == .single || store.timingPath.last != nil {
                    radio
                }
            }
        } detail: { car in
            if let car, let weekend = weekend ?? unmatched {
                CarDetail(car: car, weekend: weekend, store: store,
                          standing: timed.first { $0.car.number == car.number }?.standing)
            } else {
                RaceScroll {
                    sessionHeader
                    radio
                }
            }
        }
    }

    @ViewBuilder private var sessionHeader: some View {
        if let session {
            // Redrawn each second so an old feed is marked old even when nothing new arrives.
            TimelineView(.periodic(from: .now, by: 1)) { context in
                let age = max(0, Int(context.date.timeIntervalSince(session.updated)))
                let stale = store.isStale(session, at: context.date)
                EventHeader(label: stale ? "Last standings" : "Live", title: session.event) {
                    Text(session.session).font(.headline)
                    Divider()
                    Label(stale ? "Offline or stale" : session.flag ?? "No flag",
                          systemImage: stale ? "wifi.slash" : "flag.fill")
                        .font(.subheadline.bold())
                    Text((stale ? "" : session.remaining.map { "\($0) left · " } ?? "")
                         + "Updated \(age < 60 ? "\(age)s ago" : session.updated.formatted(date: .abbreviated, time: .shortened))")
                        .font(.subheadline.monospacedDigit())
                        .foregroundStyle(RacePalette.quiet)
                }
            }
        } else if store.server != nil {
            EventHeader(label: "No session running", title: store.upcoming()?.name ?? "IMSA WeatherTech") {
                if let next = store.upcoming() {
                    Text("\(next.dates) · \(next.track)").foregroundStyle(RacePalette.quiet)
                }
                if store.liveFailed {
                    Label("Can't reach your server", systemImage: "wifi.slash").font(.subheadline.bold())
                }
            }
        } else {
            EventHeader(label: "Daytona · Race demo", title: "Rolex 24 at Daytona") {
                Divider()
                ViewThatFits(in: .horizontal) {
                    HStack { connectionStatus; Spacer(minLength: 12); timingStatus }
                        .fixedSize(horizontal: true, vertical: false)
                    VStack(alignment: .leading, spacing: 6) { connectionStatus; timingStatus }
                }
                if store.timingConnected {
                    ProgressView(value: 0.6)
                        .tint(.green)
                        .accessibilityLabel("Simulated race progress")
                }
            }
        }
    }

    private var connectionStatus: some View {
        Label(store.timingConnected ? "Green" : "Offline",
              systemImage: store.timingConnected ? "flag.fill" : "wifi.slash")
            .font(.subheadline.bold())
    }

    private var timingStatus: some View {
        Text(store.timingConnected ? "09:42:16 left · Updated 5s ago" : "Demo \(SampleStanding.offlineNote)")
            .font(.subheadline.monospacedDigit())
            .foregroundStyle(RacePalette.quiet)
    }

    private var radio: some View {
        VStack(alignment: .leading, spacing: 8) {
            Button(store.radioPlaying ? "Pause IMSA Radio" : "Play IMSA Radio",
                   systemImage: store.radioPlaying ? "pause.fill" : "play.fill") {
                store.toggleRadio()
            }
            .font(.headline)
            .frame(minHeight: 44)
            .disabled(store.radioStream == nil)
            if let problem = store.radioProblem {
                Text(problem).font(.subheadline)
            }
            if let frequency = weekend?.frequency, let track = weekend?.track {
                Text("\(frequency) at \(track)").font(.subheadline).foregroundStyle(RacePalette.quiet)
            }
            Link(destination: URL(string: "https://www.imsa.com/imsa-radio")!) {
                Label("Official player", systemImage: "arrow.up.right").font(.subheadline)
            }
            .frame(minHeight: 44)
        }
    }

    @ViewBuilder private func standingRows(_ rows: [(car: CarEntry, standing: SampleStanding?)], title: String,
                                            mode: RacePaneLayout.Mode,
                                            select: @escaping (CarEntry) -> Void) -> some View {
        if !rows.isEmpty {
            Text(title).font(.headline).accessibilityAddTraits(.isHeader)
            ForEach(rows, id: \.car) { car, standing in
                HStack(spacing: 4) {
                    Button {
                        select(car)
                    } label: {
                        VStack(alignment: .leading, spacing: 5) {
                            CarTitle(car: car, name: standing?.driver ?? car.drivers.first ?? car.team)
                            Text(car.team)
                                .font(.subheadline)
                                .foregroundStyle(RacePalette.quiet)
                            Text(standing.map { "P\($0.position) · \(car.classId.title) · \($0.gap) · \($0.lastLap)" }
                                 ?? "\(car.classId.title) · \(store.server == nil ? "No demo timing" : "No timing")")
                                .font(.subheadline.monospacedDigit())
                                .foregroundStyle(RacePalette.quiet)
                            if let battle = standing?.live?.battle?.summary {
                                Text(battle)
                                    .font(.subheadline.monospacedDigit())
                                    .foregroundStyle(RacePalette.quiet)
                            }
                            if let pit = standing?.live?.pit {
                                Text(pit.summary)
                                    .font(.subheadline.monospacedDigit())
                                    .foregroundStyle(RacePalette.quiet)
                            }
                        }
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .contentShape(Rectangle())
                        .accessibilityElement(children: .combine)
                    }
                    .buttonStyle(.plain)
                    .openRow(store.timingPath.last == car, in: mode)
                    FavoriteButton(car: car, store: store)
                }
                Divider()
            }
        }
    }
}

extension View {
    /// Marks the row whose detail is open; only visible when the list and detail share the screen.
    func openRow(_ isOpen: Bool, in mode: RacePaneLayout.Mode) -> some View {
        background {
            if isOpen && mode != .single {
                // Extends past the row so the text isn't flush with the highlight's edge.
                RoundedRectangle(cornerRadius: 8)
                    .fill(RacePalette.line.opacity(0.35))
                    .padding(-8)
            }
        }
        .accessibilityAddTraits(isOpen ? .isSelected : [])
    }
}

struct RaceRow<Content: View>: View {
    var symbol = "chevron.forward"
    @ViewBuilder let content: Content

    var body: some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 5) { content }
            Spacer(minLength: 0)
            Image(systemName: symbol).font(.caption.bold())
                .foregroundStyle(RacePalette.quiet)
                .accessibilityHidden(true)
        }
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}
