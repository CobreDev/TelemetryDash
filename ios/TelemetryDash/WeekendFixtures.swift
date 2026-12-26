import CryptoKit
import UIKit

enum RaceClass: String, CaseIterable, Codable {
    case gtp = "GTP"
    case lmp2 = "LMP2"
    case gtdPro = "GTDPRO"
    case gtd = "GTD"

    var title: String {
        self == .gtdPro ? "GTD PRO" : rawValue
    }
}

struct CarEntry: Codable, Identifiable, Hashable {
    let number: String
    let classId: RaceClass
    let team: String
    let vehicle: String
    let drivers: [String]
    var guidePage: Int?

    var id: String { number }

    /// Class order, then car number as a number, keeping 04 and 4 in a stable order.
    static func listOrder(_ a: CarEntry, _ b: CarEntry) -> Bool {
        let classes = RaceClass.allCases
        let left = (classes.firstIndex(of: a.classId)!, Int(a.number) ?? .max, a.number)
        let right = (classes.firstIndex(of: b.classId)!, Int(b.number) ?? .max, b.number)
        return left < right
    }
}

struct RaceSession: Identifiable {
    let id: String
    let name: String
    let date: Date
    let hasPublishedTime: Bool
    var isRace = false
}

struct RaceWeekend: Identifiable {
    let id: String
    let name: String
    let track: String
    let dates: String
    let timeZone: TimeZone
    let source: URL
    let sourceTitle: String
    let sessions: [RaceSession]
    var entries: [CarEntry]
    let guide: URL?
    var frequency: String?
    /// The end of the last day at the track.
    var ends: Date = .distantPast
    /// The first day at the track.
    var starts: Date = .distantPast

    func cars(matching query: String, raceClass: RaceClass? = nil) -> [CarEntry] {
        let query = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let number = query.hasPrefix("#") ? String(query.dropFirst()) : query

        return entries.filter { car in
            guard raceClass == nil || car.classId == raceClass else { return false }
            if query.isEmpty { return true }
            if query.hasPrefix("#") || number.allSatisfy(\.isNumber) {
                return car.number == number
            }
            return ([car.team, car.vehicle] + car.drivers).contains {
                $0.localizedStandardContains(query)
            }
        }
    }
}

enum WeekendFixtures {
    private struct DaytonaArchive: Decodable {
        struct Session: Decodable {
            let id: String
            let name: String
            let startsAt: Date
        }

        let id: String
        let name: String
        let venue: String
        let dates: String
        let sessions: [Session]
        let entries: [CarEntry]
        struct Radio: Decodable { let streamUrl: URL? }
        let guideUrl: URL?
        let radio: Radio?
    }

    static func radioStream(daytonaArchive data: Data) -> URL? {
        struct Archive: Decodable { let radio: DaytonaArchive.Radio? }
        return (try? JSONDecoder().decode(Archive.self, from: data))?.radio?.streamUrl
    }

