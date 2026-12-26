import SwiftUI
import UIKit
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
    /// The row at the top of each list. Not observed: scrolling must not redraw the screen.
    @ObservationIgnored private var scrolled: [String: String] = [:]
    var series: Series {
        didSet {
            guard series != oldValue else { return }
            shownSeries.formUnion([oldValue, series])
            defaults.set(series.rawValue, forKey: Self.seriesKey)
            if series != .imsa { defaults.set(series.rawValue, forKey: Self.nascarKey) }
            closeNascarPages()
            reminderProblem = nil
            nascarSaveProblem = [:]
        }
    }
    var sport: Sport {
        get { series == .imsa ? .imsa : .nascar }
        set {
            guard newValue != sport else { return }
            series = newValue == .imsa ? .imsa : nascarChoice ?? nascarSeries
        }
    }
    /// The NASCAR series picked in the menu; nil leaves the pick to the server.
    private(set) var nascarChoice: Series? {
        didSet { defaults.set(nascarChoice?.rawValue, forKey: Self.choiceKey) }
    }

    /// From the menu's NASCAR list, which also switches over from IMSA.
    func chooseNascar(_ choice: Series?) {
        nascarChoice = choice
        series = choice ?? (series == .imsa ? nascarSeries : series)
        guard choice == nil else { return }
        // Asked to follow the server, so nothing left open holds the series.
        closeNascarPages()
        Task { await followHome() }
    }

    private func closeNascarPages() {
        nascarPath = []
        nascarTimingPath = []
        nascarDriversPath = []
        nascarQuery = ""
    }

    /// The NASCAR series last shown, for going back to it before the server answers.
    private var nascarSeries: Series {
        defaults.string(forKey: Self.nascarKey).flatMap(Series.init) ?? .cup
    }
    private(set) var nascar: [Series: NascarWeekend] = [:]
    var nascarPath: [String] = []
    private(set) var nascarTiming: [Series: NascarTiming] = [:]
    var nascarTimingPath: [String] = []
    /// A car chosen in a second pane sits beside the list; on one pane it is a page being read.
    @ObservationIgnored var showsPanes = false
    /// The closest fights, as last read.
    var battles: BattlesFeed?
    /// Asks for the battles that have failed in a row.
    @ObservationIgnored var battleMisses = 0
    /// The series that have been on screen since the app was last left.
    @ObservationIgnored var shownSeries: Set<Series> = []
    /// Followed driver ids, in the order followed. One list for both sports.
    var followed: [String] {
        didSet { defaults.set(followed, forKey: Self.followedKey) }
    }
    var driverList: DriverList?
    var driverBook: DriverBook?
    var driverProblem: String?
    /// The race data views read so far, each a `RaceCard`.
    var raceCards: [String: Any] = [:]
    /// Track weather and where to watch, for every series.
    private(set) var conditions: [Series: TrackConditions] = [:]
    var nascarDriversPath: [String] = []
    var nascarQuery = ""
    /// Pinned car numbers, kept apart for each NASCAR series.
    private(set) var nascarPins: [Series: Set<String>] = [:]
    /// The weekend chosen in Schedule; until then Cars follows the next one with an entry list.
    var weekendID: String?
    private(set) var weekends: [RaceWeekend]
    /// The calendar before guide rosters are filled in, so they can be filled in again.
    @ObservationIgnored private var published: [RaceWeekend]
    private(set) var radioStream: URL?
    private(set) var server: RaceServer?
    /// What the last server request said, shown in Settings.
    private(set) var serverStatus: String?
    /// Whether the server has any venue map; nil until it has said.
    private(set) var serverHasMap: Bool?
    private(set) var live: LiveFeed?
    /// Polls that have failed in a row.
    private(set) var liveMisses = 0
    /// The standings were read back from the phone and no poll has succeeded since.
    private(set) var liveKept = false
    /// One lost poll is normal on a weak signal, so it takes two to say the server can't be reached.
    var liveFailed: Bool { liveKept || liveMisses > 1 }
    /// Stint histories by car number, for the detail screens that have been opened.
    private(set) var carHistory: [String: ImsaCarHistory] = [:]
    /// When the season on screen was fetched; nil while it is the app's own.
    private(set) var seasonDate: Date?
    private(set) var seasonFailed = false
    private(set) var nascarSaveProblem: [Series: String] = [:]
    /// Requests in progress, so a slow link doesn't collect copies of the same one.
    @ObservationIgnored private var inFlight: [String: Task<Bool, Never>] = [:]
    private(set) var downloading: (weekend: String, progress: Double)?
    private(set) var downloadProblem: String?
    /// Bumped after saved files change, so views read them again.
    private(set) var savedRevision = 0 {
        didSet { numberArt.forget() }
    }
    @ObservationIgnored let numberArt = NumberArtMemory()
    private(set) var reminders: Set<String> = []
    private(set) var reminderProblem: String?
    let radio: Radio
    // Replaced by tests, which have no server.
    @ObservationIgnored var request: (RaceServer, _ path: String, _ persistent: Bool) async throws -> (Data, Int)
        = { try await $0.fetch($1, download: $2) }
    @ObservationIgnored var sendChoices: (RaceServer, AlertChoices?) async throws -> AlertsAnswer
        = { try await $0.alerts($1) }
    @ObservationIgnored var clock: () -> Date = { .now }
    private let bundled: (weekends: [RaceWeekend], radio: URL?)
    var schedulePath: [String] = []
    var carsPath: [CarsRoute] = []
    var timingPath: [CarEntry] = []
    var query = ""
    var timingClass: RaceClass?
    /// IMSA timing lists every car by overall position instead of by class.
    var timingOverall: Bool {
        didSet { defaults.set(timingOverall, forKey: Self.overallKey) }
    }
    var carsClass: RaceClass?
    var favorites: Set<String> {
        didSet {
            defaults.set(favorites.sorted(), forKey: Self.favoritesKey)
            alertChoicesChanged()
        }
    }
    var alertsOn: Bool {
        didSet {
            defaults.set(alertsOn, forKey: Self.alertsKey)
            alertStatus = nil
            sendAlertChoices()
        }
    }
    var alertKinds: Set<AlertKind> {
        didSet {
            defaults.set(alertKinds.map(\.rawValue).sorted(), forKey: Self.alertKindsKey)
            alertChoicesChanged()
        }
    }
    /// The ntfy topic the server publishes to.
    private(set) var alertTopic: String?
    private(set) var alertStatus: String?
    /// Kept until the notice has been on screen, so a later send can't clear it unread.
    private(set) var alertTopicChanged: Bool {
        didSet { defaults.set(alertTopicChanged, forKey: Self.alertTopicChangedKey) }
    }
    @ObservationIgnored private var alertSync: Task<Void, Never>?
    /// When each old server was last tried.
    @ObservationIgnored private var retiredTried: [String: Date] = [:]
    private static let retiredWait: TimeInterval = 5 * 60
    /// The trackside screen that is open.
    var trackside: Trackside?
    /// Bumped when the copy "Catch me up" compares with changes.
    var looksRevision = 0
    /// The Lock Screen activity, when there is timing to put on it.
    var activityOn: Bool {
        didSet {
            defaults.set(activityOn, forKey: Self.activityKey)
            activityProblem = nil
        }
    }
    var activityProblem: String?
    // Held here so the guide stays open when folding swaps the layout.
    var showsGuide = false
    var guide: (url: URL, page: Int?)?

    private static let favoritesKey = "favoriteCars"
    private static let seriesKey = "series"
    private static let nascarKey = "nascarSeries"
    private static let choiceKey = "nascarChoice"
    private static let overallKey = "timingOverall"
    private static let serverKey = "serverAddress"
    private static let alertsKey = "alertsOn"
    private static let alertKindsKey = "alertKinds"
    private static let alertsUnsentKey = "alertsUnsent"
    private static let alertsRetiredKey = "alertsRetired"
    private static let alertTopicKey = "alertTopic"
    private static let alertTopicChangedKey = "alertTopicChanged"
    private static let activityKey = "lockScreenActivity"
    private static let followedKey = "followedDrivers"
    /// Kept per server, like the files it names.
    private static func latestArtKey(_ server: RaceServer) -> String { "latestRaceArt|\(server.base.absoluteString)" }
    let defaults: UserDefaults
    /// The address until one is saved in Settings. A saved empty one stays empty.
    private let defaultServer: String

    init(defaults: UserDefaults = .standard, bundled: [RaceWeekend] = [], radioStream: URL? = nil,
         radio: Radio? = nil, defaultServer: String = "") {
        self.defaults = defaults
        self.defaultServer = defaultServer
        self.radio = radio ?? Radio()
        series = defaults.string(forKey: Self.seriesKey).flatMap(Series.init) ?? .imsa
        nascarChoice = defaults.string(forKey: Self.choiceKey).flatMap(Series.init)
        timingOverall = defaults.bool(forKey: Self.overallKey)
        self.bundled = (bundled, radioStream)
        weekends = bundled
        published = bundled
        self.radioStream = radioStream
        favorites = Set(defaults.stringArray(forKey: Self.favoritesKey) ?? [])
        followed = defaults.stringArray(forKey: Self.followedKey) ?? []
        alertsOn = defaults.bool(forKey: Self.alertsKey)
        activityOn = defaults.bool(forKey: Self.activityKey)
        alertTopicChanged = defaults.bool(forKey: Self.alertTopicChangedKey)
        alertKinds = defaults.stringArray(forKey: Self.alertKindsKey)
            .map { Set($0.compactMap(AlertKind.init)) } ?? Set(AlertKind.allCases)
        for series in Series.allCases {
            nascarPins[series] = Set(defaults.stringArray(forKey: "pins.\(series.rawValue)") ?? [])
        }
        use(RaceServer(serverAddress))
    }

    func scrollMemory(_ list: String) -> Binding<String?> {
        let key = "\(series.rawValue)/\(list)"
        return Binding { self.scrolled[key] } set: { self.scrolled[key] = $0 }
    }

    var serverAddress: String { defaults.string(forKey: Self.serverKey) ?? defaultServer }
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
        scrolled = [:]
        timingPath = []
        carsPath = []
        schedulePath = []
        nascarPath = []
        nascarTimingPath = []
        nascarDriversPath = []
        raceCards = [:]
        battles = nil
        battleMisses = 0
        driverList = nil
        driverBook = nil
        driverProblem = nil
        // What this server last sent for NASCAR, never as live until it answers again.
        for series in Series.allCases where series != .imsa {
            nascar[series] = server?.kept(series, "weekend.json")
            var timing: NascarTiming? = server?.kept(series, "timing.json")
            timing?.cached = true
            nascarTiming[series] = timing
        }
        nascarSaveProblem = [:]
        for series in Series.allCases {
            conditions[series] = server?.keptConditions(series)
        }
        weekendID = nil
        downloadProblem = nil
        serverStatus = nil
        serverHasMap = nil
        alertTopic = nil
        alertStatus = nil
        GuideAssets.clearCache()
        // The last session seen, marked old until a poll succeeds unless it had finished.
        live = server.flatMap { keptLive($0) }
        liveKept = live != nil
        liveMisses = 0
        carHistory = [:]
        seasonDate = nil
        seasonFailed = false
        published = bundled.weekends
        radioStream = bundled.radio
        GuideAssets.savedFolder = server?.folder()
        GuideAssets.artFolder = server.map { $0.folder(in: GuideDownload.artRoot(for: $0)) }
        GuideAssets.latestRace = server.flatMap { defaults.string(forKey: Self.latestArtKey($0)) }
        // The last copy from this server works without a signal.
        if let file = server?.folder().appending(path: "season.json"),
           let data = SavedCopies.read(file), let season = try? Season(feed: data) {
            apply(season)
            seasonDate = try? file.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
        }
        fillRosters()
        savedRevision += 1
    }

    private func keptLive(_ server: RaceServer) -> LiveFeed? {
        let file = server.folder().appending(path: "live.json")
        guard let data = SavedCopies.read(file),
              var feed = try? JSONDecoder().decode(LiveFeed.self, from: data) else { return nil }
        let received = try? file.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
        feed.received(at: received ?? .distantPast)
        if let session = feed.live, session.isFinished,
           Date.now.timeIntervalSince(session.updated) > LiveFeed.finalShownFor { return nil }
        return feed
    }

    /// An event with no published entry list uses the roster from its saved guide.
    func fillRosters() {
        var filled = published
        if let folder = server?.folder() {
            for index in filled.indices where filled[index].entries.isEmpty {
                filled[index].entries = GuideDownload.entries(filled[index].id, in: folder)
                    .sorted(by: CarEntry.listOrder)
            }
        }
        weekends = filled
    }

    private func apply(_ season: Season) {
        published = season.weekends
        fillRosters()
        radioStream = season.radioStream ?? bundled.radio
    }

    /// Fetches the season from the address in Settings and keeps a copy.
    func connect(to address: String) async {
        let trimmed = address.trimmingCharacters(in: .whitespacesAndNewlines)
        defaults.set(trimmed, forKey: Self.serverKey)
        let next = RaceServer(trimmed)
        if next != server {
            leaveAlerts(for: next)
            use(next)
        }
        guard next != nil else {
            serverStatus = trimmed.isEmpty ? nil : "That address isn't valid."
            return
        }
        serverStatus = "Connecting…"
        await refresh()
    }

    /// Joins the request already running under this name instead of starting another.
    /// A `forced` one reads everything, so it waits for the running one and then asks itself.
    private func once(_ name: String, forced: Bool = false, _ work: @escaping () async -> Bool) async -> Bool {
        let key = "\(server?.base.absoluteString ?? "")|\(name)"
        if let running = inFlight[key] {
            let result = await running.value
            if !forced { return result }
        }
        let task = Task {
            defer { inFlight[key] = nil }
            return await work()
        }
        inFlight[key] = task
        return await task.value
    }

    /// `persistent`, as by Save weekend, takes as long as the answer keeps arriving.
    @discardableResult
    func refresh(persistent: Bool = false) async -> Bool {
        await once("events", forced: persistent) { await self.fetchSeason(persistent: persistent) }
    }

    private func fetchSeason(persistent: Bool) async -> Bool {
        guard let server else { return false }
        do {
            let data = try await read("events", from: server, persistent: persistent)
            let season = try Season(feed: data)
            guard server == self.server else { return false }
            apply(season)
            seasonDate = .now
            seasonFailed = false
            await updateReminders()
            server.keep(data, at: server.folder().appending(path: "season.json"))
            serverStatus = "Connected to \(server.name)"
            // Not waited for: a slow send mustn't hold up the season or a save.
            Task { await syncAlerts() }
            Task { await readServerMaps() }
            Task { await readLatestRaceArt() }
            return true
        } catch {
            guard server == self.server else { return false }
            seasonFailed = true
            serverStatus = RaceServer.problem(error)
            return false
        }
    }

    /// Saves the newest finished race's car pictures, which the web shows for returning cars.
    /// A failure keeps what was saved; the next refresh tries again.
    func readLatestRaceArt() async {
        _ = await once("raceArt") { await self.fetchLatestRaceArt() }
    }

    private func fetchLatestRaceArt() async -> Bool {
        guard let server else { return false }
        let days = Date.ISO8601FormatStyle(timeZone: TimeZone(identifier: "America/New_York")!)
            .year().month().day()
        let ends = Dictionary(published.map { ($0.id, $0.ends.formatted(days)) }) { first, _ in first }
        do {
            guard let latest = try await GuideDownload.latestRace(
                before: clock().formatted(days), ends: ends, get: { try await server.fetch($0) }),
                server == self.server else { return false }
            let root = GuideDownload.artRoot(for: server)
            let held = GuideDownload.saved(latest.event, in: server.folder(in: root))
            // The 2026 pictures are built in. Pictures only: the PDF waits for "Save weekend".
            if latest.event != "daytona-2026", held == nil || held?.revision != latest.revision {
                guard try await GuideDownload.save(
                    for: latest.event, from: server, in: root, withPDF: false,
                    get: { try await server.fetch($0) },
                    download: { try await server.persistentDownload($0, to: $1, unless: $2, progress: $3) },
                    progress: { _ in }) != nil, server == self.server else { return false }
            }
            defaults.set(latest.event, forKey: Self.latestArtKey(server))
            GuideAssets.latestRace = latest.event
            GuideAssets.clearCache()
            savedRevision += 1
            return true
        } catch {
            return false
        }
    }

    private func readServerMaps() async {
        guard let server,
              let maps = try? await VenueMap.listing(get: { try await server.fetch($0) }),
              server == self.server else { return }
        serverHasMap = !maps.isEmpty
    }

    private func read(_ path: String, from server: RaceServer, persistent: Bool = false) async throws -> Data {
        let (data, status) = try await request(server, "series/\(Series.imsa.rawValue)/\(path)", persistent)
        guard status == 200 else { throw URLError(.badServerResponse) }
        return data
    }

    /// One poll of live timing. A failure keeps the last standings on screen.
    func pollLive() async {
        _ = await once("live") { await self.fetchLive() }
    }

    private func fetchLive() async -> Bool {
        guard let server else { return false }
        let asked = clock()
        do {
            let data = try await read("live", from: server)
            guard server == self.server else { return false }
            // A very late answer is no longer news; the next poll asks again.
            guard clock().timeIntervalSince(asked) <= LiveFeed.lateAfter else {
                missedLive()
                return false
            }
            // Aged from the asking: the time on the way counts too.
            try showLive(data, at: asked)
            return true
        } catch {
            if server == self.server { missedLive() }
            return false
        }
    }

    /// Takes in one answer from the live endpoint.
    func showLive(_ data: Data, at date: Date = .now) throws {
        var feed = try JSONDecoder().decode(LiveFeed.self, from: data)
        feed.received(at: date)
        let next = LiveFeed.following(live, with: feed, at: date)
        live = next
        liveKept = false
        liveMisses = 0
        // Only a session with cars replaces the standings kept for no signal.
        if let server, feed.live?.cars.isEmpty == false {
            // With the flag carried over from an earlier answer, so a relaunch still knows it.
            let kept = next.live?.flag == feed.live?.flag ? data : LiveFeed.marking(data, as: next.live)
            server.keep(kept, at: server.folder().appending(path: "live.json"), received: date)
        }
    }

    func missedLive() { liveMisses += 1 }

    /// Seconds to the next poll: quick while a session is running and once after a lost one.
    func livePollWait(at now: Date = .now) -> Int {
        if liveMisses == 1 { return 10 }
        guard let session = live?.live, !session.cars.isEmpty, !session.isFinished else { return 60 }
        // A session last seen before the signal dropped may well still be running. Under a red
        // flag the table stands still while the rest of the feed moves.
        let age = now.timeIntervalSince(max(session.updated, session.changed ?? session.updated))
        // A long red can leave every file unchanged while the server still hears it.
        let red = liveMisses == 0 && TowerFlag(session.flag) == .red
        return red || age < (liveMisses > 0 ? 3 * 3600 : 600) ? 10 : 60
    }

    /// The kept history straight away, then a fresh one if the server answers.
    func loadCarHistory(_ number: String) async {
        guard let server else { return }
        if carHistory[number] == nil { carHistory[number] = server.keptCarHistory(number) }
        guard let next = await server.carHistory(number, get: { try await server.fetch($0) }),
              server == self.server else { return }
        carHistory[number] = next
    }

    /// The next NASCAR race weekend and its qualifying. A failure keeps what's on screen.
    /// `forced`, as by pull to refresh, reads the standings however recent they are.
    func loadNascar(_ series: Series, forced: Bool = false) async {
        guard series != .imsa else { return }
        _ = await once("weekend/\(series.rawValue)", forced: forced) {
            await self.fetchNascar(series, standingsAfter: forced ? 0 : 15 * 60)
        }
    }

    private func fetchNascar(_ series: Series, standingsAfter: TimeInterval) async -> Bool {
        guard let server else { return false }
        let (next, failure) = await RaceServer.nascarWeekend(series, after: nascar[series] ?? NascarWeekend(),
                                                             standingsAfter: standingsAfter) {
            try await server.fetch($0)
        }
        guard server == self.server else { return false }
        nascar[series] = next
        server.keep(next, series, "weekend.json")
        if next.problem == nil, let schedule = next.schedule {
            await updateReminders(series, with: schedule)
        }
        return failure == nil
    }

    /// One poll of a NASCAR series: the running order, or the last results between sessions.
    func loadNascarTiming(_ series: Series) async {
        guard series != .imsa else { return }
        _ = await once("timing/\(series.rawValue)") { await self.fetchNascarTiming(series) }
    }

    private func fetchNascarTiming(_ series: Series) async -> Bool {
        guard let server else { return false }
        var next: NascarTiming
        do {
            next = try await RaceServer.nascarTiming(series) { try await server.fetch($0) }
        } catch {
            next = nascarTiming[series] ?? NascarTiming()
            next.problem = RaceServer.problem(reading: error)
        }
        guard server == self.server else { return false }
        nascarTiming[series] = next
        server.keep(next, series, "timing.json")
        return next.problem == nil
    }

    /// Weather and coverage. False when the server couldn't be reached.
    @discardableResult
    func loadConditions(_ series: Series, forced: Bool = false, persistent: Bool = false) async -> Bool {
        await once("conditions/\(series.rawValue)", forced: forced) {
            await self.fetchConditions(series, watchAfter: forced ? 0 : 3 * 3600, persistent: persistent)
        }
    }

    private func fetchConditions(_ series: Series, watchAfter: TimeInterval, persistent: Bool) async -> Bool {
        guard let server else { return false }
        let request = request
        let (next, failure) = await RaceServer.conditions(series, after: conditions[series] ?? TrackConditions(),
                                                          watchAfter: watchAfter) {
            try await request(server, $0, persistent)
        }
        guard server == self.server else { return false }
        conditions[series] = next
        server.keep(next, series)
        return failure == nil
    }

    /// What Save weekend keeps besides its own files, with the forecast's age.
    func keptAlso(_ series: Series) -> String? {
        let held = conditions[series]
        var parts: [String] = []
        if let asOf = held?.weatherAsOf {
            parts.append("track weather from \(Stamp.text(asOf))")
        }
        if held?.watch != nil { parts.append("where to watch") }
        if live?.live?.cars.isEmpty == false { parts.append("the last live timing") }
        return parts.isEmpty ? nil : "Also kept: \(parts.joined(separator: ", "))."
    }

    func saveNascar(_ series: Series) async {
        guard series != .imsa, let server, downloading == nil else { return }
        let id = "nascar/\(series.rawValue)"
        downloading = (id, 0)
        nascarSaveProblem[series] = nil
        let awake = SaveAwake()
        defer { awake.end() }
        do {
            let copy = try await NascarSaved.save(series, from: server, after: nascar[series] ?? NascarWeekend(),
                                                  get: { try await server.persistentFetch($0) },
                                                  progress: { downloading = (id, $0) })
            if server == self.server {
                nascar[series] = nascar[series]?.keeping(newer: copy.weekend) ?? copy.weekend
                nascarTiming[series] = nascarTiming[series]?.keeping(newer: copy.timing) ?? copy.timing
                conditions[series] = conditions[series]?.keeping(newer: copy.conditions) ?? copy.conditions
                if copy.weekend.problem == nil, let schedule = copy.weekend.schedule {
                    await updateReminders(series, with: schedule)
                }
            }
        } catch {
            if server == self.server { nascarSaveProblem[series] = stopped(earlier: savedNascar(series) != nil) }
        }
        downloading = nil
        savedRevision += 1
    }

    func savedNascar(_ series: Series) -> NascarSaved? {
        _ = savedRevision
        return server?.kept(series, "saved.json")
    }

    /// Removes the saved art; the last schedule and timing seen stay, as IMSA's calendar does.
    func removeSavedNascar(_ series: Series) {
        guard let server else { return }
        // A copy still on its way to the disk would bring the folder back.
        SavedCopies.flush()
        for name in ["saved.json", "badges"] {
            try? FileManager.default.removeItem(at: server.nascarFile(series, name))
        }
        try? FileManager.default.removeItem(at: NascarSaved.partial(series, in: server.folder()))
        savedRevision += 1
    }

    func toggleNascarPin(_ number: String) {
        var pins = nascarPins[series] ?? []
        if !pins.insert(number).inserted { pins.remove(number) }
        nascarPins[series] = pins
        defaults.set(pins.sorted(), forKey: "pins.\(series.rawValue)")
        alertChoicesChanged()
    }

    var alertChoices: AlertChoices {
        var pins = [Series.imsa.rawValue: favorites.sorted()]
        for series in Series.allCases where series != .imsa {
            pins[series.rawValue] = (nascarPins[series] ?? []).sorted()
        }
        return AlertChoices(enabled: alertsOn, kinds: alertKinds.map(\.rawValue).sorted(), pins: pins)
    }

    /// A change the server hasn't taken yet, kept so it can be sent after a lost signal.
    var alertsUnsent: Bool { defaults.bool(forKey: Self.alertsUnsentKey) }
    /// Whether there is something to send now.
    var alertsDue: Bool { alertsUnsent || alertsRetired.contains(where: retiredDue) }
    /// Back in the app, every old address is worth a try.
    func retryRetiredAlerts() { retiredTried = [:] }

    private func retiredDue(_ address: String) -> Bool {
        retiredTried[address].map { clock().timeIntervalSince($0) >= Self.retiredWait } ?? true
    }

    /// Addresses of servers left behind that haven't yet been told to stop alerting.
    private var alertsRetired: [String] {
        get { defaults.stringArray(forKey: Self.alertsRetiredKey) ?? [] }
        set { defaults.set(newValue, forKey: Self.alertsRetiredKey) }
    }

    /// The server being left is to be turned off, which also carries an "off" it hadn't taken.
    private func leaveAlerts(for next: RaceServer?) {
        var retired = alertsRetired
        let address = next?.base.absoluteString
        // One come back to is sent the current choices instead.
        let back = retired.contains { $0 == address }
        if let server, alertsOn || alertsUnsent {
            retired.append(server.base.absoluteString)
            retiredTried[server.base.absoluteString] = nil
        }
        retired.removeAll { $0 == address }
        alertsRetired = Set(retired).sorted()
        defaults.set(alertsOn || back || (server == nil && alertsUnsent), forKey: Self.alertsUnsentKey)
    }

    /// Pins and kinds matter only while alerts are on; a device with them off says nothing.
    private func alertChoicesChanged() {
        if alertsOn { sendAlertChoices() }
    }

    private func sendAlertChoices() {
        defaults.set(true, forKey: Self.alertsUnsentKey)
        Task { await syncAlerts() }
    }

    /// One send at a time, so the newest arrives last. A phone with alerts on sends what it
    /// wants; one with them off only sends a change, so it can't undo another device's.
    func syncAlerts() async {
        let previous = alertSync
        let task = Task {
            await previous?.value
            guard defaults.object(forKey: Self.alertsKey) != nil else { return }
            // Keeps going if the phone is locked straight after a change.
            let background = BackgroundTime()
            background.begin("alerts")
            defer { background.end() }
            await sendCurrentAlerts()
            // The current server first, so an old address that can't be reached delays nothing.
            // It may have been this server under another address.
            if await retireAlerts(), alertsOn { await sendCurrentAlerts() }
        }
        alertSync = task
        await task.value
    }

    private func sendCurrentAlerts() async {
        guard let server else { return }
        let choices = alertsOn || alertsUnsent ? alertChoices : nil
        do {
            let answer = try await sendChoices(server, choices)
            guard server == self.server else { return }
            if choices == alertChoices { defaults.set(false, forKey: Self.alertsUnsentKey) }
            noteTopic(answer.topic)
        } catch {
            guard server == self.server, alertsOn || alertsUnsent else { return }
            alertStatus = "Not sent to the server yet. \(RaceServer.problem(error))"
        }
    }

    /// Failures that mean a request never reached any server.
    private static let neverSent: Set<URLError.Code> = [.cannotFindHost, .cannotConnectToHost, .dnsLookupFailed, .notConnectedToInternet]

    /// True when any server left behind was sent its "off", which it may have taken even if the
    /// reply was lost. Alerts that are on count as unsent from then until they are sent again.
    private func retireAlerts() async -> Bool {
        var tried = false
        for address in alertsRetired {
            guard address != server?.base.absoluteString, retiredDue(address), let old = RaceServer(address)
            else { continue }
            retiredTried[address] = clock()
            var off = alertChoices
            off.enabled = false
            let unsent = alertsUnsent
            let choices = alertChoices
            if alertsOn { defaults.set(true, forKey: Self.alertsUnsentKey) }
            do {
                _ = try await sendChoices(old, off)
                alertsRetired.removeAll { $0 == address }
            } catch let error as URLError where Self.neverSent.contains(error.code) {
                // It can't have taken the "off", so there is nothing to send again. A change made
                // meanwhile still has to go.
                if choices == alertChoices { defaults.set(unsent, forKey: Self.alertsUnsentKey) }
                continue
            } catch {}
            tried = true
        }
        return tried
    }

    /// Another server has its own topic, which ntfy has to be told about.
    func noteTopic(_ topic: String) {
        let before = defaults.string(forKey: Self.alertTopicKey)
        defaults.set(topic, forKey: Self.alertTopicKey)
        alertTopic = topic
        if alertsOn, before != nil, before != topic { alertTopicChanged = true }
        alertStatus = nil
    }

    func sawTopicChange() { alertTopicChanged = false }

    func sendTestAlert() async {
        guard let server else { return }
        await syncAlerts()
        // A test that passes would hide that the choices didn't arrive.
        guard !alertsUnsent else { return }
        alertStatus = "Sending…"
        do {
            alertStatus = try await server.testAlert() ?? "Test sent. It should show in ntfy."
        } catch {
            alertStatus = RaceServer.problem(error)
        }
    }

    /// Moves to the NASCAR series the server picks. A failure keeps the one on screen.
    func followHome() async {
        struct Home: Decodable { let seriesId: String }
        guard nascarChoice == nil, let server,
              let (data, status) = try? await request(server, "home", false), status == 200,
              let home = try? JSONDecoder().decode(Home.self, from: data),
              server == self.server else { return }
        showHome(home.seriesId)
    }

    func showHome(_ id: String) {
        // Not while something is being read: changing series closes it.
        let reading = !showsPanes && !(nascarPath.isEmpty && nascarTimingPath.isEmpty && nascarDriversPath.isEmpty)
        guard sport == .nascar, nascarChoice == nil, !reading,
              nascarQuery.isEmpty, let next = Series(rawValue: id), next != .imsa else { return }
        series = next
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
        let awake = SaveAwake()
        defer { awake.end() }
        // Reports can arrive late and out of order.
        let report = { [weak self] (value: Double) in
            guard let self, let held = downloading, held.weekend == weekend.id else { return }
            downloading = (weekend.id, max(held.progress, value))
        }
        // The guide's share of the bar; the venue map can be as large.
        let guideShare = 0.6
        do {
            try await Retry.run { guard await refresh(persistent: true) else { throw URLError(.cannotConnectToHost) } }
            try await Retry.run { guard await loadConditions(.imsa, forced: true, persistent: true) else { throw URLError(.networkConnectionLost) } }
            await pollLive()
            if try await GuideDownload.save(
                for: weekend.id, from: server,
                get: { try await server.persistentFetch($0) },
                download: { try await server.persistentDownload($0, to: $1, unless: $2, progress: $3) },
                progress: { report($0 * guideShare) }) == nil {
                if server == self.server { downloadProblem = "No spotter guide to save yet." }
            } else {
                defaults.set(true, forKey: key)
                // The venue map can take a while yet, and the new guide is already in place.
                GuideAssets.clearCache()
            }
        } catch {
            if server == self.server { downloadProblem = stopped(earlier: saved(weekend) != nil) }
        }
        do {
            var folder = server.folder()
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try folder.setResourceValues(values)
            try await VenueMap.save(for: weekend, into: folder,
                                    get: { try await server.persistentFetch($0) },
                                    download: { try await server.persistentDownload($0, to: $1, unless: $2, progress: $3) },
                                    progress: { report(guideShare + $0 * (1 - guideShare)) })
        } catch {
            if server == self.server, downloadProblem == nil { downloadProblem = "Venue map not saved. Try again." }
        }
        downloading = nil
        GuideAssets.clearCache()
        fillRosters()
        savedRevision += 1
    }

    /// The web's rule: old after a minute without a change. A final result doesn't get old.
    func isStale(_ session: LiveFeed.Session, at now: Date) -> Bool {
        !session.isFinished && (liveKept || staleFrom(session).map { now > $0 } == true)
    }

    /// Whether IMSA has a session on; nil without a recent answer from the server.
    func sessionOn(at now: Date = .now) -> Bool? {
        guard let live, !liveFailed else { return nil }
        guard let session = live.live, !session.isFinished else { return false }
        return !isStale(session, at: now) || flagFresh(session, at: now) ? true : nil
    }

    /// How long a flag or table stays current after it was last heard.
    static let flagFreshFor: TimeInterval = 60

    /// Whether the flag is current, however long the car table has stood still.
    func flagFresh(_ session: LiveFeed.Session, at now: Date) -> Bool {
        !session.isFinished && !liveKept && TowerFlag(session.flag) != .none
            && session.vouched.map { now.timeIntervalSince($0) <= Self.flagFreshFor } == true
    }

    /// When a session on screen turns old with no further word.
    func staleFrom(_ session: LiveFeed.Session) -> Date? {
        session.isFinished || liveKept ? nil : session.updated.addingTimeInterval(Self.flagFreshFor)
    }

    private func stopped(earlier: Bool) -> String {
        earlier ? "Save stopped. Earlier copy kept." : "Save stopped. Try again to finish it."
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
            for id in [weekend.id, "daytona-2026"] {
                try? FileManager.default.removeItem(at: GuideDownload.staging(id, in: folder))
            }
            for id in [weekend.id, "daytona-2026"] where id != "daytona-2026" || !shared {
                try? FileManager.default.removeItem(at: folder.appending(path: "guides/\(id)"))
            }
            GuideAssets.clearCache()
            // The venue map goes once no saved weekend is at its track.
            for map in VenueMap.saved(in: folder) where map.covers(weekend) && !kept.contains(where: map.covers) {
                try? FileManager.default.removeItem(at: VenueMap.folder(in: folder).appending(path: map.id))
            }
        }
        fillRosters()
        savedRevision += 1
    }

    var savedMaps: [VenueMap] {
        _ = savedRevision
        return server.map { VenueMap.saved(in: $0.folder()) } ?? []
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
        if radio.isOn {
            radio.pause()
        } else if let radioStream {
            radio.play(radioStream)
        }
    }

    func browse(_ weekend: RaceWeekend) {
        weekendID = weekend.id
        scrolled["\(series.rawValue)/cars"] = nil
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
    @State private var surfaces = Surfaces()
    @State private var address = ""
    @Environment(\.scenePhase) private var scenePhase

    init(bundled: [RaceWeekend], radioStream: URL?) {
        _store = State(initialValue: RaceStore(bundled: bundled, radioStream: radioStream,
                                                  defaultServer: "https://telemetrydash.glad.os"))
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
        // Read on each return to the app, and again each minute until it works.
        .task(id: "\(scenePhase == .active) \(store.server?.base.absoluteString ?? "")") {
            while scenePhase == .active, store.server != nil, !Task.isCancelled {
                if await store.refresh() { break }
                try? await Task.sleep(for: .seconds(60))
            }
        }
        .task { await store.loadReminders() }
        .task { await surfaces.run(store) }
        // What "Catch me up" compares with.
        .task(id: scenePhase == .active) { if scenePhase == .active { store.backToTiming() } }
        .onChange(of: scenePhase) { if scenePhase == .background { store.enteredBackground() } }
        .sheet(item: $store.trackside) { TracksideSheet(screen: $0, store: store) }
        // The last word to the widgets before iOS may suspend the app.
        .onChange(of: scenePhase) { surfaces.update(store) }
        .onChange(of: store.activityOn) { surfaces.update(store) }
        // An alert change lost to a weak signal is sent again while the app is open.
        .task(id: scenePhase == .active) {
            if scenePhase == .active { store.retryRetiredAlerts() }
            while scenePhase == .active, !Task.isCancelled {
                if store.alertsDue { await store.syncAlerts() }
                try? await Task.sleep(for: .seconds(20))
            }
        }
        .onChange(of: scenePhase) { if scenePhase == .active { store.radio.retryNow() } }
        .task(id: "\(scenePhase == .active) \(store.sport) \(store.server?.base.absoluteString ?? "")") {
            while scenePhase == .active, store.sport == .nascar, store.server != nil, !Task.isCancelled {
                await store.followHome()
                try? await Task.sleep(for: .seconds(60))
            }
        }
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
        // The server keeps a forecast ten minutes; a failed read is tried again sooner.
        .task(id: "\(scenePhase == .active) \(store.series) \(store.server?.base.absoluteString ?? "")") {
            while scenePhase == .active, store.server != nil, !Task.isCancelled {
                let read = await store.loadConditions(store.series)
                try? await Task.sleep(for: .seconds(read ? 300 : 60))
            }
        }
        // Only Timing shows the battles.
        .task(id: "\(scenePhase == .active) \(store.tab == .timing) \(store.sport) \(store.server?.base.absoluteString ?? "")") {
            store.battleMisses = 0
            while scenePhase == .active, store.tab == .timing, store.server != nil, !Task.isCancelled {
                let wait = await store.loadBattles()
                try? await Task.sleep(for: .seconds(wait))
            }
        }
        // Live timing is only fetched while the app is on screen.
        .task(id: "\(scenePhase == .active) \(store.series) \(store.server?.base.absoluteString ?? "")") {
            while scenePhase == .active, store.series == .imsa, store.server != nil, !Task.isCancelled {
                await store.pollLive()
                try? await Task.sleep(for: .seconds(store.livePollWait()))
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
            }
        }
        .sheet(isPresented: $showsSettings) {
            NavigationStack {
                SettingsScreen(store: store, address: $address, connect: connect)
                    .navigationTitle("Settings")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Done") { showsSettings = false }
                        }
                    }
            }
        }
        // Outside the sheets, so they take the color too.
        .tint(store.series.accent)
        .environment(\.shownSeries, store.series)
    }

    private func connect() {
        Task { await store.connect(to: address) }
    }

    private func openSettings() {
        address = store.serverAddress
        showsSettings = true
    }
}

