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
    struct Row: Decodable, Identifiable {
        let position: Int
        let carNumber, firstName, lastName: String
        let markers: [String]
        /// In the Chase.
        let highlight: Bool
        let time, speed, gap: String

        var id: String { carNumber }
        var name: String { ([firstName, lastName] + markers).filter { !$0.isEmpty }.joined(separator: " ") }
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

/// What the server last said about one NASCAR series.
struct NascarWeekend {
    var schedule: NascarSchedule?
    var qualifying: NascarQualifying?
    /// Why there is no schedule, or why the one on screen may be old.
    var problem: String?
}
