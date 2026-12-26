import SwiftUI

/// The field from the session on screen, or from the last race.
struct NascarDriversScreen: View {
    @Bindable var store: RaceStore
    let openSettings: () -> Void

    /// My drivers in the path, apart from car numbers.
    private static let mine = "my-drivers"

    private var drivers: [any NascarDriver] {
        let timing = store.nascarTiming[store.series]
        let rows: [any NascarDriver] = timing?.order?.rows ?? timing?.results?.rows ?? []
        return rows.sorted { (Int($0.carNumber) ?? .max, $0.carNumber) < (Int($1.carNumber) ?? .max, $1.carNumber) }
    }

    var body: some View {
        RaceBrowser(title: "Drivers", store: store, path: $store.nascarDriversPath,
                    openSettings: openSettings) { mode, select in
            RaceScroll(spacing: 8, margin: 10, remember: store.scrollMemory("drivers")) {
                let all = drivers
                if all.isEmpty {
                    MyDriversRow(store: store, open: store.nascarDriversPath.last == Self.mine && mode != .single) {
                        select(Self.mine)
                    }
                    if store.server == nil {
                        EmptyPanel(title: "No server", symbol: "network.slash",
                                   message: "Add your server in Settings to see NASCAR.")
                    } else if let problem = store.nascarTiming[store.series]?.problem {
                        EmptyPanel(title: "No drivers", symbol: "person", message: problem)
                    } else {
                        ProgressView("Loading…").frame(maxWidth: .infinity)
                    }
                } else {
                    if let timing = store.nascarTiming[store.series] {
                        AgeNote(what: "Drivers", date: timing.asOf, failed: timing.isOld, reason: timing.problem,
                                saved: timing.cached == true)
                    }
                    MyDriversRow(store: store, open: store.nascarDriversPath.last == Self.mine && mode != .single) {
                        select(Self.mine)
                    }
                    SearchField(prompt: "Car number or driver", text: $store.nascarQuery, identifier: "driver-search")
                    let query = store.nascarQuery.trimmingCharacters(in: .whitespacesAndNewlines)
                    let found = all.filter { matches($0, query) }
                    if found.isEmpty { ContentUnavailableView.search(text: query) }
                    let pins = store.nascarPins[store.series] ?? []
                    let pinned = found.filter { pins.contains($0.carNumber) }
                    let rest = found.filter { !pins.contains($0.carNumber) }
                    if !pinned.isEmpty {
                        PageHeading("Pinned drivers")
                        grid(pinned, list: "pin", mode: mode, select: select)
                        if !rest.isEmpty { PageHeading("All drivers") }
                    }
                    grid(rest, list: "all", mode: mode, select: select)
                }
            }
            .refreshable { await store.loadNascarTiming(store.series) }
        } detail: { selected in
            let pins = store.nascarPins[store.series] ?? []
            let number = selected ?? drivers.first(where: { pins.contains($0.carNumber) })?.carNumber
            if selected == Self.mine {
                MyDriversScreen(store: store)
            } else if let driver = drivers.first(where: { $0.carNumber == number }) {
                DriverStats(row: driver, season: true, store: store)
            } else {
                ContentUnavailableView("Choose a driver", systemImage: "person")
            }
        }
    }

    private func grid(_ drivers: [any NascarDriver], list: String, mode: RacePaneLayout.Mode,
                      select: @escaping (String) -> Void) -> some View {
        // The id names the series and grid, so a card is never carried into another.
        let cards = drivers.map { (id: "\(store.series.rawValue)/\(list)/\($0.carNumber)", driver: $0) }
        return PictureGrid(minimum: 112) {
            ForEach(cards, id: \.id) { card in
                DriverCard(driver: card.driver, store: store,
                           open: store.nascarDriversPath.last == card.driver.carNumber && mode != .single) {
                    select(card.driver.carNumber)
                }
                .keepsPlace(card.id)
            }
        }
    }

    private func matches(_ driver: any NascarDriver, _ query: String) -> Bool {
        if query.isEmpty { return true }
        let number = query.hasPrefix("#") ? String(query.dropFirst()) : query
        if query.hasPrefix("#") || number.allSatisfy(\.isNumber) { return driver.carNumber == number }
        return driver.name.localizedStandardContains(query)
    }
}

/// A driver in the grid: the team's number art over the name, with the pin beside it.
private struct DriverCard: View {
    let driver: any NascarDriver
    let store: RaceStore
    let open: Bool
    let select: () -> Void

    var body: some View {
        let chase = (driver as? any ChaseMarked)?.highlight == true
        ZStack(alignment: .topTrailing) {
            Button(action: select) {
                VStack(alignment: .leading, spacing: 4) {
                    ArtPlate(number: driver.carNumber, store: store)
                        .frame(maxWidth: 70, minHeight: 40, alignment: .leading)
                    Text(driver.firstName)
                        .font(.tower(.footnote, .medium))
                        .foregroundStyle(RacePalette.quiet)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                    Text(([driver.lastName] + driver.markers).filter { !$0.isEmpty }.joined(separator: " "))
                        .font(.tower(.headline, .black))
                        .fixedSize(horizontal: false, vertical: true)
                    if chase {
                        Text("CHASE")
                            .font(.tower(.caption2, .black))
                            .foregroundStyle(.black)
                            .padding(.horizontal, 4)
                            .background(TowerFlag.amber, in: .rect(cornerRadius: 2))
                    }
                }
                .multilineTextAlignment(.leading)
                .padding(8)
                .padding(.top, 4)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .panel(open: open)
                .overlay(alignment: .top) {
                    (chase ? TowerFlag.amber : RacePalette.line).frame(height: 4).accessibilityHidden(true)
                }
                .contentShape(Rectangle())
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Car \(driver.carNumber), \(driver.name)\(chase ? ", in the Chase" : "")")
                .accessibilityAddTraits(open ? [.isButton, .isSelected] : .isButton)
            }
            .buttonStyle(.plain)
            PinButton(number: driver.carNumber, store: store)
                .padding(.top, 8)
        }
    }
}

