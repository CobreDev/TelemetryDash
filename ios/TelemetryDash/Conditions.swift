import Foundation

// Track weather and where to watch: what the server sends, how a copy is kept for no signal,
// and when that copy is too old to read as current.

struct WeatherReport: Codable {
    struct Now: Codable {
        /// Epoch milliseconds, as every `at` here is.
        let observedAt: Double
        let temperature, conditions, wind, gusts: String
    }
    struct Hour: Codable {
        let at: Double
        /// "3 PM", in the track's time.
        let label: String
        let temperature, conditions, rainChanceText, wind: String
    }
    struct Rain: Codable {
        let expectedAt: Double?
        let text: String
    }
    struct Moment: Codable {
        let at: Double
        let text: String
    }
    struct Attribution: Codable {
        let text: String
        let url: URL
    }

    let track, eventName, timeZone: String
    /// How old the server's forecast already was when it answered.
    let ageSeconds: Double
    let stale: Bool
    let note: String?
    let current: Now
    let hourly: [Hour]
    let rain: Rain
    let sunset, overnightLow: Moment?
    let radarUrl: URL
    let attribution: Attribution

    /// Hours that haven't finished yet; a kept forecast loses its earlier ones.
    func hours(after now: Date) -> [Hour] {
        hourly.filter { $0.at / 1000 > now.timeIntervalSince1970 - 3600 }
    }

    /// The track, from the radar link: the only place the server gives it.
    var coordinate: (latitude: Double, longitude: Double)? {
        let query = URLComponents(url: radarUrl, resolvingAgainstBaseURL: false)?.queryItems
        let parts = query?.first { $0.name == "loc" }?.value?.split(separator: ",").compactMap { Double($0) } ?? []
        guard parts.count >= 2, abs(parts[0]) <= 85, abs(parts[1]) <= 180 else { return nil }
        return (parts[0], parts[1])
    }
}

struct WatchGuide: Codable {
    struct Source: Codable {
        let label: String
        let url: URL
    }
    struct Session: Codable {
        let name: String
        /// Epoch milliseconds, where a time is published.
        let startsAt: Double?
        /// "2027-02-13" in Eastern time, sent instead where only the day is known.
        let date: String?
        /// "NBC, Peacock", "Not announced" or "Not listed".
        let watch: String

        /// Without a time yet, it is still to come until its day is over.
        func isAhead(of now: Date) -> Bool {
            if let startsAt { return startsAt / 1000 > now.timeIntervalSince1970 }
            let eastern = TimeZone(identifier: "America/New_York") ?? .gmt
            return date.map { $0 >= now.formatted(Date.ISO8601FormatStyle(timeZone: eastern).year().month().day()) } == true
        }
    }
    struct Broadcast: Codable {
        let title: String
        /// "2027-01-30"
        let date: String?
        let timeET: String?
        let watch: String

        var when: String {
            [date.map(Self.day), timeET].compactMap { $0 }.joined(separator: " · ")
        }

        private static func day(_ text: String) -> String {
            let parts = text.split(separator: "-").compactMap { Int($0) }
            var calendar = Calendar(identifier: .gregorian)
            calendar.timeZone = .gmt
            guard parts.count == 3, let date = calendar.date(from: DateComponents(
                year: parts[0], month: parts[1], day: parts[2], hour: 12)) else { return text }
            var style = Date.FormatStyle().weekday(.abbreviated).month(.abbreviated).day()
            style.timeZone = .gmt
            return date.formatted(style)
        }
    }
    struct Event: Codable {
        let eventId, name, track: String
        let sessions: [Session]
        let broadcasts: [Broadcast]
        let note: String?

        func watch(for name: String, at date: Date?) -> String? {
            let named = sessions.filter { $0.name == name }
            return (named.first { $0.startsAt.map { $0 / 1000 } == date?.timeIntervalSince1970 } ?? named.first)?.watch
        }
    }

    let source: Source
    let events: [Event]
}

/// What the server last said about one series' weather and coverage.
struct TrackConditions: Codable {
    var weather: WeatherReport?
    var watch: WatchGuide?
    /// When the server last answered for each; nil until it has.
    var weatherChecked: Date?
    var watchChecked: Date?
    /// The last try failed, or this was read back from the phone and not yet replaced.
    var weatherFailed = false
    var watchFailed = false