private struct SettingsScreen: View {
    @Environment(\.shownSeries) private var shown
    @Bindable var store: RaceStore
    @Binding var address: String
    let connect: () -> Void

    var body: some View {
        RaceScroll(spacing: 8) {
            PageHeading("TelemetryDash server")
            TextField("192.168.1.20:8080", text: $address)
                .font(.title3.monospacedDigit())
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .keyboardType(.URL)
                .submitLabel(.go)
                .onSubmit(connect)
                .accessibilityLabel("Server address")
                .padding(.leading, 17)
                .padding(.trailing, 12)
                .frame(minHeight: 52)
                .panel(edge: RacePalette.line)
            Button(action: connect) {
                Text("Connect")
                    .font(.tower(.headline, .bold))
                    .foregroundStyle(shown.onAccent)
                    .frame(maxWidth: .infinity, minHeight: 36)
            }
            .buttonStyle(.borderedProminent)
            .tint(shown.accent)
            if let status = store.serverStatus {
                Label(status, systemImage: status.hasPrefix("Connected") ? "checkmark.circle.fill"
                        : status == "Connecting…" ? "arrow.triangle.2.circlepath" : "exclamationmark.triangle.fill")
                    .font(.footnote)
            }
            if store.server != nil { AlertSettingsSection(store: store) }
            PageHeading("Lock Screen and widgets")
            Toggle("Lock Screen activity", isOn: $store.activityOn)
                .padding(.leading, 17)
                .padding(.trailing, 12)
                .padding(.vertical, 10)
                .panel(edge: RacePalette.line)
            if let problem = store.activityProblem { Text(problem).font(.footnote) }
            if AppGroup.container == nil {
                Label("This install can't share data with its widgets. To fix it, sign and install the app "
                      + "again with a certificate that allows app groups, then add the widgets again.",
                      systemImage: "exclamationmark.triangle.fill")
                    .font(.footnote)
            }
            Text("The activity and the widgets update only while the app is open or IMSA Radio plays. They say when their data is old.")
                .font(.footnote)
                .foregroundStyle(RacePalette.quiet)
            Text("Timing data from public NASCAR and IMSA feeds. Unofficial; not affiliated with either.")
                .font(.footnote)
                .foregroundStyle(RacePalette.quiet)
                .padding(.top, 12)
        }
    }
}
