import SwiftUI

// IMSA class battles, pit stops and stints, as the server builds them. Times and counts are
// shown in the server's own words; nothing is worked out on the phone.

struct ImsaBattles: Decodable {
    struct Rival: Decodable {
        let number: String
        let driver: String?
        let inPit: Bool
        /// "1.234s", "2 laps", or "—" when the feed doesn't settle it.
        let text: String
    }
    let ahead, behind: Rival?

    var summary: String? {
        let parts = [ahead.map { "Ahead \($0.text)" }, behind.map { "Behind \($0.text)" }].compactMap { $0 }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }
}

struct ImsaPit: Decodable {
    struct Time: Decodable {
        /// False when the start wasn't seen, so the text is "at least" and ends in "+".
        let startSeen: Bool
        /// "42m", "12m+" or "In pit".
        let text: String

        var atLeast: Bool { text.hasSuffix("+") }
    }
    struct Stint: Decodable {
        let number: Int
        let driver: String?
        /// "42m" or "Not seen".
        let text: String
        let current: Bool
    }
    struct NextStop: Decodable {
        /// Epoch milliseconds.
        let estimatedAt: Double
        /// "in about 12 min" or "due now", as of the last update.
        let text: String
        let basedOnStints: Int

        /// A countdown from an old update would be wrong, so a kept copy gives the clock time.
        func shown(stale: Bool) -> String {
            guard stale else { return text }
            let time = Date(timeIntervalSince1970: estimatedAt / 1000)
            return "around \(time.formatted(date: .omitted, time: .shortened)), from the last update"
        }
    }

    let stops, driverChanges: Int
    let driverChangesComplete: Bool
    let stint: Time
    let inCar: Time?
    let nextStop: NextStop?
    let history: [Stint]
    let missedStints: Int

    var stopsText: String { "\(stops) \(stops == 1 ? "stop" : "stops")" }
    var driverChangesText: String { driverChangesComplete ? "\(driverChanges)" : "at least \(driverChanges)" }
    var summary: String {
        "\(stint.text == "In pit" ? "In pit" : "Stint \(stint.text)") · \(stopsText)"
    }
}

/// The class battle and pit record on a live car's detail screen.
struct StintSections: View {
    let battle: ImsaBattles?
    let pit: ImsaPit?
    let stale: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let battle {
                header(stale ? "Class battle at last update" : "Class battle")
                rival("Ahead", battle.ahead, none: "No car ahead in class")
                rival("Behind", battle.behind, none: "No car behind in class")
            }
            if let pit {
                header(stale ? "Pit and stints at last update" : "Pit and stints")
                fact("Pit stops", "\(pit.stops)")
                fact("Current stint", pit.stint.text)
                if let inCar = pit.inCar {
                    fact("Time in car", inCar.text)
                }
                fact("Driver changes", pit.driverChangesText)
                if let next = pit.nextStop {
                    fact("Next stop (estimate)", next.shown(stale: stale))
                    note("Estimated from this car's last \(next.basedOnStints) stints. Cautions, damage and drive-time rules can change it.")
                }
                if pit.stint.atLeast || pit.inCar?.atLeast == true {
                    note("+ means at least: the start wasn't seen.")
                }
                if !pit.history.isEmpty {
                    header("Stint history")
                    ForEach(pit.history.reversed(), id: \.number) { stint in
                        fact("Stint \(stint.number)\(stint.current ? stale ? " · running at last update" : " · now" : "")",
                             "\(stint.driver ?? "Driver not named") · \(stint.text)")
                    }
                }
                if pit.missedStints > 0 {
                    note("\(pit.missedStints) \(pit.missedStints == 1 ? "stint wasn't" : "stints weren't") seen.")
                }
            }
        }
    }

    private func header(_ text: String) -> some View {
        Text(text).font(.headline).accessibilityAddTraits(.isHeader)
    }

    private func note(_ text: String) -> some View {
        Text(text).font(.caption).foregroundStyle(RacePalette.quiet)
    }

    private func rival(_ title: String, _ car: ImsaBattles.Rival?, none: String) -> some View {
        fact(title, car.map {
            "#\($0.number)\($0.driver.map { " \($0)" } ?? "") · \($0.text)\($0.inPit ? " · in pit" : "")"
        } ?? none)
    }

    private func fact(_ title: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.caption).foregroundStyle(RacePalette.quiet)
            Text(value).font(.subheadline.weight(.semibold).monospacedDigit())
            Divider()
        }
        .accessibilityElement(children: .combine)
    }
}
