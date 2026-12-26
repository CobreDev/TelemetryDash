import SwiftUI

// What helps at the track.

/// The screens with their own toolbar button.
enum Trackside: String, Identifiable, CaseIterable {
    case catchUp, map

    var id: String { rawValue }

    var title: String {
        switch self {
        case .catchUp: "Catch me up"
        case .map: "Venue map"
        }
    }

    var symbol: String {
        switch self {
        case .catchUp: "clock.arrow.circlepath"
        case .map: "map"
        }
    }

    /// Only Catch me up has anything for NASCAR. The map goes only once the server has said it has
    /// none and none is saved; `serverHasMap` is nil while that isn't known.
    static func offered(for sport: Sport, savedMap: Bool, serverHasMap: Bool?) -> [Trackside] {
        sport == .imsa && (savedMap || serverHasMap != false) ? allCases : [.catchUp]
    }
}

struct TracksideSheet: View {
    let screen: Trackside
    let store: RaceStore

    var body: some View {
        NavigationStack {
            Group {
                switch screen {
                case .catchUp: CatchUpScreen(store: store)
                case .map: VenueMapScreen(store: store)
                }
            }
            .navigationTitle(screen.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                RadioToolbarItem(store: store)
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { store.trackside = nil }
                }
            }
        }
        .tint(RacePalette.critical)
    }
}
