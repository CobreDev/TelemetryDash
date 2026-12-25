import SwiftUI

// What helps at the track: finding a car by its number, and the radio frequencies to listen to.

/// The screens in the trackside menu.
enum Trackside: String, Identifiable, CaseIterable {
    case catchUp, spot, scanner, map

    var id: String { rawValue }

    var title: String {
        switch self {
        case .catchUp: "Catch me up"
        case .spot: "Spot the car"
        case .scanner: "Scanner"
        case .map: "Venue map"
        }
    }

    var symbol: String {
        switch self {
        case .catchUp: "clock.arrow.circlepath"
        case .spot: "car.side"
        case .scanner: "antenna.radiowaves.left.and.right"
        case .map: "map"
        }
    }

    /// Only Catch me up has anything for NASCAR.
    static func offered(for sport: Sport) -> [Trackside] { sport == .imsa ? allCases : [.catchUp] }
}

struct TracksideSheet: View {
    let screen: Trackside
    let store: RaceStore

    var body: some View {
        NavigationStack {
            Group {
                switch screen {
                case .catchUp: CatchUpScreen(store: store)
                case .spot: SpotScreen(store: store)
                case .scanner: ScannerScreen(store: store)
                case .map: VenueMapScreen(store: store)
                }
            }
            .navigationTitle(screen.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { store.trackside = nil }
                }
            }
        }
        .tint(RacePalette.critical)
    }
}

extension RaceWeekend {
    /// Cars whose number is what was typed, else those it begins.
    func spot(_ typed: String) -> [CarEntry] {
        guard !typed.isEmpty else { return [] }
        let exact = entries.filter { $0.number == typed }
        return exact.isEmpty ? entries.filter { $0.number.hasPrefix(typed) } : exact
    }
}

struct SpotScreen: View {
    let store: RaceStore
    @State private var number = ""
    @FocusState private var typing: Bool

    var body: some View {
        RaceScroll(spacing: 8, margin: 10) {
            let _ = store.savedRevision
            let scanner = store.scanner
            TextField("Number", text: $number)
                .keyboardType(.numberPad)
                .focused($typing)
                .font(.system(size: 44, weight: .black).monospacedDigit())
                .multilineTextAlignment(.center)
                .padding(.vertical, 6)
                .panel(edge: RacePalette.line)
                .accessibilityIdentifier("spot-number")
            if let weekend = store.carsWeekend {
                Text(weekend.name).font(.tower(.footnote, .medium)).foregroundStyle(RacePalette.quiet)
                let found = weekend.spot(number)
                if !number.isEmpty, found.isEmpty {
                    NoteLine("No car \(number) on this entry list.")
                    channels(of: number, on: scanner.value)
                        .padding(.leading, 17)
                }
                ForEach(found) { car($0, in: weekend, scanner: scanner.value) }
            } else {
                NoteLine("No entry list on this phone.")
                channels(of: number, on: scanner.value)
                    .padding(.leading, 17)
            }
            if scanner.value?.channels.isEmpty == false {
                Text("Channels are from your own scanner list.").font(.footnote).foregroundStyle(RacePalette.quiet)
                ScannerAge(card: scanner)
            }
        }
        .onAppear { typing = true }
        .task { await store.loadScanner() }
    }

    /// The car's channels on the owner's list; nothing until there is a list.
    @ViewBuilder private func channels(of number: String, on list: ScannerList?) -> some View {
        if let list, !list.channels.isEmpty, !number.isEmpty {
            let found = list.channels(for: number)
            if found.isEmpty {
                Label("Not on your scanner list", systemImage: "antenna.radiowaves.left.and.right.slash")
                    .font(.subheadline)
            }
            ForEach(found) { ScannerChannelRow(channel: $0) }
        }
    }