    static func load(daytonaArchive data: Data) throws -> [RaceWeekend] {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        let daytona = try decoder.decode(DaytonaArchive.self, from: data)
        // Both tracks are in the Eastern time zone. DST differs by event date.
        let trackTimeZone = TimeZone(identifier: "America/New_York")!
        let officialResults = URL(string: "https://www.imsa.com/weathertech/results?event_id=322&season_id=2026")!
        let officialSebring = URL(string: "https://www.imsa.com/events/2027-sebring-international-raceway?series=weathertech&tab=schedule")!

        var trackCalendar = Calendar(identifier: .gregorian)
        trackCalendar.timeZone = trackTimeZone
        let sebringRaceDay = trackCalendar.date(from: DateComponents(year: 2027, month: 3, day: 20))!
        let sebringStart = trackCalendar.date(from: DateComponents(year: 2027, month: 3, day: 17, hour: 12))!

        return [
            RaceWeekend(
                id: daytona.id,
                name: daytona.name,
                track: daytona.venue,
                dates: daytona.dates,
                timeZone: trackTimeZone,
                source: officialResults,
                sourceTitle: "Official IMSA results",
                sessions: daytona.sessions.map {
                    RaceSession(id: $0.id, name: $0.name, date: $0.startsAt, hasPublishedTime: true)
                },
                entries: daytona.entries.sorted(by: CarEntry.listOrder),
                guide: daytona.guideUrl,
                frequency: "107.9 FM",
                ends: trackCalendar.date(from: DateComponents(year: 2026, month: 1, day: 26))!,
                starts: daytona.sessions.map(\.startsAt).min() ?? .distantPast
            ),
            RaceWeekend(
                id: "sebring-2027",
                name: "Mobil 1 Twelve Hours of Sebring",
                track: "Sebring International Raceway",
                dates: "March 17–20, 2027",
                timeZone: trackTimeZone,
                source: officialSebring,
                sourceTitle: "Official IMSA schedule",
                sessions: [
                    RaceSession(id: "race", name: "Race", date: sebringRaceDay, hasPublishedTime: false)
                ],
                entries: [],
                guide: nil,
                frequency: "100.9 FM",
                ends: trackCalendar.date(from: DateComponents(year: 2027, month: 3, day: 21))!,
                starts: sebringStart
            )
        ]
    }
}

// MARK: - Season feed from the server

/// Skips an element it can't read, so one bad car doesn't blank the whole season.
private struct Lossy<Value: Decodable>: Decodable {
    let value: Value?
    init(from decoder: Decoder) throws { value = try? Value(from: decoder) }
}

struct Season {
    let weekends: [RaceWeekend]
    let radioStream: URL?

    private struct Feed: Decodable {
        struct Session: Decodable {
            let name: String
            let startsAt: String?
            let date: String?
            let race: Bool?
        }
        struct Event: Decodable {
            let id, name, track, starts, ends, zone: String
            let url: URL
            let frequency: String?
            let sessions: [Session]
            let entries: [Lossy<CarEntry>]
        }
        struct Radio: Decodable { let streamUrl: URL? }
        let version: Int
        let radio: Radio
        let events: [Event]
    }

    init(feed data: Data) throws {
        let feed = try JSONDecoder().decode(Feed.self, from: data)
        guard feed.version == 1, !feed.events.isEmpty else { throw CocoaError(.coderReadCorrupt) }
        radioStream = feed.radio.streamUrl
        weekends = feed.events.compactMap { event in
            guard RaceServer.isSafeID(event.id), let zone = TimeZone(identifier: event.zone),
                  let first = Self.day(event.starts, in: zone),
                  let last = Self.day(event.ends, in: zone) else { return nil }
            let range = DateIntervalFormatter()
            range.dateStyle = .long
            range.timeStyle = .none
            range.timeZone = zone
            var names: [String: Int] = [:]
            let sessions = event.sessions.compactMap { session -> RaceSession? in
                let timed = session.startsAt.flatMap { try? Date($0, strategy: .iso8601) }
                guard let date = timed ?? session.date.flatMap({ Self.day($0, in: zone) }) else { return nil }
                // Named, not numbered, so a reminder stays with its session when others are added.
                names[session.name, default: 0] += 1
                let id = names[session.name] == 1 ? session.name : "\(session.name) \(names[session.name]!)"
                return RaceSession(id: id, name: session.name, date: date,
                                   hasPublishedTime: timed != nil, isRace: session.race ?? false)
            }
            let archived = event.id == "daytona-2026"
            return RaceWeekend(
                id: event.id, name: event.name, track: event.track,
                dates: range.string(from: first, to: last), timeZone: zone, source: event.url,
                sourceTitle: archived ? "Official IMSA results" : "Official IMSA event page",
                sessions: sessions,
                entries: event.entries.compactMap(\.value).sorted(by: CarEntry.listOrder),
                guide: nil, frequency: event.frequency,
                ends: last.addingTimeInterval(24 * 3600),
                starts: first
            )
        }
    }

