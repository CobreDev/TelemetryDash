import SwiftUI

// What keeps the app usable with poor cellular: NASCAR's Save weekend, the reads it shares
// with the screens, and the note that says how old a kept copy is.

/// Any GET under /api/v1/, so saving can be tested without a server.
typealias RaceGet = @MainActor (String) async throws -> (Data, Int)

extension RaceServer {
    /// Why there is no schedule between seasons; screens say this once, as their title.
    static let noRace = "No upcoming race."
    /// The same answer from an older server while a kept race is still to come.
    static let noRaceListed = "No upcoming race listed."

    /// An error the server itself worded. Older servers send no code, and then a 404 about a
    /// race may only mean they couldn't reach NASCAR.
    struct Refusal: Decodable {
        let error: String
        let code: String?
    }

    static func refusal(_ data: Data) -> Refusal? { try? JSONDecoder().decode(Refusal.self, from: data) }

    /// Reads one NASCAR weekend over what is already held. Whatever fails keeps its earlier
    /// value and age, and is returned so Save weekend can refuse a partial copy.
    static func nascarWeekend(_ series: Series, after held: NascarWeekend, standingsAfter: TimeInterval = 0,
                              get: RaceGet) async -> (weekend: NascarWeekend, failure: Error?) {
        var next = held
        var failure: Error?
        let path = "series/\(series.rawValue)/"
        // Standings outlast the schedule: in the off-season they are all there is.
        if Date.now.timeIntervalSince(held.chaseChecked ?? .distantPast) >= standingsAfter {
            do {
                let (data, status) = try await get(path + "chase/standings")
                if status == 200 {
                    next.chase = try JSONDecoder().decode(NascarChase.self, from: data)
                    next.chaseChecked = .now
                } else if status == 404 {
                    next.chase = nil
                    next.chaseChecked = .now
                } else {
                    throw URLError(.badServerResponse)
                }
            } catch {
                failure = error
            }
        }
        do {
            let (data, status) = try await get(path + "schedule")
            if status == 200 {
                let schedule = try JSONDecoder().decode(NascarSchedule.self, from: data)
                let (body, found) = try await get(path + "qualifying")
                if found == 200 {
                    next.qualifying = try JSONDecoder().decode(NascarQualifying.self, from: body)
                } else if found == 404 {
                    next.qualifying = nil
                } else {
                    throw URLError(.badServerResponse)
                }
                next.schedule = schedule
                next.checked = .now
                next.problem = nil
            } else if status == 404, let refusal = refusal(data), refusal.code == nil || refusal.code == "no-race" {
                // Without a code the server may only have lost NASCAR, so a race still to come is kept.
                if refusal.code == nil,
                   next.schedule?.sessions.contains(where: { !$0.done && !$0.cancelled && $0.date > .now }) == true {
                    next.problem = noRaceListed
                } else {
                    next.schedule = nil
                    next.qualifying = nil
                    next.checked = .now
                    next.problem = RaceServer.noRace
                }
            } else {
                throw URLError(.badServerResponse)
            }
        } catch {
            failure = error
            next.problem = problem(reading: error)
        }
        return (next, failure)
    }

    /// The running order, or the last results between sessions.
    static func nascarTiming(_ series: Series, get: @escaping RaceGet) async throws -> NascarTiming {
        let path = "series/\(series.rawValue)/"
        func body(_ answer: (Data, Int)) throws -> Data {
            guard answer.1 == 200 else { throw URLError(.badServerResponse) }
            return answer.0
        }
        let decoder = JSONDecoder()
        // Dated from here: an answer can arrive long before the slowest one, and must not look newer for it.
        let asked = Date.now
        // Asked together, so a slow link costs one wait. Between sessions the last two aren't read.
        async let card = get(path + "cards/pace-rankings")
        async let overview = get(path + "overview")
        async let live = get("live")
        let (data, code) = try await card
        // 409 means nothing is running.
        guard code == 200 || code == 409 else { throw URLError(.badServerResponse) }
        if code == 200 {
            let status = try decoder.decode(NascarStatus.self, from: data)
            var order: NascarOrder? = try decoder.decode(NascarOrder.self, from: body(await overview))
            var feedAge = 0.0
            var running = true
            if !status.final {
                let feed = try decoder.decode(NascarFeed.self, from: body(await live))
                feedAge = feed.age
                running = feed.isRunning(series)
                // A practice or qualifying that has ended gives way to the last results.
                if order?.mode == "practice", !running { order = nil }
            }
            if let order { return NascarTiming(status: status, order: order, feedAge: feedAge, checked: asked, running: running) }
        }
        return NascarTiming(results: try decoder.decode(NascarResults.self, from: body(await get(path + "results"))), checked: asked, quiet: code == 409)
    }

    static func problem(reading error: Error) -> String {
        error is DecodingError ? "The server sent something this app can't read." : problem(error)
    }

