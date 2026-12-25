import SwiftUI

/// The field from the session on screen, or from the last race.
struct NascarDriversScreen: View {
    @Bindable var store: RaceStore
    let openSettings: () -> Void

    private var drivers: [any NascarDriver] {
        let timing = store.nascarTiming[store.series]
        let rows: [any NascarDriver] = timing?.order?.rows ?? timing?.results?.rows ?? []
        return rows.sorted { (Int($0.carNumber) ?? .max, $0.carNumber) < (Int($1.carNumber) ?? .max, $1.carNumber) }
    }

    var body: some View {
        RaceBrowser(title: "Drivers", series: $store.series, path: $store.nascarDriversPath,
                    openSettings: openSettings) { mode, select in
            RaceScroll(spacing: 8, margin: 10, remember: store.scrollMemory("drivers")) {
                let all = drivers
                if all.isEmpty {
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
                        AgeNote(what: "Drivers", date: timing.asOf, failed: timing.problem != nil)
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
            if let driver = drivers.first(where: { $0.carNumber == number }) {
                DriverStats(row: driver, store: store)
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

struct PinButton: View {
    let number: String
    let store: RaceStore

    var body: some View {
        let pinned = store.nascarPins[store.series]?.contains(number) == true
        Button {
            store.toggleNascarPin(number)
        } label: {
            Image(systemName: pinned ? "star.fill" : "star")
                .foregroundStyle(pinned ? RacePalette.critical : RacePalette.quiet)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(pinned ? "Unpin car \(number)" : "Pin car \(number)")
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
            if let image {
                Image(uiImage: image).resizable().scaledToFit()
            } else {
                Text("#\(number)").font(fallback.monospacedDigit())
            }
        }
        .frame(height: height)
        .accessibilityLabel("Car \(number)")
        .task(id: "\(store.series.rawValue)/\(number)/\(store.savedRevision)") { await load() }
    }

    private func load() async {
        image = nil
        guard let server = store.server, RaceServer.isSafeNumber(number) else { return }
        let series = store.series
        let file = server.nascarFile(series, "badges/\(number).png")
        let saved = UIImage(contentsOfFile: file.path)
        image = saved
        // Teams restyle their numbers, so saved art is fetched again after a week.
        let written = try? file.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
        if saved != nil, let written, written.timeIntervalSinceNow > -7 * 24 * 3600 { return }
        if let data = try? await server.data("car-badges/\(number).png", series: series),
                  let fetched = UIImage(data: data), !Task.isCancelled {
            server.keep(data, at: file)
            image = fetched
        }
    }
}
