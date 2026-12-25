import Foundation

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

struct NascarSchedule: Decodable {
    struct Session: Decodable {
        let name: String
        /// "Fri, Oct 9"
        let day: String
        /// "5:00 PM ET"
        let time: String
        /// Epoch milliseconds.
        let startsAt: Double
        let done: Bool
        let cancelled: Bool

        var date: Date { Date(timeIntervalSince1970: startsAt / 1000) }
    }
    struct Network: Decodable { let name: String }

    let title: String
    let raceName: String
    let venue: String
    let sessions: [Session]
    let tv: Network?
    let radio: String?

    /// Sessions with their reminder ids. Repeated names are counted, as for IMSA.
    func reminders(for series: Series) -> [(id: String, session: Session)] {
        var names: [String: Int] = [:]
        return sessions.map { session in
            names[session.name, default: 0] += 1
            let count = names[session.name]!
            let name = count == 1 ? session.name : "\(session.name) \(count)"
            return ("\(series.reminderPrefix)\(raceName)/\(name)", session)
        }
    }
}

struct NascarQualifying: Decodable {
    struct Row: Decodable, Identifiable, NascarDriver {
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
struct NascarStatus: Decodable {
    struct Progress: Decodable {
        let lap, totalLaps: Int
        let stage: Int?
    }
    struct Line: Decodable { let label, value: String }
    struct Header: Decodable { let raceName, venue: String }

    let header: Header
    let progress: Progress?
    /// Used by practice and qualifying, which have no race length.
    let statusLines: [Line]
    let flag: String
    /// Epoch milliseconds, only while the session is running.
    let updatedAt: Double?
    let final: Bool

    var flagTitle: String {
        switch flag {
        case "green": "Green flag"
        case "yellow": "Caution"
        case "red": "Red flag"
        case "white": "White flag"
        case "checkered": "Checkered flag"
        case "stage-green", "stage-yellow": "Stage complete"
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

struct NascarOrder: Decodable {
    struct Row: Decodable, NascarDriver {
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

struct NascarResults: Decodable {
    struct Row: Decodable, NascarDriver {
        let position: Int
        let carNumber, firstName, lastName: String
        let markers: [String]
        let highlight: Bool
        let start, led, status, points: String
    }
    let raceName, venue, date, summary: String
    let rows: [Row]
}

struct NascarChase: Decodable {
    struct Row: Decodable {
        let rank: Int
        let carNumber, firstName, lastName, points, gap, running, earned: String
    }
    let title: String
    let rows: [Row]
}

/// Either the session in progress or, between sessions, the last race's results.
struct NascarTiming {
    var status: NascarStatus?
    var order: NascarOrder?
    var results: NascarResults?
    var problem: String?

    var isLive: Bool { order != nil }
}

/// What the server last said about one NASCAR series.
struct NascarWeekend {
    var schedule: NascarSchedule?
    var qualifying: NascarQualifying?
    var chase: NascarChase?
    /// Why there is no schedule, or why the one on screen may be old.
    var problem: String?
}
