import Foundation

enum RaceClass: String, CaseIterable, Decodable {
    case gtp = "GTP"
    case lmp2 = "LMP2"
    case gtdPro = "GTDPRO"
    case gtd = "GTD"

    var title: String {
        self == .gtdPro ? "GTD PRO" : rawValue
    }
}

struct CarEntry: Decodable, Identifiable, Hashable {
    let number: String
    let classId: RaceClass
    let team: String
    let vehicle: String
    let drivers: [String]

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
    let entries: [CarEntry]
    let guide: URL?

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
        let guideUrl: URL?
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
                guide: daytona.guideUrl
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
                guide: nil
            )
        ]
    }
}