    private func car(_ car: CarEntry, in weekend: RaceWeekend, scanner: ScannerList?) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            NumberPlate(number: car.number, raceClass: car.classId, style: .largeTitle)
            if let art = GuideAssets.image(for: car, weekend: weekend, archive: store.archive) {
                Image(uiImage: art.image)
                    .resizable()
                    .scaledToFit()
                    .frame(maxWidth: .infinity)
                    .padding(6)
                    .background(.white, in: .rect(cornerRadius: 6))
                    .accessibilityLabel("Livery for car \(car.number)")
                Text("\(art.guide == weekend.id ? weekend.name : store.archive?.name ?? "Earlier") spotter guide")
                    .font(.caption)
                    .foregroundStyle(RacePalette.quiet)
            } else {
                Label("No livery picture on this phone. Save the weekend while you have signal.", systemImage: "photo")
                    .font(.subheadline)
            }
            channels(of: car.number, on: scanner)
            Text("\(car.classId.title) · \(car.team)").font(.tower(.headline, .bold))
            Text(car.vehicle).font(.tower(.subheadline, .semibold))
            Text(car.drivers.joined(separator: ", "))
                .font(.tower(.footnote, .medium))
                .foregroundStyle(RacePalette.quiet)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.leading, 17)
        .padding(.trailing, 12)
        .padding(.vertical, 10)
        .panel(edge: car.classId.color)
    }
}

/// A frequency and where it was published. Nothing goes on this list without a source.
struct ScannerFrequency: Identifiable {
    let name: String
    let frequency: String
    var code: String?
    let source: String
    let url: URL

    var id: String { name }

    private static let rules = URL(string: "https://www.imsa.com/wp-content/uploads/sites/32/2026/06/17/2026-IMSA-SPORTING-REGULATIONS-and-SSR-IWSC-Blackline-061726.pdf")!
    private static let fanGuide = URL(string: "https://www.daytonainternationalspeedway.com/dis-fanguide/")!

    static let published = [
        ScannerFrequency(name: "IMSA race control", frequency: "461.2000 MHz", code: "Analog, DPL 432",
                         source: "IMSA 2026 Sporting Regulations", url: rules),
        ScannerFrequency(name: "IMSA race control, backup", frequency: "464.6000 MHz", code: "Analog, DPL 631",
                         source: "IMSA 2026 Sporting Regulations", url: rules),
        ScannerFrequency(name: "Daytona track public address", frequency: "107.9 FM",
                         source: "Daytona International Speedway fan guide", url: fanGuide)
    ]
}

/// The owner's list and the published frequencies, never on screen together.
struct ScannerScreen: View {
    let store: RaceStore
    @State private var published = false
    @State private var query = ""
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        RaceScroll(spacing: 8, margin: 10) {
            Picker("Frequencies", selection: $published) {
                Text("Your list").tag(false)
                Text("Published").tag(true)
            }
            .pickerStyle(.segmented)
            if published { official } else { ScannerListSection(store: store, query: $query) }
        }
        .refreshable { await store.loadScanner() }
        .task(id: scenePhase == .active) { if scenePhase == .active { await store.loadScanner() } }
    }

    @ViewBuilder private var official: some View {
        ForEach(ScannerFrequency.published) { item in
            VStack(alignment: .leading, spacing: 2) {
                Text(item.name).font(.tower(.headline, .bold))
                Text(item.frequency).font(.tower(.title, .black)).monospacedDigit().textSelection(.enabled)
                if let code = item.code { Text(code).font(.tower(.subheadline, .semibold)) }
                Link(destination: item.url) {
                    Label(item.source, systemImage: "arrow.up.right").font(.footnote)
                }
                .frame(minHeight: 44)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.leading, 17)
            .padding(.trailing, 12)
            .padding(.top, 10)
            .panel(edge: RacePalette.line)
        }
        NoteLine("Not yet confirmed: taken from search results on Dec 25, 2026. Open the sources and confirm at the track, as 2027 rules may differ. Team radios aren't listed here.")
    }
}