    /// Swaps a finished download in whole. Until then the previous copy is untouched.
    static func install(_ staging: URL, at destination: URL) throws {
        let files = FileManager.default
        if files.fileExists(atPath: destination.path) {
            _ = try files.replaceItemAt(destination, withItemAt: staging)
        } else {
            try files.moveItem(at: staging, to: destination)
        }
    }

    /// Car numbers become file names, so anything but letters and digits is refused.
    static func isSafeNumber(_ number: String) -> Bool {
        !number.isEmpty && number.allSatisfy { $0.isLetter || $0.isNumber }
    }
}

/// What Save weekend put on the phone for one NASCAR series.
struct NascarSaved: Codable {
    let savedAt: Date
    let schedule, qualifying, chase, results: Bool
    let pictures, bytes: Int
    /// Absent from copies saved before these were kept.
    var weather, watch: Bool?

    var summary: String {
        var parts: [String] = []
        if schedule { parts.append("schedule") }
        if qualifying { parts.append("qualifying") }
        if chase { parts.append("Chase standings") }
        parts.append(results ? "last results" : "running order")
        if weather == true { parts.append("track weather") }
        if watch == true { parts.append("where to watch") }
        parts.append("\(pictures) car numbers")
        return "Saved \(Stamp.text(savedAt)): \(parts.joined(separator: ", ")), "
            + ByteCountFormatter.string(fromByteCount: Int64(bytes), countStyle: .file) + "."
    }

    private static let badgesAtOnce = 5

    /// One car number's art. A number the server has none for is left out.
    private static func badge(_ number: String, _ series: Series, into folder: URL, get: RaceGet) async throws {
        let (data, status) = try await get("series/\(series.rawValue)/car-badges/\(number).png")
        if status == 200, UIImage(data: data) != nil {
            try data.write(to: folder.appending(path: "\(number).png"), options: .atomic)
        } else if status != 404 {
            throw URLError(.badServerResponse)
        }
    }

    static func partial(_ series: Series, in folder: URL) -> URL {
        folder.appending(path: "nascar/.partial-\(series.rawValue)", directoryHint: .isDirectory)
    }

    /// Fetches everything the NASCAR screens show into a staging folder, then swaps it in.
    static func save(_ series: Series, from server: RaceServer, after held: NascarWeekend,
                     in root: URL = URL.applicationSupportDirectory, get: @escaping RaceGet,
                     progress: (Double) -> Void) async throws
        -> (weekend: NascarWeekend, timing: NascarTiming, conditions: TrackConditions) {
        var (weekend, failure) = await RaceServer.nascarWeekend(series, after: held, get: get)
        if let failure { throw failure }
        var timing = try await RaceServer.nascarTiming(series, get: get)
        var (conditions, lost) = await RaceServer.conditions(
            series, after: server.keptConditions(series, in: root) ?? TrackConditions(), get: get)
        if let lost { throw lost }

        let files = FileManager.default
        var folder = server.folder(in: root)
        let destination = folder.appending(path: "nascar/\(series.rawValue)", directoryHint: .isDirectory)
        let staging = folder.appending(path: "nascar/.staging-\(series.rawValue)", directoryHint: .isDirectory)
        try files.createDirectory(at: folder.appending(path: "nascar"), withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try folder.setResourceValues(values)
        // Pictures that arrived wait here, so a lost signal doesn't ask for them again.
        let partial = partial(series, in: folder)
        let begun = try? partial.resourceValues(forKeys: [.creationDateKey]).creationDate
        if let begun, Date.now.timeIntervalSince(begun) > 24 * 3600 { try? files.removeItem(at: partial) }
        try files.createDirectory(at: partial, withIntermediateDirectories: true)

        var drivers: [String] = timing.order?.rows.map(\.carNumber) ?? timing.results?.rows.map(\.carNumber) ?? []
        drivers += weekend.qualifying?.rows.map(\.carNumber) ?? []
        drivers += weekend.chase?.rows.map(\.carNumber) ?? []
        let numbers = Set(drivers.filter(RaceServer.isSafeNumber)).sorted()
        // What the screens asked to keep is on disk before this folder is read and swapped.
        SavedCopies.flush()
        // Art saved in the last week is kept as it is, and copies with its date below.
        let wanted = numbers.filter { number in
            let held = destination.appending(path: "badges/\(number).png")
            let saved = try? held.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
            return Date.now.timeIntervalSince(saved ?? .distantPast) >= 7 * 86_400
                && !files.fileExists(atPath: partial.appending(path: "\(number).png").path)
        }
        var ready = numbers.count - wanted.count
        func arrived() {
            ready += 1
            progress(Double(ready) / Double(numbers.count))
        }
        try await withThrowingTaskGroup(of: Void.self) { group in
            for (index, number) in wanted.enumerated() {
                if index >= badgesAtOnce, try await group.next() != nil { arrived() }
                group.addTask { try await badge(number, series, into: partial, get: get) }
            }
            while try await group.next() != nil { arrived() }
        }

        // Again for what was asked while the art came in; nothing more is asked before the swap.
        SavedCopies.flush()
        try? files.removeItem(at: staging)
        defer { try? files.removeItem(at: staging) }
        // Starting from the previous copy keeps art the server can't supply today.
        if files.fileExists(atPath: destination.path) { try files.copyItem(at: destination, to: staging) }
        let badges = staging.appending(path: "badges", directoryHint: .isDirectory)
        try files.createDirectory(at: badges, withIntermediateDirectories: true)
        for file in try files.contentsOfDirectory(at: partial, includingPropertiesForKeys: nil) {
            let target = badges.appending(path: file.lastPathComponent)
            try? files.removeItem(at: target)
            try files.copyItem(at: file, to: target)
        }
        // The screens may have read something newer while the art came in.
        func meanwhile<Value: Decodable>(_ file: URL) -> Value? {
            SavedCopies.read(file).flatMap { try? JSONDecoder().decode(Value.self, from: $0) }
        }
        weekend = weekend.keeping(newer: meanwhile(staging.appending(path: "weekend.json")))
        timing = timing.keeping(newer: meanwhile(staging.appending(path: "timing.json")))
        conditions = conditions.keeping(newer: meanwhile(server.conditionsFile(series, in: root)))
        try JSONEncoder().encode(weekend).write(to: staging.appending(path: "weekend.json"))
        try JSONEncoder().encode(timing).write(to: staging.appending(path: "timing.json"))
        let art = try files.contentsOfDirectory(at: badges, includingPropertiesForKeys: [.fileSizeKey])
        var bytes = 0
        for file in art + ["weekend.json", "timing.json"].map({ staging.appending(path: $0) }) {
            bytes += try file.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
        }
        let info = NascarSaved(savedAt: .now, schedule: weekend.schedule != nil, qualifying: weekend.qualifying != nil,
                               chase: weekend.chase != nil, results: timing.results != nil,
                               pictures: art.count, bytes: bytes,
                               weather: conditions.weather != nil, watch: conditions.watch != nil)
        try JSONEncoder().encode(info).write(to: staging.appending(path: "saved.json"))
        try RaceServer.install(staging, at: destination)
        try? files.removeItem(at: partial)
        server.keep(conditions, series, in: root)
        return (weekend, timing, conditions)
    }
}

/// How old a kept copy is, and whether the last try to replace it failed.
struct AgeNote: View {
    let what: String
    let date: Date?
    var failed = false
    /// Why it couldn't be replaced, said on the same line.
    var reason: String?
    /// The screen already says "Out of date" above this.
    var marked = false
    /// Read back from the phone, which is said instead of "Out of date".
    var saved = false

