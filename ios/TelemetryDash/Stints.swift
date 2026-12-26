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
    /// Cars run further back, but the next one is missing; not sent by older servers.
    let behindUnknown: Bool?

    /// What an empty slot says: only P1 is known to have nobody ahead.
    static func noneAhead(position: Int?) -> String { position == 1 ? "Leads the class" : "Not known" }
    var noneBehind: String { behindUnknown == true ? "Not known" : "No car behind" }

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
        /// Nil when the start or end wasn't seen.
        let seconds: Double?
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
    var driverChangesText: String {
        if driverChangesComplete { return "\(driverChanges)" }
        return driverChanges == 0 ? "Not known" : "At least \(driverChanges)"
    }
    var summary: String {
        "\(stint.text == "In pit" ? "In pit" : "Stint \(stint.text)") · \(stopsText)"
    }
}

/// One car's stint history, which live timing leaves out; fetched while its detail screen is open.
struct ImsaCarHistory: Decodable {
    let event, session: String
    /// Epoch milliseconds.
    let updatedAt: Double
    let history: [ImsaPit.Stint]

    /// Longer than any race: further apart, the same names are another year's session.
    func belongs(to live: LiveFeed.Session) -> Bool {
        event == live.event && session == live.session && abs(live.updatedAt - updatedAt) < ImsaPit.sameSessionMillis
    }
}

extension RaceServer {
    private func historyFile(_ number: String, in root: URL) -> URL {
        folder(in: root).appending(path: "history/\(number).json")
    }

    /// The last history fetched for this car.
    func keptCarHistory(_ number: String, in root: URL = URL.applicationSupportDirectory) -> ImsaCarHistory? {
        guard RaceServer.isSafeNumber(number),
              let data = SavedCopies.read(historyFile(number, in: root)) else { return nil }
        return try? JSONDecoder().decode(ImsaCarHistory.self, from: data)
    }

    /// Fetches and keeps a car's history. Nil, leaving the kept copy, when it can't be read.
    func carHistory(_ number: String, in root: URL = URL.applicationSupportDirectory,
                    get: RaceGet) async -> ImsaCarHistory? {
        guard RaceServer.isSafeNumber(number),
              let (data, status) = try? await get("series/\(Series.imsa.rawValue)/live/cars/\(number)"),
              status == 200,
              let history = try? JSONDecoder().decode(ImsaCarHistory.self, from: data) else { return nil }
        keep(data, at: historyFile(number, in: root))
        return history
    }
}

/// The class battle and pit record on a live car's detail screen.
struct StintSections: View {
    let car: CarEntry
    let driver: String?
    let position: Int?
    let battle: ImsaBattles?
    let pit: ImsaPit?
    let stale: Bool
    /// The history fetched for this car, if it is from the session on screen.
    let fetched: ImsaCarHistory?
    let updatedAt: Double
    /// Nothing is still running or coming after the checkered flag.
    var finished = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let battle {
                PageHeading("Class battle")
                ClassBattle(battle: battle, car: car, driver: driver, position: position, stale: stale)
            }
            if let pit {
                PageHeading("Stints")
                Figures(items: figures(pit), stale: stale)
                if let next = pit.nextStop, !finished {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Next stop (estimate)").font(.tower(.caption, .heavy)).foregroundStyle(RacePalette.quiet)
                        Text(next.shown(stale: stale)).font(.tower(.title3)).monospacedDigit()
                    }
                    .accessibilityElement(children: .combine)
                    note("Estimated from this car's last \(next.basedOnStints) stints. Cautions, damage and drive-time rules can change it.")
                }
                if pit.stint.atLeast || pit.inCar?.atLeast == true {
                    note("“+” means at least that long. The start wasn't seen.")
                }
                // Older servers send the history with the car.
                let history = pit.history.isEmpty ? fetched?.history ?? [] : pit.history
                let asOf = pit.history.isEmpty
                    ? fetched.flatMap { updatedAt - $0.updatedAt > 60_000 ? $0.updatedAt : nil } : nil
                if !history.isEmpty {
                    PageHeading(asOf.map {
                        "Stint history as of \(Date(timeIntervalSince1970: $0 / 1000).formatted(date: .omitted, time: .shortened))"
                    } ?? "Stint history")
                    let blocks = StintBlock.blocks(history)
                    let old = stale || asOf != nil
                    StintTimeline(blocks: blocks,
                                  texts: Dictionary(history.map { ($0.number, $0.text) }, uniquingKeysWith: { $1 }),
                                  stale: old)
                    VStack(spacing: 2) {
                        ForEach(history.reversed(), id: \.number) { stint in
                            row(stint, color: StintBlock.color(stint.driver, in: blocks), old: old)
                        }
                    }
                }
                if pit.missedStints > 0 {
                    note("\(pit.missedStints) \(pit.missedStints == 1 ? "stint wasn't" : "stints weren't") seen.")
                }
            }
        }
    }

    private func figures(_ pit: ImsaPit) -> [(label: String, value: String)] {
        var figures = [("Pit stops", "\(pit.stops)"), ("This stint", pit.stint.text)]
        if let inCar = pit.inCar { figures.append(("In car", inCar.text)) }
        figures.append(("Driver changes seen", pit.driverChangesText))
        return figures.map { (label: $0.0, value: $0.1) }
    }

    private func note(_ text: String) -> some View {
        Text(text).font(.caption).foregroundStyle(RacePalette.quiet)
    }

    private func row(_ stint: ImsaPit.Stint, color: Color, old: Bool) -> some View {
        HStack(spacing: 10) {
            color.frame(width: 5).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 0) {
                Text("Stint \(stint.number)\(stint.current && !finished ? old ? " · running at last update" : " · now" : "")")
                    .font(.tower(.caption, .heavy))
                    .foregroundStyle(RacePalette.quiet)
                Text("\(stint.driver ?? "Driver not named") · \(stint.text)")
                    .font(.tower(.headline, .bold))
                    .monospacedDigit()
            }
            .padding(.vertical, 5)
            Spacer(minLength: 0)
        }
        .fixedSize(horizontal: false, vertical: true)
        .background(RacePalette.panel)
        .accessibilityElement(children: .combine)
    }
}

extension ImsaPit {
    /// Longer than any race: updates further apart under the same names are another session.
    static let sameSessionMillis: Double = 36 * 3_600_000
}
