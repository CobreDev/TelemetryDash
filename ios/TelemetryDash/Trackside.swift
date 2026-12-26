import SwiftUI

// What helps at the track: finding a car by its number.

/// The screens in the trackside menu.
enum Trackside: String, Identifiable, CaseIterable {
    case catchUp, spot, map

    var id: String { rawValue }

    var title: String {
        switch self {
        case .catchUp: "Catch me up"
        case .spot: "Spot the car"
        case .map: "Venue map"
        }
    }

    var symbol: String {
        switch self {
        case .catchUp: "clock.arrow.circlepath"
        case .spot: "car.side"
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
                if !number.isEmpty, found.isEmpty { NoteLine("No car \(number) on this entry list.") }
                ForEach(found) { car($0, in: weekend) }
            } else {
                NoteLine("No entry list on this phone.")
            }
        }
        .onAppear { typing = true }
    }

    private func car(_ car: CarEntry, in weekend: RaceWeekend) -> some View {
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
