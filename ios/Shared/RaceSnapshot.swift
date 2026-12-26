import ActivityKit
import Foundation

/// What the app last saw, for the widgets and the Lock Screen activity.
nonisolated struct RaceSnapshot: Codable, Hashable, Sendable {
    enum Flag: String, Codable, Sendable { case green, yellow, red, white, checkered, none }
    struct Car: Codable, Hashable, Sendable {
        let number: String
        /// "P3 GTP"
        let place: String
        let gap: String
    }

    /// The server it came from and which of its sessions it is, so one race can't stand in for
    /// another. Earlier builds saved neither.
    var server: String?
    var session: String?
    /// "IMSA" or "NASCAR Cup".
    var series: String
    var event: String
    var flag: Flag
    var flagText: String
    /// "9h 42m left" or "23 laps to go".
    var left: String?
    var cars: [Car]
    /// When the server's data was current.
    var asOf: Date
    /// Set when the car table is older than the flag, as under a red flag.
    var positionsFrom: Date?
    var finished: Bool
    /// Which session and day a final result is from, "Race · Nov 8".
    var finalOf: String?
    /// The app already counts it as old, whatever its age.
    var stale: Bool

    func sameSession(as other: RaceSnapshot) -> Bool {
        server == other.server && series == other.series && session == other.session
    }

    /// Practice or qualifying, by the session's own name; an unnamed one counts as a race.
    private var isPractice: Bool {
        session?.split(separator: "|").last.map { !$0.localizedCaseInsensitiveContains("race") } ?? false
    }

    /// Whether this finished result ends the Lock Screen activity showing `held`: its own, or a
    /// practice or qualifying of its series that it has moved past. A race only ends with its own
    /// finish, as last week's results can turn up while it is out of reach.
    func ends(_ held: RaceSnapshot, at date: Date) -> Bool {
        sameSession(as: held)
            || (server == held.server && series == held.series && held.isPractice && replaces(held, at: date))
    }

    /// A race unheard of for this long is no longer protected from another sport's screens.
    static let runningFor: TimeInterval = 3 * 3600

    func isRunning(at date: Date) -> Bool { !finished && date.timeIntervalSince(asOf) < Self.runningFor }

    /// Whether this may take the place of `held`. Looking at another series mustn't swap a
    /// running race for old results.
    func replaces(_ held: RaceSnapshot, at date: Date) -> Bool {
        if sameSession(as: held) || server != held.server || !held.isRunning(at: date) { return true }
        // Its own series has moved on.
        // Results are dated by when they were fetched, so they only take over from a practice.
        if series == held.series { return asOf >= held.asOf && (!finished || held.isPractice) }
        return !finished && !isOld(at: date)
    }

    /// Whether this goes when the screen, on `series` of `server`, has nothing to show.
    /// `answered` is false while nothing has been read yet.
    func isCleared(server: String?, series: String, answered: Bool, at date: Date) -> Bool {
        if self.server != server { return true }
        return answered && (!isRunning(at: date) || self.series == series)
    }

    /// Widgets can't update every second, so data is old soon after its own time.
    static let freshFor: TimeInterval = 90

    func isOld(at date: Date) -> Bool {
        !finished && (stale || date.timeIntervalSince(asOf) >= Self.freshFor)
    }

    /// The clock time the data is from, with its day once that isn't today.
    func time(at now: Date) -> String { Self.clock(asOf, at: now) }

    private static func clock(_ date: Date, at now: Date) -> String {
        Calendar.current.isDate(date, inSameDayAs: now)
            ? date.formatted(date: .omitted, time: .shortened)
            : date.formatted(.dateTime.month(.abbreviated).day().hour().minute())
    }

    /// The time of the places shown, where that is all there's room to date.
    func placesTime(at now: Date) -> String { Self.clock(positionsFrom ?? asOf, at: now) }

    /// "as of 2:14 AM", or "Last seen 2:14 AM" once it is old, with the places' own time if older.
    func age(at now: Date, old: Bool) -> String {
        if finished { return ["Final", finalOf].compactMap { $0 }.joined(separator: " · ") }
        if let positionsFrom {
            let places = Self.clock(positionsFrom, at: now)
            return old ? "Last seen \(time(at: now)) · positions \(places)" : "positions from \(places)"
        }
        return "\(old ? "Last seen" : "as of") \(time(at: now))"
    }

    /// Worth redrawing for: anything but a slightly newer time.
    func differs(from other: RaceSnapshot) -> Bool {
        var same = other
        same.asOf = asOf
        // It shifts with each answer's time in transit.
        if (same.positionsFrom == nil) == (positionsFrom == nil) { same.positionsFrom = positionsFrom }
        return same != self || asOf.timeIntervalSince(other.asOf) >= 30
    }
}

nonisolated struct RaceActivityAttributes: ActivityAttributes {
    typealias ContentState = RaceSnapshot

    /// When the app asked iOS for it; missing from ones started by earlier builds.
    var started: Date?
}