    /// Noon at the track, so the day never shifts when formatted.
    private static func day(_ text: String, in zone: TimeZone) -> Date? {
        let parts = text.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12))
    }
}

// MARK: - Live timing

struct LiveFeed: Decodable {
    struct Car: Decodable {
        let number: String
        let classId: String
        /// Overall running position.
        let position: Int?
        let classPosition: Int?
        let driver, vehicle, classGap, lastLap, team: String?
        /// Races only; neither is sent by older servers.
        var battle: ImsaBattles?
        var pit: ImsaPit?
    }
    struct Session: Decodable {
        let event, session: String
        /// When IMSA last changed its file, in epoch milliseconds.
        let updatedAt: Double
        var flag, remaining, elapsed: String?
        /// When the server last heard the flag, by its clock; older servers don't send it.
        var flagHeardAt: Double?
        /// When the leaderboard or the flag and clock last changed; older servers don't send it.
        var feedChangedAt: Double?
        let cars: [Car]
        /// When IMSA's last change happened by this phone's clock; never sent by the server.
        var seen: Date?
        /// `flagHeardAt` by this phone's clock; never sent by the server.
        var heard: Date?
        /// `feedChangedAt` by this phone's clock; never sent by the server.
        var changed: Date?

        /// The flag's heard time, where it can stand in for an older car table. A dead feed still
        /// answers, so only under a red, or while the feed was changing in the last two minutes.
        var vouched: Date? {
            guard let heard else { return nil }
            let moving = changed.map { heard.timeIntervalSince($0) <= 120 } == true
            return TowerFlag(flag) == .red || moving ? heard : nil
        }
        var updated: Date { seen ?? Date(timeIntervalSince1970: updatedAt / 1000) }
        var isFinished: Bool { TowerFlag(flag) == .checkered }
    }
    var live: Session?
    var eventId: String?
    /// The server's clock when it answered, in epoch milliseconds.
    let now: Double?

    /// A session is this old by the server's clock when it arrives, and ages by the phone's
    /// from then on, so the two clocks never have to agree.
    mutating func received(at date: Date) {
        guard let now, let updatedAt = live?.updatedAt else { return }
        live?.seen = date.addingTimeInterval(-max(0, now - updatedAt) / 1000)
        if let heardAt = live?.flagHeardAt { live?.heard = date.addingTimeInterval(-max(0, now - heardAt) / 1000) }
        if let changedAt = live?.feedChangedAt { live?.changed = date.addingTimeInterval(-max(0, now - changedAt) / 1000) }
    }

    /// An answer longer than this on the way is dropped.
    static let lateAfter: TimeInterval = 20

    /// How long a final result stays up after its session, once the server has dropped it.
    static let finalShownFor: TimeInterval = 24 * 3600

    /// The answer as it came, with the flag and elapsed time of `shown`.
    static func marking(_ data: Data, as shown: Session?) -> Data {
        guard var answer = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              var live = answer["live"] as? [String: Any], let shown else { return data }
        live["flag"] = shown.flag
        live["elapsed"] = shown.elapsed
        answer["live"] = live
        return (try? JSONSerialization.data(withJSONObject: answer, options: .sortedKeys)) ?? data
    }

    /// What to show after `next` arrives over `held`. A final result stays until another
    /// session has cars, or for a day.
    static func following(_ held: LiveFeed?, with next: LiveFeed, at date: Date) -> LiveFeed {
        guard let held, let done = held.live, done.isFinished else { return next }
        guard let session = next.live, !session.cars.isEmpty else {
            return date.timeIntervalSince(done.updated) < finalShownFor ? held : next
        }
        // The same session sent again without its flag is still over.
        guard session.flag == nil, session.event == done.event, session.session == done.session,
              abs(session.updatedAt - done.updatedAt) < ImsaPit.sameSessionMillis else { return next }
        var over = next
        over.live?.flag = done.flag
        over.live?.elapsed = session.elapsed ?? done.elapsed
        return over
    }
}

