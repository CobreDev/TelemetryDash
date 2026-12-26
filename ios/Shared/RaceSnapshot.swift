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

    /// "as of 2:14 AM", or "Last seen 2:14 AM" once it is old.
    func age(at now: Date, old: Bool) -> String {
        if finished { return ["Final", finalOf].compactMap { $0 }.joined(separator: " · ") }
        if !old, let positionsFrom { return "positions from \(Self.clock(positionsFrom, at: now))" }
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
