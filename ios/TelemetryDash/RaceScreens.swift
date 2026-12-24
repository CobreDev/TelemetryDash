import SwiftUI

struct RaceSchedule: View {
    let weekends: [RaceWeekend]
    @Bindable var store: RaceStore
    let openSettings: () -> Void

    var body: some View {
        RaceBrowser(title: "Schedule", path: $store.schedulePath, openSettings: openSettings) { mode, select in
            RaceScroll {
                Text("WeatherTech weekends")
                    .font(.title2.bold())
                    .accessibilityAddTraits(.isHeader)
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
        } detail: { selected in
            if let weekend = weekends.first(where: { $0.id == selected }) {
                WeekendDetail(weekend: weekend) { store.browse(weekend) }
            } else {
                ContentUnavailableView("Choose a weekend", systemImage: "calendar")
            }
        }
    }
}

struct WeekendDetail: View {
    let weekend: RaceWeekend
    let browse: () -> Void

    var body: some View {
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

            Text("On track").font(.headline).accessibilityAddTraits(.isHeader)
            ForEach(weekend.sessions) { session in
                VStack(alignment: .leading, spacing: 4) {
                    Text(session.name).font(.headline)
                    Text(trackDate(session))
                        .font(.subheadline.monospacedDigit())
                        .foregroundStyle(RacePalette.quiet)
                }
                .accessibilityElement(children: .combine)
                Divider()
            }
            Link(destination: weekend.source) {
                Label(weekend.sourceTitle, systemImage: "arrow.up.right")
            }
            .frame(minHeight: 44)
        }
    }

    private func trackDate(_ session: RaceSession) -> String {
        weekend.trackDate(session)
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
    let archive: RaceWeekend
    @Bindable var store: RaceStore
    let openSettings: () -> Void
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @FocusState private var searching: Bool

    var body: some View {
        RaceBrowser(title: "Cars", path: $store.carsPath, openSettings: openSettings) { mode, select in
            if weekend.entries.isEmpty {
                RaceScroll {
                    EventHeader(label: weekend.track, title: weekend.name) {
                        Text("The entry list and spotter guide are pending.")
                            .foregroundStyle(RacePalette.quiet)
                    }
                    Button("Browse \(archive.name) cars", systemImage: "car") { store.browse(archive) }
                        .frame(minHeight: 44)
                }
            } else {
                RaceScroll {
                    // A short screen with the keyboard up only has room for search and results.
                    let compactSearch = searching && verticalSizeClass == .compact
                    if !compactSearch {
                        Text(weekend.name)
                            .font(.title2.bold())
                            .accessibilityAddTraits(.isHeader)
                    }
                    searchField
                    if !compactSearch {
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
                                CarTitle(car: car, name: car.team)
                                Text("\(car.classId.title) · \(car.vehicle)")
                                    .font(.subheadline)
                                    .foregroundStyle(RacePalette.quiet)
                            } accessory: {
                                LiveryThumbnail(car: car, weekend: weekend)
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
    let weekend: RaceWeekend
    @Bindable var store: RaceStore
    let openSettings: () -> Void

    var body: some View {
        RaceBrowser(title: "Timing", path: $store.timingPath, openSettings: openSettings) { mode, select in
            RaceScroll {
                if mode == .single || store.timingPath.last != nil {
                    sessionHeader
                }
                ClassFilters(raceClass: $store.timingClass)
                let shown = weekend.cars(matching: "", raceClass: store.timingClass)
                let standings = SampleStanding.race.compactMap { standing in
                    shown.first { $0.number == standing.number }.map { (car: $0, standing: Optional(standing)) }
                }
                // Pinned cars stay listed even when the demo has no timing for them.
                let untimed = shown.filter { car in
                    store.favorites.contains(car.number) && !standings.contains { $0.car == car }
                }
                let pinned = standings.filter { store.favorites.contains($0.car.number) }
                    + untimed.map { (car: $0, standing: nil) }
                standingRows(pinned, title: "Pinned cars", mode: mode, select: select)
                standingRows(standings.filter { !store.favorites.contains($0.car.number) },
                             title: store.timingClass?.title ?? "Standings", mode: mode, select: select)
                Text("Demo timing for \(SampleStanding.race.count) of \(weekend.entries.count) cars")
                    .font(.caption)
                    .foregroundStyle(RacePalette.quiet)
                if mode == .single || store.timingPath.last != nil {
                    radio
                }
            }
        } detail: { car in
            if let car {
                CarDetail(car: car, weekend: weekend, store: store,
                          standing: SampleStanding.race.first { $0.number == car.number })
            } else {
                RaceScroll {
                    sessionHeader
                    radio
                }
            }
        }
    }

    private var sessionHeader: some View {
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
        Link(destination: URL(string: "https://www.imsa.com/imsa-radio")!) {
            RaceRow(symbol: "arrow.up.right") {
                Label("IMSA Radio", systemImage: "waveform").font(.headline)
                Text("107.9 FM at Daytona").font(.subheadline).foregroundStyle(RacePalette.quiet)
            }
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
                            CarTitle(car: car, name: car.drivers.first ?? car.team)
                            Text(car.team)
                                .font(.subheadline)
                                .foregroundStyle(RacePalette.quiet)
                            Text(standing.map { "P\($0.position) · \(car.classId.title) · \($0.gap) · \($0.lastLap)" }
                                 ?? "\(car.classId.title) · No demo timing")
                                .font(.subheadline.monospacedDigit())
                                .foregroundStyle(RacePalette.quiet)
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
        background(isOpen && mode != .single ? RacePalette.line.opacity(0.35) : .clear,
                   in: .rect(cornerRadius: 8))
            .accessibilityAddTraits(isOpen ? .isSelected : [])
    }
}

struct RaceRow<Content: View, Accessory: View>: View {
    var symbol = "chevron.forward"
    @ViewBuilder let content: Content
    @ViewBuilder let accessory: Accessory

    var body: some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 5) { content }
            Spacer(minLength: 0)
            accessory
            Image(systemName: symbol).font(.caption.bold())
                .foregroundStyle(RacePalette.quiet)
                .accessibilityHidden(true)
        }
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

extension RaceRow where Accessory == EmptyView {
    init(symbol: String = "chevron.forward", @ViewBuilder content: () -> Content) {
        self.init(symbol: symbol, content: content) { EmptyView() }
    }
}