// MARK: - Server and saved files

struct RaceServer: Equatable {
    let base: URL

    /// Accepts "192.168.1.20:8080" as well as a full https address.
    init?(_ text: String) {
        var text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        while text.hasSuffix("/") { text.removeLast() }
        guard !text.isEmpty else { return nil }
        if !text.contains("://") {
            // Addresses on the home network are plain HTTP; named hosts need HTTPS on iOS.
            let host = URL(string: "http://" + text)?.host() ?? ""
            let local = !host.contains(".") || host.hasSuffix(".local")
                || host.allSatisfy { $0.isNumber || $0 == "." }
            text = (local ? "http://" : "https://") + text
        }
        guard let url = URL(string: text), ["http", "https"].contains(url.scheme), url.host() != nil else { return nil }
        base = url
    }

    /// The host and any port, as typed in Settings.
    var name: String {
        (base.host() ?? base.absoluteString) + (base.port.map { ":\($0)" } ?? "")
    }

    /// A weak signal can trickle for minutes, so each request also has a total limit.
    static let quick = session(limit: 30)
    /// What a save reads can take as long as it keeps arriving.
    nonisolated static let downloads = URLSession(configuration: .default)

    private static func session(limit: TimeInterval) -> URLSession {
        let configuration = URLSessionConfiguration.default
        configuration.timeoutIntervalForResource = limit
        return URLSession(configuration: configuration)
    }

    func url(_ path: String, query: [URLQueryItem] = []) -> URL {
        let url = base.appending(path: "api/v1/" + path)
        return query.isEmpty ? url : url.appending(queryItems: query)
    }

    func fetch(_ path: String, query: [URLQueryItem] = [], download: Bool = false) async throws -> (Data, Int) {
        var request = URLRequest(url: url(path, query: query))
        request.timeoutInterval = download ? 60 : 15
        request.cachePolicy = .reloadIgnoringLocalCacheData
        let (data, response) = try await (download ? Self.downloads : Self.quick).data(for: request)
        return (data, (response as? HTTPURLResponse)?.statusCode ?? 0)
    }

    /// Saved files are kept apart for each server address.
    func folder(in root: URL = URL.applicationSupportDirectory) -> URL {
        let key = base.absoluteString.map { $0.isLetter || $0.isNumber ? $0 : "_" }
        return root.appending(path: String(key), directoryHint: .isDirectory)
    }

    /// Server ids become folder names.
    static func isSafeID(_ id: String) -> Bool {
        !id.isEmpty && id.allSatisfy { $0.isLetter || $0.isNumber || $0 == "-" }
    }

    static func problem(_ error: Error) -> String {
        switch (error as? URLError)?.code {
        case .secureConnectionFailed, .serverCertificateUntrusted, .serverCertificateHasBadDate,
             .serverCertificateHasUnknownRoot, .serverCertificateNotYetValid:
            "The secure connection failed. Check the server's certificate."
        case .appTransportSecurityRequiresSecureConnection:
            "iOS needs https:// for this address."
        case .badServerResponse, nil:
            "Reached the server, but it needs an update for this app."
        default:
            "Can't reach the server. Check the address and your network."
        }
    }
}

struct SavedGuide: Codable, Equatable {
    let label: String
    let savedAt: Date
    let pictures: Int
    let hasPDF: Bool
    let bytes: Int
    /// The server's mark for the guide as saved; nil for copies saved before it was kept.
    var revision: String?
}

enum GuideDownload {
    private struct Guide: Decodable {
        let id, label: String
        let cars: [String]
        let pdf: Bool
        /// Changes with any file in the guide; older servers don't send it.
        let revision: String?
        let eventId: String?
        let entries: [Lossy<CarEntry>]?
        /// The day of the race the guide was drawn for.
        var raceDate: String?

        var event: String { eventId ?? id }
    }

