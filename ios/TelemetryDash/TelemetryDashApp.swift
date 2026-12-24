import AVFoundation
import SwiftUI
import UserNotifications

@main
struct TelemetryDashApp: App {
    var body: some Scene {
        WindowGroup {
            if let bundled = Self.bundled {
                RaceDashboard(bundled: bundled.weekends, radioStream: bundled.radio)
            } else {
                ContentUnavailableView("Weekend data unavailable", systemImage: "calendar.badge.exclamationmark")
            }
        }
    }

    private static let bundled: (weekends: [RaceWeekend], radio: URL?)? = {
        guard let url = Bundle.main.url(forResource: "daytona-weekend", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let weekends = try? WeekendFixtures.load(daytonaArchive: data) else { return nil }
        return (weekends, WeekendFixtures.radioStream(daytonaArchive: data))
    }()
}

@MainActor
@Observable
final class RaceStore {
    enum Tab: Hashable {
        case timing, cars, schedule
    }

    var tab: Tab = .timing
    /// The weekend chosen in Schedule; until then Cars follows the next one with an entry list.
    var weekendID: String?
    private(set) var weekends: [RaceWeekend]
    private(set) var radioStream: URL?
    private(set) var server: RaceServer?
    /// What the last server request said, shown in Settings.
    private(set) var serverStatus: String?
    private(set) var live: LiveFeed?
    private(set) var liveFailed = false
    private(set) var downloading: (weekend: String, progress: Double)?
    private(set) var downloadProblem: String?
    /// Bumped after saved files change, so views read them again.
    private(set) var savedRevision = 0
    private(set) var reminders: Set<String> = []
    private(set) var radioPlaying = false
    private var player: AVPlayer?
    private let bundled: (weekends: [RaceWeekend], radio: URL?)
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
    var guide: (url: URL, page: Int?)?

    private static let favoritesKey = "favoriteCars"
    private static let serverKey = "serverAddress"
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard, bundled: [RaceWeekend] = [], radioStream: URL? = nil) {
        self.defaults = defaults
        self.bundled = (bundled, radioStream)
        weekends = bundled
        self.radioStream = radioStream
        favorites = Set(defaults.stringArray(forKey: Self.favoritesKey) ?? [])
        use(RaceServer(serverAddress))
    }

    var serverAddress: String { defaults.string(forKey: Self.serverKey) ?? "" }
    var archive: RaceWeekend? { weekends.first { $0.id == "daytona-2026" } }

    /// The current or next weekend that has not finished.
    func upcoming(at now: Date = .now) -> RaceWeekend? {
        weekends.filter { $0.ends > now }.min { $0.ends < $1.ends }
    }

    var carsWeekend: RaceWeekend? {
        weekends.first { $0.id == weekendID }
            ?? weekends.filter { $0.ends > .now && !$0.entries.isEmpty }.min { $0.ends < $1.ends }
            ?? weekends.first
    }

    private func use(_ server: RaceServer?) {
        self.server = server
        live = nil
        liveFailed = false
        weekends = bundled.weekends
        radioStream = bundled.radio
        GuideAssets.savedFolder = server?.folder()
        // The last copy from this server works without a signal.
        if let file = server?.folder().appending(path: "season.json"),
           let data = try? Data(contentsOf: file), let season = try? Season(feed: data) {
            apply(season)
        }
        savedRevision += 1
    }

    private func apply(_ season: Season) {
        weekends = season.weekends
        radioStream = season.radioStream ?? bundled.radio
    }

    /// Fetches the season from the address in Settings and keeps a copy.
    func connect(to address: String) async {
        let trimmed = address.trimmingCharacters(in: .whitespacesAndNewlines)
        defaults.set(trimmed, forKey: Self.serverKey)
        let next = RaceServer(trimmed)
        if next != server { use(next) }
        guard next != nil else {
            serverStatus = trimmed.isEmpty ? nil : "That address isn't valid."
            return
        }
        serverStatus = "Connecting…"
        await refresh()
    }

    func refresh() async {
        guard let server else { return }
        do {
            let data = try await server.data("events")
            let season = try Season(feed: data)
            guard server == self.server else { return }
            apply(season)
            let folder = server.folder()
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try? data.write(to: folder.appending(path: "season.json"), options: .atomic)
            serverStatus = "Connected · \(season.weekends.count) weekends"
        } catch {
            guard server == self.server else { return }
            serverStatus = RaceServer.problem(error)
        }
    }

    /// One poll of live timing. A failure keeps the last standings on screen.
    func pollLive() async {
        guard let server else { return }
        do {
            let feed = try JSONDecoder().decode(LiveFeed.self, from: await server.data("live"))
            guard server == self.server else { return }
            live = feed
            liveFailed = false
        } catch {
            if !Task.isCancelled { liveFailed = true }
        }
    }