    private enum CodingKeys: String, CodingKey {
        case weather, watch, weatherChecked, watchChecked
    }

    /// When the server got this forecast.
    var weatherAsOf: Date? {
        weather.flatMap { report in weatherChecked?.addingTimeInterval(-report.ageSeconds) }
    }

    /// This, with whatever `other` fetched since.
    func keeping(newer other: TrackConditions?) -> TrackConditions {
        guard let other else { return self }
        var next = self
        if other.weatherChecked ?? .distantPast > weatherChecked ?? .distantPast {
            next.weather = other.weather
            next.weatherChecked = other.weatherChecked
            next.weatherFailed = other.weatherFailed
        }
        if other.watchChecked ?? .distantPast > watchChecked ?? .distantPast {
            next.watch = other.watch
            next.watchChecked = other.watchChecked
            next.watchFailed = other.watchFailed
        }
        return next
    }

    /// An old forecast is never worded as the conditions right now.
    func weatherIsOld(at now: Date) -> Bool {
        weatherFailed || weather?.stale == true || now.timeIntervalSince(weatherAsOf ?? .distantPast) > 30 * 60
    }
}

extension RaceServer {
    func conditionsFile(_ series: Series, in root: URL = URL.applicationSupportDirectory) -> URL {
        folder(in: root).appending(path: "conditions-\(series.rawValue).json")
    }

    func keptConditions(_ series: Series, in root: URL = URL.applicationSupportDirectory) -> TrackConditions? {
        guard let data = SavedCopies.read(conditionsFile(series, in: root)),
              var kept = try? JSONDecoder().decode(TrackConditions.self, from: data) else { return nil }
        kept.weatherFailed = true
        kept.watchFailed = true
        return kept
    }

    func keep(_ conditions: TrackConditions, _ series: Series, in root: URL = URL.applicationSupportDirectory) {
        keepJSON(conditions, at: conditionsFile(series, in: root))
    }

    /// Reads weather and coverage over what is already held. Only a lost connection is returned
    /// as a failure: an older server, or a forecast it can't get, mustn't stop Save weekend.
    static func conditions(_ series: Series, after held: TrackConditions, watchAfter: TimeInterval = 0,
                           get: @escaping RaceGet) async -> (conditions: TrackConditions, failure: Error?) {
        var next = held
        var failure: Error?
        let path = "series/\(series.rawValue)/"
        // An older server's 404 has no code and may only mean it lost NASCAR, so a copy still
        // to come is kept. A server that says why is believed.
        func unsure(_ data: Data) -> Bool { refusal(data)?.code == nil }
        // Coverage changes rarely. A copy that failed, or was read back from the phone, is always due.
        let watchDue = held.watchFailed
            || Date.now.timeIntervalSince(held.watchChecked ?? .distantPast) >= watchAfter
        // Asked together, so a slow link costs one wait.
        async let forecast = get(path + "weather")
        async let coverage = watchDue ? get(path + "watch") : nil
        do {
            let (data, status) = try await forecast
            if status == 200, let report = try? JSONDecoder().decode(WeatherReport.self, from: data) {
                next.weather = report
                next.weatherChecked = .now
                next.weatherFailed = false
            } else if status == 404 {
                if unsure(data), let asOf = held.weatherAsOf, asOf.timeIntervalSinceNow > -2 * 86_400 {
                    next.weatherFailed = true
                } else {
                    next.weather = nil
                    next.weatherChecked = .now
                    next.weatherFailed = false
                }
            } else {
                next.weatherFailed = true
            }
        } catch {
            next.weatherFailed = true
            failure = error
        }
        do {
            // Nothing when it wasn't due.
            guard let (data, status) = try await coverage else { return (next, failure) }
            if status == 200, let guide = try? JSONDecoder().decode(WatchGuide.self, from: data) {
                next.watch = guide
                next.watchChecked = .now
                next.watchFailed = false
            } else if status == 404 {
                let ahead = held.watch?.events.contains { event in
                    event.sessions.contains { $0.isAhead(of: .now) }
                } == true
                if unsure(data), ahead {
                    next.watchFailed = true
                } else {
                    next.watch = nil
                    next.watchChecked = .now
                    next.watchFailed = false
                }
            } else {
                next.watchFailed = true
            }
        } catch {
            next.watchFailed = true
            failure = error
        }
        return (next, failure)
    }
}
