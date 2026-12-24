import SwiftUI

@main
struct TelemetryDashApp: App {
    var body: some Scene {
        WindowGroup {
            if let weekends = Self.weekends {
                RaceDashboard(weekends: weekends)
            } else {
                ContentUnavailableView("Weekend data unavailable", systemImage: "calendar.badge.exclamationmark")
            }
        }
    }

    private static let weekends: [RaceWeekend]? = {
        guard let url = Bundle.main.url(forResource: "daytona-weekend", withExtension: "json"),
              let data = try? Data(contentsOf: url) else { return nil }
        return try? WeekendFixtures.load(daytonaArchive: data)
    }()
}

@Observable
final class RaceStore {
    enum Tab: Hashable {
        case timing, cars, schedule
    }

    var tab: Tab = .timing
    var weekendID = "daytona-2026"
    var schedulePath: [String] = []
    var carsPath: [CarEntry] = []
    var timingPath: [CarEntry] = []
    var query = ""
    var timingClass: RaceClass?
    var carsClass: RaceClass?
    var favorites: Set<String> {
        didSet { defaults.set(favorites.sorted(), forKey: Self.favoritesKey) }
    }
    var timingConnected = true
    // Held here so the guide stays open when folding swaps the layout.
    var showsGuide = false

    private static let favoritesKey = "favoriteCars"
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        favorites = Set(defaults.stringArray(forKey: Self.favoritesKey) ?? [])
    }

    func browse(_ weekend: RaceWeekend) {
        weekendID = weekend.id
        carsPath = []
        carsClass = nil
        query = ""
        tab = .cars
    }

    func toggleFavorite(_ entry: CarEntry) {
        if !favorites.insert(entry.number).inserted {
            favorites.remove(entry.number)
        }
    }
}

struct RaceDashboard: View {
    let weekends: [RaceWeekend]
    @State private var store = RaceStore()
    @State private var showsSettings = false

    private var daytona: RaceWeekend { weekends[0] }
    private var selectedWeekend: RaceWeekend {
        weekends.first { $0.id == store.weekendID } ?? daytona
    }

    var body: some View {
        @Bindable var store = store

        TabView(selection: $store.tab) {
            RaceTiming(weekend: daytona, store: store, openSettings: openSettings)
                .tabItem { Label("Timing", systemImage: "stopwatch") }
                .tag(RaceStore.Tab.timing)

            RaceCars(weekend: selectedWeekend, archive: daytona, store: store, openSettings: openSettings)
                .tabItem { Label("Cars", systemImage: "car") }
                .tag(RaceStore.Tab.cars)

            RaceSchedule(weekends: weekends, store: store, openSettings: openSettings)
                .tabItem { Label("Schedule", systemImage: "calendar") }
                .tag(RaceStore.Tab.schedule)
        }
        .tint(RacePalette.critical)
        .sheet(isPresented: $store.showsGuide) {
            if let url = GuideAssets.pdf {
                NavigationStack {
                    GuidePDF(url: url)
                        .navigationTitle("Spotter guide")
                        .navigationBarTitleDisplayMode(.inline)
                        .toolbar {
                            ToolbarItem(placement: .confirmationAction) {
                                Button("Done") { store.showsGuide = false }
                            }
                        }
                }
                .tint(RacePalette.critical)
            }
        }
        .sheet(isPresented: $showsSettings) {
            NavigationStack {
                Form {
                    Section("Timing demo") {
                        Toggle("Simulated connection", isOn: $store.timingConnected)
                    }
                    Section("IMSA Radio") {
                        Link("Open official player", destination: URL(string: "https://www.imsa.com/imsa-radio")!)
                    }
                }
                .navigationTitle("Settings")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done") { showsSettings = false }
                    }
                }
            }
            .tint(RacePalette.critical)
        }
    }

    private func openSettings() {
        showsSettings = true
    }
}
