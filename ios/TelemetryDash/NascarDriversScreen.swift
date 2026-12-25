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
            RaceScroll {
                let all = drivers
                if all.isEmpty {
                    if store.server == nil {
                        ContentUnavailableView("No server", systemImage: "network.slash",
                                               description: Text("Add your server in Settings to see NASCAR."))
                    } else if let problem = store.nascarTiming[store.series]?.problem {
                        ContentUnavailableView("No drivers", systemImage: "person", description: Text(problem))
                    } else {
                        ProgressView("Loading…").frame(maxWidth: .infinity)
                    }
                } else {
                    if let timing = store.nascarTiming[store.series] {
                        AgeNote(what: "Drivers", date: timing.asOf, failed: timing.problem != nil)
                    }
                    HStack(spacing: 8) {
                        Image(systemName: "magnifyingglass")
                            .foregroundStyle(RacePalette.quiet)
                            .accessibilityHidden(true)
                        TextField("Car number or driver", text: $store.nascarQuery)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .accessibilityIdentifier("driver-search")
                        if !store.nascarQuery.isEmpty {
                            Button("Clear search", systemImage: "xmark.circle.fill") { store.nascarQuery = "" }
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
                    let query = store.nascarQuery.trimmingCharacters(in: .whitespacesAndNewlines)
                    let found = all.filter { matches($0, query) }
                    if found.isEmpty { ContentUnavailableView.search(text: query) }
                    ForEach(found, id: \.carNumber) { driver in
                        HStack(spacing: 4) {
                            Button {
                                select(driver.carNumber)
                            } label: {
                                RaceRow {
                                    NumberArt(number: driver.carNumber, store: store, height: 32)
                                    Text(driver.name).font(.headline)
                                }
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("Car \(driver.carNumber), \(driver.name)")
                            .openRow(store.nascarDriversPath.last == driver.carNumber, in: mode)
                            PinButton(number: driver.carNumber, store: store)
                        }
                        Divider()
                    }
                }
            }
            .refreshable { await store.loadNascarTiming(store.series) }
        } detail: { number in
            if let driver = drivers.first(where: { $0.carNumber == number }) {
                DriverStats(row: driver, store: store)
            } else {
                ContentUnavailableView("Choose a driver", systemImage: "person")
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