    /// The roster that came with a saved guide, with its PDF page numbers.
    static func entries(_ id: String, in folder: URL) -> [CarEntry] {
        let file = folder.appending(path: "guides/\(id)/entries.json")
        return (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode([CarEntry].self, from: $0) } ?? []
    }

    static func saved(_ id: String, in folder: URL) -> SavedGuide? {
        let file = folder.appending(path: "guides/\(id)/info.json")
        return (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(SavedGuide.self, from: $0) }
    }

    /// The newest guide with pictures for a race before `today` ("2026-12-26"), by the web's rule.
    /// `ends` gives the last day of each weekend the app knows, for a guide without a race date.
    static func latestRace(before today: String, ends: [String: String], get: RaceGet) async throws
        -> (event: String, revision: String?)? {
        let (listing, status) = try await get("series/\(Series.imsa.rawValue)/guides")
        guard status == 200 else { throw URLError(.badServerResponse) }
        return try JSONDecoder().decode([Guide].self, from: listing)
            .compactMap { guide -> (date: String, guide: Guide)? in
                let date = guide.raceDate ?? (guide.event == "daytona-2026" ? "2026-01-25" : ends[guide.event])
                guard let date, date < today, !guide.cars.isEmpty else { return nil }
                return (date, guide)
            }
            .max { $0.date < $1.date }
            .map { ($0.guide.event, $0.guide.revision) }
    }

    /// The automatic pictures live apart from "Save weekend", so neither touches the other's files.
    /// Named by a hash of the whole address: `folder(in:)` alone reads "/race-a" and "/race_a" alike.
    static func artRoot(for server: RaceServer, in root: URL = URL.applicationSupportDirectory) -> URL {
        let address = SHA256.hash(data: Data(server.base.absoluteString.utf8))
            .prefix(8).map { String(format: "%02x", $0) }.joined()
        return root.appending(path: "latest-art/\(address)", directoryHint: .isDirectory)
    }

    /// What the files in a half-finished download belong to.
    private struct Pending: Codable, Equatable {
        let id, label: String
        let names: [String]
        let revision: String?
    }

    /// Half a download is picked up again for this long.
    private static let resumable: TimeInterval = 24 * 3600

    /// The server's tag for each file in a copy, by the path it was fetched from.
    private static func tags(in copy: URL) -> [String: String] {
        let file = copy.appending(path: "tags.json")
        return (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode([String: String].self, from: $0) } ?? [:]
    }

    static func staging(_ event: String, in folder: URL) -> URL {
        folder.appending(path: "guides/.staging-\(event)", directoryHint: .isDirectory)
    }

