import Foundation

/// The choice at the top of each screen.
enum Sport: CaseIterable {
    case imsa, nascar

    var title: String { self == .imsa ? "IMSA" : "NASCAR" }
}

/// The series the app can show. The raw value is the server's id.
enum Series: String, CaseIterable {
    case imsa = "weathertech"
    case cup
    case oreilly
    case truck = "craftsman"

    var title: String {
        switch self {
        case .imsa: "IMSA"
        case .cup: "Cup"
        case .oreilly: "O'Reilly"
        case .truck: "Truck"
        }
    }

    /// Keeps NASCAR reminders apart from IMSA's, which are named after their weekend.
    var reminderPrefix: String { "nascar:\(rawValue):" }
}

struct NascarSchedule: Codable {
    struct Session: Codable {
        let name: String
        /// "practice", "qualifying" or "race".
        let kind: String
        /// "Fri, Oct 9"
        let day: String
        /// "5:00 PM ET"
        let time: String
        /// Epoch milliseconds.
        let startsAt: Double
        let done: Bool
        let cancelled: Bool
        /// The network, or "Not listed"; absent from older servers.
        var watch: String?
        /// False until NASCAR publishes a time; absent from older servers.
        var timed: Bool?

        var date: Date { Date(timeIntervalSince1970: startsAt / 1000) }
        /// Until NASCAR publishes a time, a race is listed at midnight.
        var hasTime: Bool { timed ?? (time != "12:00 AM ET") }
    }
    struct Network: Codable { let name: String }

    let title: String
    let raceName: String
    let venue: String
    let sessions: [Session]
    let tv: Network?
    let radio: String?

    /// Sessions with their reminder ids. NASCAR renames races and sessions once sponsors are
    /// set, so ids use only the kind and its count; the server sends one weekend at a time.
    func reminders(for series: Series) -> [(id: String, session: Session)] {
        var counts: [String: Int] = [:]
        return sessions.map { session in
            counts[session.kind, default: 0] += 1
            return ("\(series.reminderPrefix)\(session.kind)/\(counts[session.kind]!)", session)
        }
    }
}

struct NascarQualifying: Codable {
    struct Row: Codable, Identifiable, NascarDriver {
        let position: Int
        let carNumber, firstName, lastName: String
        let markers: [String]
        /// In the Chase.
        let highlight: Bool
        let time, speed, gap: String

        var id: String { carNumber }
    }

    /// "live", "final" or "rulebook".
    let status: String
    let title: String
    let label: String
    let pole: String?
    /// Rulebook lineups have no times.
    let timed: Bool
    let rows: [Row]
    let notes: [String]
}

/// Flag and lap for the session in progress or just finished (the server's pace card).
struct NascarStatus: Codable {
    struct Progress: Codable {
        let lap, totalLaps: Int
        let stage: Int?
    }
    struct Line: Codable { let label, value: String }
    struct Header: Codable { let raceName, venue: String }

    let header: Header
    let progress: Progress?
    /// Used by practice and qualifying, which have no race length.
    let statusLines: [Line]
    let flag: String
    /// Epoch milliseconds, only while the session is running.
    let updatedAt: Double?
    let final: Bool
    /// "2026-11-08"; older servers don't send it.
    let raceDate: String?

    var flagTitle: String {
        switch flag {
        case "green": "Green flag"
        case "yellow": "Caution"
        case "red": "Red flag"
        case "white": "White flag"
        case "checkered": "Checkered flag"
        case "stage-green", "stage-yellow": "End of stage"
        default: "No flag"
        }
    }

    var lapTitle: String {
        guard let progress else { return statusLines.map { "\($0.label): \($0.value)" }.joined(separator: " · ") }
        let stage = progress.stage.map { "Stage \($0) · " } ?? ""
        return "\(stage)Lap \(progress.lap) of \(progress.totalLaps)"
    }
}

/// A driver line, wherever the server lists drivers.
protocol NascarDriver {
    var carNumber: String { get }
    var firstName: String { get }
    var lastName: String { get }
    var markers: [String] { get }
}

extension NascarDriver {
    var name: String { ([firstName, lastName] + markers).filter { !$0.isEmpty }.joined(separator: " ") }
}

struct NascarOrder: Codable {
    struct Row: Codable, NascarDriver {
        let position: Int
        let carNumber, firstName, lastName: String
        let markers: [String]
        let highlight: Bool
        let lastLap, gapToLeader, interval, lapsSincePit, avgLap: String
    }
    /// "practice" covers qualifying too: ranked by best lap.
    let mode: String?
    let rows: [Row]
}

struct NascarResults: Codable {
    struct Row: Codable, NascarDriver {
        let position: Int
        let carNumber, firstName, lastName: String
        let markers: [String]
        let highlight: Bool
        let start, led, status, points: String
    }
    let raceName, venue, date, summary: String
    let rows: [Row]
}

struct NascarChase: Codable {
    struct Row: Codable {
        let rank: Int
        let carNumber, firstName, lastName, points, gap, running, earned: String
    }
    let title: String
    let rows: [Row]
    /// True once the season is over. Absent before that, and from an older server.
    var final: Bool?

