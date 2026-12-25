import AVFoundation
import SwiftUI
import UserNotifications

@main
struct TelemetryDashApp: App {
    private let banners = ForegroundReminders()

    init() {
        UNUserNotificationCenter.current().delegate = banners
    }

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

/// Without this, iOS stays silent for a reminder that fires while the app is open.
final class ForegroundReminders: NSObject, UNUserNotificationCenterDelegate {
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter,
                                            willPresent notification: UNNotification) async
        -> UNNotificationPresentationOptions {
        [.banner, .sound]
    }
}

@MainActor
@Observable
final class RaceStore {
    enum Tab: Hashable {
        case timing, cars, schedule
    }

    var tab: Tab = .timing
    var series: Series {
        didSet {
            guard series != oldValue else { return }
            defaults.set(series.rawValue, forKey: Self.seriesKey)
            nascarPath = []
            nascarTimingPath = []
            nascarDriversPath = []
            nascarQuery = ""
            reminderProblem = nil
            // The radio's only button is on the IMSA timing tab.
            if series != .imsa { stopRadio() }
        }
    }
    private(set) var nascar: [Series: NascarWeekend] = [:]
    var nascarPath: [String] = []
    private(set) var nascarTiming: [Series: NascarTiming] = [:]
    var nascarTimingPath: [String] = []
    var nascarDriversPath: [String] = []
    var nascarQuery = ""
    /// Pinned car numbers, kept apart for each NASCAR series.
    private(set) var nascarPins: [Series: Set<String>] = [:]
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
    private(set) var radioProblem: String?
    private(set) var reminderProblem: String?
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
    private static let seriesKey = "series"
    private static let serverKey = "serverAddress"
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard, bundled: [RaceWeekend] = [], radioStream: URL? = nil) {
        self.defaults = defaults
        series = defaults.string(forKey: Self.seriesKey).flatMap(Series.init) ?? .imsa
        self.bundled = (bundled, radioStream)
        weekends = bundled
        self.radioStream = radioStream
        favorites = Set(defaults.stringArray(forKey: Self.favoritesKey) ?? [])
        for series in Series.allCases {
            nascarPins[series] = Set(defaults.stringArray(forKey: "pins.\(series.rawValue)") ?? [])
        }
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
        // Nothing chosen or cached from the previous server carries over.
        timingPath = []
        carsPath = []
        schedulePath = []
        nascarPath = []
        nascar = [:]
        nascarTimingPath = []
        nascarTiming = [:]
        nascarDriversPath = []
        weekendID = nil
        downloadProblem = nil
        serverStatus = nil
        GuideAssets.clearCache()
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
        fillRosters()
        savedRevision += 1
    }

    /// An event with no published entry list uses the roster from its saved guide.
    private func fillRosters() {
        guard let folder = server?.folder() else { return }
        for index in weekends.indices where weekends[index].entries.isEmpty {
            weekends[index].entries = GuideDownload.entries(weekends[index].id, in: folder)
                .sorted(by: CarEntry.listOrder)
        }
    }

    private func apply(_ season: Season) {
        weekends = season.weekends
        fillRosters()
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

    @discardableResult
    func refresh() async -> Bool {
        guard let server else { return false }
        do {
            let data = try await server.data("events")
            let season = try Season(feed: data)
            guard server == self.server else { return false }
            apply(season)
            await updateReminders()
            let folder = server.folder()
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try data.write(to: folder.appending(path: "season.json"), options: .atomic)
            serverStatus = "Connected · \(season.weekends.count) weekends"
            return true
        } catch {
            guard server == self.server else { return false }
            serverStatus = RaceServer.problem(error)
            return false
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

    /// The next NASCAR race weekend and its qualifying. A failure keeps what's on screen.
    func loadNascar(_ series: Series) async {
        guard series != .imsa, let server else { return }
        if nascar[series] == nil { nascar[series] = server.kept(series, "weekend.json") }
        var next = nascar[series] ?? NascarWeekend()
        // Standings outlast the schedule: in the off-season they are all there is.
        var chase = next.chase
        if let (data, status) = try? await server.response("chase/standings", series: series) {
            if status == 200 { chase = try? JSONDecoder().decode(NascarChase.self, from: data) }
            if status == 404 { chase = nil }
        }
        do {
            let (data, status) = try await server.response("schedule", series: series)
            if status == 200 {
                next.schedule = try JSONDecoder().decode(NascarSchedule.self, from: data)
                next.problem = nil
                let (body, found) = try await server.response("qualifying", series: series)
                if found == 200 {
                    next.qualifying = try JSONDecoder().decode(NascarQualifying.self, from: body)
                } else if found == 404 {
                    next.qualifying = nil
                }
            } else if status == 404, String(decoding: data, as: UTF8.self).contains("no upcoming race") {
                next = NascarWeekend(problem: "No upcoming race on the schedule yet.")
            } else {
                next.problem = RaceServer.problem(URLError(.badServerResponse))
            }
        } catch {
            if Task.isCancelled { return }
            next.problem = error is DecodingError
                ? "The server sent something this app can't read." : RaceServer.problem(error)
        }
        guard server == self.server else { return }
        next.chase = chase
        nascar[series] = next
        server.keep(next, series, "weekend.json")
        if next.problem == nil, let schedule = next.schedule {
            await updateReminders(series, with: schedule)
        }
    }

    /// One poll of a NASCAR series: the running order, or the last results between sessions.
    func loadNascarTiming(_ series: Series) async {
        guard series != .imsa, let server else { return }
        if nascarTiming[series] == nil { nascarTiming[series] = server.kept(series, "timing.json") }
        var next = nascarTiming[series] ?? NascarTiming()
        do {
            let decoder = JSONDecoder()
            let (data, code) = try await server.response("cards/pace-rankings", series: series)
            // 409 means nothing is running.
            guard code == 200 || code == 409 else { throw URLError(.badServerResponse) }
            var status: NascarStatus?
            var order: NascarOrder?
            var feedAge = 0.0
            var running = true
            if code == 200 {
                status = try decoder.decode(NascarStatus.self, from: data)
                order = try decoder.decode(NascarOrder.self, from: await server.data("overview", series: series))
                if status?.final == false {
                    let feed = try decoder.decode(NascarFeed.self, from: await server.fetch("live").0)
                    feedAge = feed.age
                    running = feed.isRunning(series)
                    // A practice or qualifying that has ended gives way to the last results.
                    if order?.mode == "practice", !running { order = nil }
                }
            }
            if let status, let order {
                next = NascarTiming(status: status, order: order, feedAge: feedAge, running: running)
            } else {
                let results = try decoder.decode(NascarResults.self,
                                                 from: await server.data("results", series: series))
                next = NascarTiming(results: results)
            }
        } catch {
            if Task.isCancelled { return }
            next.problem = error is DecodingError
                ? "The server sent something this app can't read." : RaceServer.problem(error)
        }
        guard server == self.server else { return }
        nascarTiming[series] = next
        server.keep(next, series, "timing.json")
    }

    func toggleNascarPin(_ number: String) {
        var pins = nascarPins[series] ?? []
        if !pins.insert(number).inserted { pins.remove(number) }
        nascarPins[series] = pins
        defaults.set(pins.sorted(), forKey: "pins.\(series.rawValue)")
    }

    /// Loads the series on screen, plus any other with a reminder that may need moving.
    func refreshNascar() async {
        await loadReminders()
        for series in Series.allCases
        where series == self.series || reminders.contains(where: { $0.hasPrefix(series.reminderPrefix) }) {
            await loadNascar(series)
        }
    }

    func save(_ weekend: RaceWeekend) async {
        guard let server, downloading == nil else { return }
        downloading = (weekend.id, 0)
        downloadProblem = nil
        // Taken now: the server in Settings can change while this runs.
        let key = savedKey(weekend)
        do {
            guard await refresh() else { throw URLError(.cannotConnectToHost) }
            if try await GuideDownload.save(for: weekend.id, from: server, progress: { [weak self] value in
                self?.downloading = (weekend.id, value)
            }) == nil {
                if server == self.server { downloadProblem = "The server has no spotter guide to save yet." }
            } else {
                defaults.set(true, forKey: key)
            }
        } catch {
            if server == self.server { downloadProblem = "Save stopped. Any earlier copy is unchanged." }
        }
        downloading = nil
        GuideAssets.clearCache()
        fillRosters()
        savedRevision += 1
    }

    func isStale(_ session: LiveFeed.Session, at now: Date) -> Bool {
        liveFailed || now.timeIntervalSince(session.updated) > 60
    }

    /// The saved copy this weekend uses, if it was saved.
    func saved(_ weekend: RaceWeekend) -> SavedGuide? {
        _ = savedRevision
        guard let folder = server?.folder(), defaults.bool(forKey: savedKey(weekend)) else { return nil }
        return GuideDownload.saved(weekend.id, in: folder) ?? GuideDownload.saved("daytona-2026", in: folder)
    }

    func removeSaved(_ weekend: RaceWeekend) {
        defaults.set(false, forKey: savedKey(weekend))
        if let folder = server?.folder() {
            let kept = weekends.filter { defaults.bool(forKey: savedKey($0)) }
            // The 2026 pictures stay while a saved weekend has no guide of its own.
            let shared = kept.contains {
                $0.id == "daytona-2026" || GuideDownload.saved($0.id, in: folder) == nil
            }
            for id in [weekend.id, "daytona-2026"] where id != "daytona-2026" || !shared {
                try? FileManager.default.removeItem(at: folder.appending(path: "guides/\(id)"))
            }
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
        await toggleReminder("\(weekend.id)/\(session.id)", title: weekend.name,
                             name: session.name, date: session.date)
    }

    func toggleReminder(_ id: String, session: NascarSchedule.Session, race: String) async {
        await toggleReminder(id, title: race, name: session.name, date: session.date)
    }

    private func toggleReminder(_ id: String, title: String, name: String, date: Date) async {
        let center = UNUserNotificationCenter.current()
        reminderProblem = nil
        if reminders.contains(id) {
            center.removePendingNotificationRequests(withIdentifiers: [id])
        } else if (try? await center.requestAuthorization(options: [.alert, .sound])) == true {
            await schedule(id, title: title, name: name, date: date)
        } else {
            reminderProblem = "Turn on notifications for this app in iOS Settings to get reminders."
        }
        await loadReminders()
    }

    private func schedule(_ id: String, title: String, name: String, date: Date) async {
        let seconds = date.timeIntervalSinceNow - 15 * 60
        guard seconds > 0 else { return }
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = "\(name) starts in 15 minutes."
        content.sound = .default
        content.userInfo = ["start": date.timeIntervalSince1970]
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false)
        try? await UNUserNotificationCenter.current()
            .add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
    }

    /// Moves or drops reminders when a fresh schedule disagrees with them.
    private func updateReminders() async {
        let center = UNUserNotificationCenter.current()
        for request in await center.pendingNotificationRequests() where !request.identifier.hasPrefix("nascar:") {
            let weekend = weekends.first { request.identifier.hasPrefix($0.id + "/") }
            let session = weekend.flatMap { found in
                found.sessions.first { "\(found.id)/\($0.id)" == request.identifier }
            }
            let start = request.content.userInfo["start"] as? Double
            if session?.hasPublishedTime == true, start == session?.date.timeIntervalSince1970 { continue }
            center.removePendingNotificationRequests(withIdentifiers: [request.identifier])
            if let weekend, let session, session.hasPublishedTime {
                await schedule(request.identifier, title: weekend.name, name: session.name, date: session.date)
            }
        }
        await loadReminders()
    }

    private func updateReminders(_ series: Series, with weekend: NascarSchedule) async {
        let center = UNUserNotificationCenter.current()
        let sessions = Dictionary(weekend.reminders(for: series).map { ($0.id, $0.session) },
                                  uniquingKeysWith: { first, _ in first })
        for request in await center.pendingNotificationRequests()
        where request.identifier.hasPrefix(series.reminderPrefix) {
            let session = sessions[request.identifier]
            if let session, !session.cancelled, session.hasTime,
               request.content.userInfo["start"] as? Double == session.date.timeIntervalSince1970 { continue }
            center.removePendingNotificationRequests(withIdentifiers: [request.identifier])
            if let session, !session.cancelled, session.hasTime {
                await schedule(request.identifier, title: weekend.raceName, name: session.name, date: session.date)
            }
        }
        await loadReminders()
    }

    func toggleRadio() {
        radioProblem = nil
        if radioPlaying {
            stopRadio()
        } else if let radioStream {
            try? AVAudioSession.sharedInstance().setCategory(.playback)
            try? AVAudioSession.sharedInstance().setActive(true)
            // A new player each time starts at the live point rather than where it paused.
            let player = AVPlayer(url: radioStream)
            self.player = player
            player.play()
            radioPlaying = true
            Task { await watch(player) }
        }
    }

    private func stopRadio() {
        player?.pause()
        player = nil
        radioPlaying = false
    }

    /// Resets the button after a phone call, a failed stream or a long dropout.
    private func watch(_ watched: AVPlayer) async {
        var waiting = 0
        while player === watched {
            try? await Task.sleep(for: .seconds(1))
            guard player === watched else { return }
            waiting = watched.timeControlStatus == .playing ? 0 : waiting + 1
            if watched.currentItem?.status == .failed || watched.timeControlStatus == .paused || waiting > 20 {
                stopRadio()
                radioProblem = "The radio stopped. Tap Play to reconnect."
            }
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
            Group {
                if store.series == .imsa {
                    RaceTiming(store: store, openSettings: openSettings)
                } else {
                    NascarTimingScreen(store: store, openSettings: openSettings)
                }
            }
                .tabItem { Label("Timing", systemImage: "stopwatch") }
                .tag(RaceStore.Tab.timing)

            if let weekend = store.carsWeekend {
                Group {
                    if store.series == .imsa {
                        RaceCars(weekend: weekend, archive: store.archive, store: store, openSettings: openSettings)
                    } else {
                        NascarDriversScreen(store: store, openSettings: openSettings)
                    }
                }
                    .tabItem { Label(store.series == .imsa ? "Cars" : "Drivers", systemImage: "car") }
                    .tag(RaceStore.Tab.cars)
            }

            Group {
                if store.series == .imsa {
                    RaceSchedule(weekends: store.weekends, store: store, openSettings: openSettings)
                } else {
                    NascarScheduleScreen(store: store, openSettings: openSettings)
                }
            }
                .tabItem { Label("Schedule", systemImage: "calendar") }
                .tag(RaceStore.Tab.schedule)
        }
        .tint(RacePalette.critical)
        .task(id: scenePhase == .active) {
            if scenePhase == .active { await store.refresh() }
        }
        .task { await store.loadReminders() }
        // NASCAR is re-read each minute while shown, so live qualifying and time changes appear.
        .task(id: "\(scenePhase == .active) \(store.series) \(store.server?.base.absoluteString ?? "")") {
            guard scenePhase == .active else { return }
            await store.refreshNascar()
            while store.series != .imsa, !Task.isCancelled {
                try? await Task.sleep(for: .seconds(60))
                if !Task.isCancelled { await store.loadNascar(store.series) }
            }
        }
        .task(id: "\(scenePhase == .active) \(store.series) \(store.server?.base.absoluteString ?? "")") {
            while scenePhase == .active, store.series != .imsa, store.server != nil, !Task.isCancelled {
                await store.loadNascarTiming(store.series)
                let live = store.nascarTiming[store.series]?.isLive == true
                try? await Task.sleep(for: .seconds(live ? 10 : 60))
            }
        }
        // Live timing is only fetched while the app is on screen.
        .task(id: "\(scenePhase == .active) \(store.series) \(store.server?.base.absoluteString ?? "")") {
            while scenePhase == .active, store.series == .imsa, store.server != nil, !Task.isCancelled {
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