    /// Downloads the weekend's guide, or the 2026 one it borrows art from, then swaps it in whole,
    /// so a dropped signal leaves the previous copy usable. Finished files wait for the next try.
    static func save(for weekendID: String, from server: RaceServer,
                     in root: URL = URL.applicationSupportDirectory, withPDF: Bool = true,
                     get: RaceGet, download: RaceDownload,
                     progress: @escaping @MainActor (Double) -> Void) async throws -> String? {
        let path = "series/\(Series.imsa.rawValue)/guides"
        let (listing, status) = try await get(path)
        guard status == 200 else { throw URLError(.badServerResponse) }
        let guides = try JSONDecoder().decode([Guide].self, from: listing)
        // A guide saved for this weekend but no longer listed is one the server can't read, which
        // mustn't pass for an update by way of the 2026 one.
        if !guides.contains(where: { $0.event == weekendID }), saved(weekendID, in: server.folder(in: root)) != nil {
            throw URLError(.badServerResponse)
        }
        guard let guide = guides.first(where: { $0.event == weekendID })
            ?? guides.first(where: { $0.event == "daytona-2026" }),
            isSafeGuide(guide) else { return nil }
        let files = FileManager.default
        var folder = server.folder(in: root)
        try files.createDirectory(at: folder.appending(path: "guides"), withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try folder.setResourceValues(values)

        let cars = guide.cars.filter(RaceServer.isSafeNumber)
        var names = cars.map { "cars/\($0).jpg" }
        let pdf = withPDF && guide.pdf
        if pdf { names.append("guide.pdf") }
        let entries = (guide.entries ?? []).compactMap(\.value)
        // A server that can't read its guide lists less of it, which mustn't replace a good copy.
        let held = saved(guide.event, in: folder)
        if cars.isEmpty && (held?.pictures ?? 0) > 0 || withPDF && !guide.pdf && held?.hasPDF == true
            || entries.isEmpty && !Self.entries(guide.event, in: folder).isEmpty {
            throw URLError(.badServerResponse)
        }
        if names.isEmpty { return nil }

        let staging = staging(guide.event, in: folder)
        let pending = Pending(id: guide.id, label: guide.label, names: names, revision: guide.revision)
        let note = staging.appending(path: "pending.json")
        let noted = (try? Data(contentsOf: note)).flatMap { try? JSONDecoder().decode(Pending.self, from: $0) }
        let started = try? note.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
        // Another guide, or one begun long ago, starts over.
        if noted != pending || Date.now.timeIntervalSince(started ?? .distantPast) > resumable {
            try? files.removeItem(at: staging)
            try files.createDirectory(at: staging.appending(path: "cars"), withIntermediateDirectories: true)
            try JSONEncoder().encode(pending).write(to: note)
        }

        // Filed under the event it covers, which is what the app looks up.
        let destination = folder.appending(path: "guides/\(guide.event)", directoryHint: .isDirectory)
        // Only read here: the installed copy stays whole until the new one replaces it.
        let installed = tags(in: destination)
        var arrived = tags(in: staging)
        var bytes = 0
        let count = Double(names.count)
        for (index, name) in names.enumerated() {
            let file = staging.appending(path: name)
            if !files.fileExists(atPath: file.path) {
                let remote = "\(path)/\(guide.id)/\(name)"
                let old = destination.appending(path: name)
                let held = installed[remote].flatMap {
                    isReadable(old) ? ResumingDownload.Held(tag: $0, file: old) : nil
                }
                let tag = try await download(remote, file, held) { part in
                    Task { @MainActor in progress((Double(index) + part) / count) }
                }
                guard isReadable(file) else {
                    try? files.removeItem(at: file)
                    throw URLError(.cannotDecodeContentData)
                }
                arrived[remote] = tag
                try JSONEncoder().encode(arrived).write(to: staging.appending(path: "tags.json"), options: .atomic)
            }
            bytes += ResumingDownload.size(file)
            progress(Double(index + 1) / Double(names.count))
        }
        try JSONEncoder().encode(entries).write(to: staging.appending(path: "entries.json"))
        let info = SavedGuide(label: guide.label, savedAt: .now, pictures: cars.count, hasPDF: pdf, bytes: bytes,
                              revision: guide.revision)
        try JSONEncoder().encode(info).write(to: staging.appending(path: "info.json"))
        try files.removeItem(at: note)

        try RaceServer.install(staging, at: destination)
        return guide.event
    }

    /// Whether a picture opens, or a PDF starts and ends like one: a half-copied one has no end.
    static func isReadable(_ file: URL) -> Bool {
        guard file.pathExtension == "pdf" else { return UIImage(contentsOfFile: file.path) != nil }
        let handle = try? FileHandle(forReadingFrom: file)
        defer { try? handle?.close() }
        guard (try? handle?.read(upToCount: 5)) == Data("%PDF-".utf8),
              let length = try? handle?.seekToEnd(),
              (try? handle?.seek(toOffset: length > 1024 ? length - 1024 : 0)) != nil,
              let end = try? handle?.readToEnd() else { return false }
        return end.range(of: Data("%%EOF".utf8)) != nil
    }

    private static func isSafeGuide(_ guide: Guide) -> Bool {
        RaceServer.isSafeID(guide.id) && RaceServer.isSafeID(guide.event)
    }
}