    var body: some View {
        Label(text, systemImage: failed ? "wifi.slash" : "clock")
            .font(.footnote)
            .foregroundStyle(RacePalette.quiet)
    }

    private var text: String {
        let age = date.map { "updated \(Stamp.text($0))" } ?? "age not known"
        guard failed else { return "\(what) \(age)" }
        let line = marked ? age.prefix(1).uppercased() + age.dropFirst() : "\(saved ? "Saved copy" : "Out of date") · \(age)"
        return reason.map { "\(line). \($0)" } ?? line
    }
}

/// The age of the IMSA calendar and entry lists; nothing without a server, where the app's own are shown.
struct SeasonAge: View {
    let what: String
    let store: RaceStore

    var body: some View {
        if store.server == nil {
            EmptyView()
        } else if let date = store.seasonDate {
            AgeNote(what: what, date: date, failed: store.seasonFailed)
        } else {
            Label("\(what) built into the app, not updated yet",
                  systemImage: store.seasonFailed ? "wifi.slash" : "clock")
                .font(.footnote)
                .foregroundStyle(RacePalette.quiet)
        }
    }
}

/// NASCAR's Save weekend, matching IMSA's.
struct NascarOfflineSection: View {
    let store: RaceStore

    var body: some View {
        let series = store.series
        VStack(alignment: .leading, spacing: 8) {
            PageHeading("For no signal")
            VStack(alignment: .leading, spacing: 4) {
                if let downloading = store.downloading, downloading.weekend == "nascar/\(series.rawValue)" {
                    ProgressView("Saving…", value: downloading.progress)
                        .padding(.vertical, 8)
                } else {
                    let saved = store.savedNascar(series)
                    if let saved {
                        Text(saved.summary).font(.subheadline).foregroundStyle(RacePalette.quiet)
                            .padding(.top, 8)
                        Button("Remove saved files", systemImage: "trash") { store.removeSavedNascar(series) }
                            .frame(minHeight: 44)
                            .disabled(store.downloading != nil)
                    }
                    Button(saved == nil ? "Save weekend" : "Update saved copy", systemImage: "arrow.down.circle") {
                        Task { await store.saveNascar(series) }
                    }
                    .font(.tower(.headline, .bold))
                    .frame(minHeight: 44)
                    .disabled(store.downloading != nil)
                    if let problem = store.nascarSaveProblem[series] {
                        Text(problem).font(.subheadline).padding(.bottom, 8)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.leading, 17)
            .padding(.trailing, 12)
            .padding(.vertical, 2)
            .panel(edge: RacePalette.line)
        }
    }
}