/// The driver's season in the series on screen, from the server or the copy it last gave.
struct DriverSeason: View {
    let name: String
    let store: RaceStore
    @Environment(\.scenePhase) private var scenePhase

    private var id: String { FollowedDriver.id(for: name) }
    private var path: String { "drivers/follow/\(store.series.rawValue)/\(id)" }

    var body: some View {
        let card = store.card(path, as: FollowedAnswer.self)
        VStack(alignment: .leading, spacing: 8) {
            if let answer = card.value {
                let series = answer.drivers.first?.series.first { $0.seriesId == store.series.rawValue }
                AgeNote(what: "Season figures", date: card.checked, failed: card.problem != nil, reason: card.problem)
                if let series {
                    DriverFigures(series: series)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.leading, 17)
                        .padding(.trailing, 12)
                        .padding(.vertical, 8)
                        .panel(edge: RacePalette.line)
                } else {
                    NoteLine(unavailable(answer) ?? "No season figures for this driver.")
                }
            } else if let problem = card.problem {
                NoteLine("Season figures not read. \(problem)")
            } else if store.server != nil {
                ProgressView("Loading season…").frame(maxWidth: .infinity)
            }
        }
        .task(id: "\(scenePhase == .active) \(path)") {
            if scenePhase == .active { await load() }
        }
    }

    /// Says so when the server couldn't read this series, which isn't the driver having no figures.
    private func unavailable(_ answer: FollowedAnswer) -> String? {
        answer.unavailable.contains(store.series.rawValue) ? "Season figures aren't available right now." : nil
    }

    private func load() async {
        guard !id.isEmpty else { return }
        // Season figures change about once a week, so a recent answer is enough.
        let held = store.card(path, as: FollowedAnswer.self)
        if held.problem == nil, let value = held.value, unavailable(value) == nil, let checked = held.checked,
           Date.now.timeIntervalSince(checked) < 900 { return }
        await store.loadCard(path, as: FollowedAnswer.self, race: nil, from: "drivers/follow",
                             query: [URLQueryItem(name: "ids", value: id)], lacking: unavailable)
    }
}

struct PinButton: View {
    let number: String
    let store: RaceStore

    var body: some View {
        StarButton(number: number, pinned: store.nascarPins[store.series]?.contains(number) == true) { store.toggleNascarPin(number) }
    }
}

/// The team's number art, saved after its first download. Plain text until then.
struct NumberArt: View {
    let number: String
    let store: RaceStore
    let height: CGFloat
    var fallback = Font.title3.weight(.heavy)
    @State private var image: UIImage?

    var body: some View {
        Group {
            if let image = image ?? file.flatMap(store.numberArt.image) {
                Image(uiImage: image).resizable().scaledToFit()
            } else {
                Text("#\(number)").font(fallback.monospacedDigit())
            }
        }
        .frame(height: height)
        .accessibilityLabel("Car \(number)")
        .task(id: "\(store.series.rawValue)/\(number)/\(store.savedRevision)") { await load() }
    }

    private var file: URL? {
        guard let server = store.server, RaceServer.isSafeNumber(number) else { return nil }
        return server.nascarFile(store.series, "badges/\(number).png")
    }

    private func load() async {
        image = nil
        guard let server = store.server, let file else { return }
        let series = store.series
        await store.numberArt.load(file) {
            try await server.fetch("series/\(series.rawValue)/car-badges/\(number).png")
        } show: { image = $0 }
    }
}

/// Number art already read, so a row coming back into view asks neither the disk nor the server.
/// Art the server has none of is left alone until relaunch, or until the saved files change.
@MainActor
final class NumberArtMemory {
    private var held: [URL: (image: UIImage, written: Date)] = [:]
    private var missing: [URL: Date] = [:]

    func image(_ file: URL) -> UIImage? { held[file]?.image }

    func forget() {
        held = [:]
        missing = [:]
    }

    /// Shows what is in memory or on the phone, then asks the server if there is none or it is
    /// over a week old, as teams restyle their numbers.
    func load(_ file: URL, fetch: () async throws -> (Data, Int), show: (UIImage) -> Void) async {
        if held[file] == nil, let data = SavedCopies.read(file), let image = UIImage(data: data) {
            let written = try? file.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
            held[file] = (image, written ?? .distantPast)
        }
        if let saved = held[file] {
            show(saved.image)
            if saved.written.timeIntervalSinceNow > -7 * 24 * 3600 { return }
        }
        // The server also answers 404 when NASCAR is briefly out of reach, so "none" isn't for good.
        if let asked = missing[file], asked.timeIntervalSinceNow > -10 * 60 { return }
        guard let (data, status) = try? await fetch() else { return }
        // A lost signal or a server error is asked again; only "there is none" is remembered.
        if status == 404 { missing[file] = .now }
        guard status == 200, let image = UIImage(data: data) else { return }
        SavedCopies.write(data, to: file)
        held[file] = (image, .now)
        if !Task.isCancelled { show(image) }
    }
}