    /// What the first in the standings is called.
    var first: String { final == true ? "Champion" : "Leader" }
}

/// The server's own view of NASCAR's live feed.
struct NascarFeed: Codable {
    struct Status: Codable {
        let seriesId: String
        /// Epoch milliseconds of the server's last successful check.
        let polledAt: Double
        /// False once the feed has stopped changing.
        let active: Bool
    }
    let live: Status?
    /// The server's clock, so the phone's doesn't matter.
    let now: Double

    func isRunning(_ series: Series) -> Bool { live?.seriesId == series.rawValue && live?.active == true }
    var age: Double { live.map { max(0, (now - $0.polledAt) / 1000) } ?? 0 }
}

/// Either the session in progress or just finished, or the last race's results.
struct NascarTiming: Codable {
    var status: NascarStatus?
    var order: NascarOrder?
    var results: NascarResults?
    var problem: String?
    /// How old the server's feed was, in seconds, when this was fetched.
    var feedAge: Double = 0
    var checked = Date.now
    /// False once the server's feed has stopped moving, as in a race suspended overnight.
    var running = true
    /// Read back from the phone and not yet replaced by the server.
    var cached: Bool?
    /// The server answered that it has no session or finished race to show.
    var quiet: Bool?

    var isLive: Bool { order != nil && status?.final == false && running }

    /// The winner of the last race, and which race. Until NASCAR posts results, the server sends
    /// the finished race's final running order instead.
    var lastWinner: (driver: any NascarDriver, race: String)? {
        if let results {
            return results.rows.first { $0.position == 1 }.map { ($0, "\(results.raceName) · \(results.date)") }
        }
        guard let status, status.final, let order, order.mode != "practice" else { return nil }
        return order.rows.first { $0.position == 1 }.map { ($0, status.header.raceName) }
    }

    /// When the server last had this.
    var asOf: Date { checked.addingTimeInterval(-feedAge) }

    /// Read back from the phone, or the server's last try failed.
    var isOld: Bool { cached == true || problem != nil }

    /// Flags and laps can stand still for minutes, so only the server's feed checks count.
    func isStale(at now: Date) -> Bool {
        isOld || !running || now > staleFrom
    }

    /// When it turns old with no further word.
    var staleFrom: Date { checked.addingTimeInterval(90 - feedAge) }
}

extension NascarTiming {
    /// This, unless `other` was fetched since.
    func keeping(newer other: NascarTiming?) -> NascarTiming {
        other.map { $0.checked > checked ? $0 : self } ?? self
    }
}

/// What the server last said about one NASCAR series.
struct NascarWeekend: Codable {
    var schedule: NascarSchedule?
    var qualifying: NascarQualifying?
    var chase: NascarChase?
    /// Why there is no schedule, or why the one on screen may be old.
    var problem: String?
    /// When the schedule and qualifying, and the standings, were last fetched.
    var checked: Date?
    var chaseChecked: Date?

    /// This, with whatever `other` fetched since.
    func keeping(newer other: NascarWeekend?) -> NascarWeekend {
        guard let other else { return self }
        var next = self
        if other.checked ?? .distantPast > checked ?? .distantPast {
            next.schedule = other.schedule
            next.qualifying = other.qualifying
            next.problem = other.problem
            next.checked = other.checked
        }
        if other.chaseChecked ?? .distantPast > chaseChecked ?? .distantPast {
            next.chase = other.chase
            next.chaseChecked = other.chaseChecked
        }
        return next
    }

    /// Between seasons "no upcoming race" is an answer, not a failure.
    var answeredNoRace: Bool { problem == RaceServer.noRace || problem == RaceServer.noRaceListed }
    /// The last read failed.
    var unreachable: Bool { problem != nil && !answeredNoRace }

    /// A kept copy of a live session is no longer live.
    func qualifyingLabel(at now: Date = .now) -> String? {
        guard let qualifying else { return nil }
        let old = problem != nil || now.timeIntervalSince(checked ?? .distantPast) > 90
        return qualifying.status == "live" && old ? "Last seen, not live" : qualifying.label
    }
}

/// The last copy of each NASCAR screen and its number art, kept per server for no signal.
extension RaceServer {
    func nascarFile(_ series: Series, _ name: String, in root: URL = URL.applicationSupportDirectory) -> URL {
        folder(in: root).appending(path: "nascar/\(series.rawValue)/\(name)")
    }

    func keep(_ data: Data, at file: URL, received: Date = .now) {
        SavedCopies.write(data, to: file, received: received)
    }

    func keep(_ value: some Encodable, _ series: Series, _ name: String) {
        keepJSON(value, at: nascarFile(series, name))
    }

    /// Keys in a fixed order, so an unchanged value gives the same bytes and isn't rewritten.
    func keepJSON(_ value: some Encodable, at file: URL) {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        if let data = try? encoder.encode(value) { keep(data, at: file) }
    }

    func kept<Value: Decodable>(_ series: Series, _ name: String) -> Value? {
        SavedCopies.read(nascarFile(series, name)).flatMap { try? JSONDecoder().decode(Value.self, from: $0) }
    }
}