    func save(_ weekend: RaceWeekend) async {
        guard let server, downloading == nil else { return }
        downloading = (weekend.id, 0)
        downloadProblem = nil
        do {
            await refresh()
            if try await GuideDownload.save(for: weekend.id, from: server, progress: { [weak self] value in
                self?.downloading = (weekend.id, value)
            }) == nil {
                downloadProblem = "The server has no spotter guide to save yet."
            } else {
                defaults.set(true, forKey: savedKey(weekend))
            }
        } catch {
            downloadProblem = "Save stopped. Any earlier copy is unchanged."
        }
        downloading = nil
        GuideAssets.clearCache()
        savedRevision += 1
    }

    /// The saved copy this weekend uses, if it was saved.
    func saved(_ weekend: RaceWeekend) -> SavedGuide? {
        _ = savedRevision
        guard let folder = server?.folder(), defaults.bool(forKey: savedKey(weekend)) else { return nil }
        return GuideDownload.saved(weekend.id, in: folder) ?? GuideDownload.saved("daytona-2026", in: folder)
    }

    func removeSaved(_ weekend: RaceWeekend) {
        defaults.set(false, forKey: savedKey(weekend))
        // The pictures may be shared, so they go only when no saved weekend is left using them.
        if let folder = server?.folder(), !weekends.contains(where: { defaults.bool(forKey: savedKey($0)) }) {
            try? FileManager.default.removeItem(at: folder.appending(path: "guides"))
            GuideAssets.clearCache()
        }
        savedRevision += 1
    }

    private func savedKey(_ weekend: RaceWeekend) -> String {
        "saved|\(server?.base.absoluteString ?? "")|\(weekend.id)"
    }

    func loadReminders() async {
        let pending = await UNUserNotificationCenter.current().pendingNotificationRequests()
        reminders = Set(pending.map(\.identifier))
    }

    /// Turns a 15-minute warning for a session on or off.
    func toggleReminder(_ session: RaceSession, in weekend: RaceWeekend) async {
        let center = UNUserNotificationCenter.current()
        let id = "\(weekend.id)/\(session.id)"
        if reminders.contains(id) {
            center.removePendingNotificationRequests(withIdentifiers: [id])
        } else if (try? await center.requestAuthorization(options: [.alert, .sound])) == true {
            let content = UNMutableNotificationContent()
            content.title = weekend.name
            content.body = "\(session.name) starts in 15 minutes."
            content.sound = .default
            let seconds = session.date.timeIntervalSinceNow - 15 * 60
            guard seconds > 0 else { return }
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false)
            try? await center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
        }
        await loadReminders()
    }

    func toggleRadio() {
        if radioPlaying {
            player?.pause()
            player = nil
            radioPlaying = false
        } else if let radioStream {
            try? AVAudioSession.sharedInstance().setCategory(.playback)
            try? AVAudioSession.sharedInstance().setActive(true)
            // A new player each time starts at the live point rather than where it paused.
            player = AVPlayer(url: radioStream)
            player?.play()
            radioPlaying = true
        }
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
    @State private var store: RaceStore
    @State private var showsSettings = false
    @State private var address = ""
    @Environment(\.scenePhase) private var scenePhase

    init(bundled: [RaceWeekend], radioStream: URL?) {
        _store = State(initialValue: RaceStore(bundled: bundled, radioStream: radioStream))
    }

    var body: some View {
        @Bindable var store = store

        TabView(selection: $store.tab) {
            RaceTiming(store: store, openSettings: openSettings)
                .tabItem { Label("Timing", systemImage: "stopwatch") }
                .tag(RaceStore.Tab.timing)

            if let weekend = store.carsWeekend {
                RaceCars(weekend: weekend, archive: store.archive, store: store, openSettings: openSettings)
                    .tabItem { Label("Cars", systemImage: "car") }
                    .tag(RaceStore.Tab.cars)
            }

            RaceSchedule(weekends: store.weekends, store: store, openSettings: openSettings)
                .tabItem { Label("Schedule", systemImage: "calendar") }
                .tag(RaceStore.Tab.schedule)
        }
        .tint(RacePalette.critical)
        .task { await store.refresh() }
        .task { await store.loadReminders() }
        // Live timing is only fetched while the app is on screen.
        .task(id: "\(scenePhase == .active) \(store.server?.base.absoluteString ?? "")") {
            while scenePhase == .active, store.server != nil, !Task.isCancelled {
                await store.pollLive()
                try? await Task.sleep(for: .seconds(10))
            }
        }
        .sheet(isPresented: $store.showsGuide) {
            if let guide = store.guide {
                NavigationStack {
                    GuidePDF(url: guide.url, page: guide.page)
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
                    Section("TelemetryDash server") {
                        TextField("192.168.1.20:8080", text: $address)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                            .submitLabel(.go)
                            .onSubmit { connect() }
                            .accessibilityLabel("Server address")
                        Button("Test connection") { connect() }
                        if let status = store.serverStatus {
                            Text(status).font(.footnote)
                        }
                    }
                    if store.server == nil {
                        Section("Timing demo") {
                            Toggle("Simulated connection", isOn: $store.timingConnected)
                        }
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

    private func connect() {
        Task { await store.connect(to: address) }
    }

    private func openSettings() {
        address = store.serverAddress
        showsSettings = true
    }
}
