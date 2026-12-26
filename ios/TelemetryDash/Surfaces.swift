import ActivityKit
import UIKit
import WidgetKit

extension RaceSnapshot {
    /// What `series`, by default the sport on screen, shows, or nil while it has nothing to show.
    @MainActor init?(_ store: RaceStore, series shown: Series? = nil) {
        let server = store.server?.base.absoluteString
        let shown = shown ?? store.series
        if shown == .imsa {
            guard let session = store.live?.live, !session.cars.isEmpty else { return nil }
            let flag = Flag(TowerFlag(session.flag))
            let cars = session.cars.filter { store.favorites.contains($0.number) }
                .sorted { ($0.position ?? .max, $0.classPosition ?? .max) < ($1.position ?? .max, $1.classPosition ?? .max) }
                .map { car in
                    Car(number: car.number,
                        place: (car.classPosition.map { "P\($0) " } ?? "")
                            + (RaceClass(rawValue: car.classId)?.title ?? car.classId),
                        gap: car.classGap ?? "")
                }
            // "WeatherTech Championship - Race" is the race.
            let name = session.session.components(separatedBy: " - ").last ?? session.session
            // The flag can be newer than a car table standing still.
            let heard = session.isFinished ? session.updated : max(session.updated, session.vouched ?? session.updated)
            self.init(server: server, session: "\(session.event)|\(session.session)",
                      series: Self.name(of: .imsa), event: session.event, flag: flag, flagText: flag.title,
                      left: session.isFinished ? nil : session.remaining.flatMap(Self.left),
                      cars: cars, asOf: heard,
                      positionsFrom: heard.timeIntervalSince(session.updated) > RaceStore.flagFreshFor ? session.updated : nil,
                      finished: session.isFinished,
                      finalOf: session.isFinished ? "\(name) · \(Self.day(session.updated))" : nil,
                      stale: store.liveKept)
        } else {
            guard let timing = store.nascarTiming[shown] else { return nil }
            let pins = store.nascarPins[shown] ?? []
            let series = Self.name(of: shown)
            if let status = timing.status, let order = timing.order {
                let flag = Flag(TowerFlag(status.flag))
                // Qualifying counts as practice, as the server's order does.
                self.init(server: server,
                          session: "\(status.header.raceName)|\(order.mode == "practice" ? "practice" : "race")",
                          series: series, event: status.header.raceName, flag: flag, flagText: status.flagTitle,
                          left: status.final ? nil : status.figure.map { "\($0.value) laps to go" },
                          cars: order.rows.filter { pins.contains($0.carNumber) }
                              .map { Car(number: $0.carNumber, place: "P\($0.position)", gap: $0.gapToLeader) },
                          asOf: timing.asOf, finished: status.final,
                          finalOf: status.final ? Self.finalLabel(status, order.mode) : nil,
                          stale: timing.isOld || !timing.running)
            } else if let results = timing.results {
                self.init(server: server, session: "\(results.raceName)|race",
                          series: series, event: results.raceName, flag: .checkered, flagText: "Final",
                          left: nil,
                          cars: results.rows.filter { pins.contains($0.carNumber) }
                              .map { Car(number: $0.carNumber, place: "P\($0.position)", gap: "") },
                          asOf: timing.asOf, finished: true, finalOf: "Race · \(results.date)",
                          stale: timing.isOld)
            } else {
                return nil
            }
        }
    }

    static func name(of series: Series) -> String {
        series == .imsa ? "IMSA" : "NASCAR \(series.title)"
    }

    /// Whether the series on screen has been read, so having nothing to show means there is nothing.
    @MainActor static func answered(_ store: RaceStore) -> Bool {
        store.server == nil || (store.series == .imsa ? store.live != nil : store.nascarTiming[store.series] != nil)
    }

    static func day(_ date: Date) -> String { date.formatted(.dateTime.month(.abbreviated).day()) }

    /// The server's own name for a practice or qualifying, and the race's day. An older server
    /// sends no day, and today's must not stand in for it.
    static func finalLabel(_ status: NascarStatus, _ mode: String?) -> String {
        let name = mode == "practice" ? status.statusLines.first?.label ?? "Practice" : "Race"
        let date = status.raceDate.flatMap { try? Date($0, strategy: .iso8601.year().month().day()) }
        let style = Date.FormatStyle(timeZone: .gmt).month(.abbreviated).day()
        return "\(name) · \(date.map { $0.formatted(style) } ?? "date unknown")"
    }

    /// "09:42:16" as "9h 42m left".
    static func left(_ remaining: String) -> String? {
        let parts = remaining.split(separator: ":").map { Int($0) }
        guard parts.count == 3, let hours = parts[0], let minutes = parts[1] else { return nil }
        return hours > 0 ? "\(hours)h \(minutes)m left" : "\(minutes)m left"
    }
}

extension RaceSnapshot.Flag {
    init(_ flag: TowerFlag) {
        self = switch flag {
        case .green: .green
        case .yellow: .yellow
        case .red: .red
        case .white: .white
        case .checkered: .checkered
        case .none: .none
        }
    }

    var title: String {
        switch self {
        case .green: "Green flag"
        case .yellow: "Caution"
        case .red: "Red flag"
        case .white: "White flag"
        case .checkered: "Checkered flag"
        case .none: "No flag"
        }
    }
}

/// Keeps the widgets and the Lock Screen activity up with the app, for as long as iOS runs it:
/// while it is on screen, and in the background while IMSA Radio plays.
@MainActor
final class Surfaces {
    /// iOS ends an activity after eight hours and clears it away later. Only one that goes before
    /// then, without having been seen to end, was swiped away.
    static func swiped(_ state: ActivityState, started: Date?, at now: Date) -> Bool {
        state == .dismissed && started.map { now.timeIntervalSince($0) < 8 * 3600 } ?? false
    }

    /// Whether an activity is left over from a server no longer set.
    static func lingers(_ state: RaceSnapshot, server: String?) -> Bool { state.server != server }

    private let write: (RaceSnapshot?) -> Void
    private var written: RaceSnapshot?
    private var sent: (id: String, snapshot: RaceSnapshot)?
    private var polled = Date.distantPast

    init(read: () -> RaceSnapshot? = AppGroup.read, write: @escaping (RaceSnapshot?) -> Void = AppGroup.write) {
        self.write = write
        written = read()
    }

    func run(_ store: RaceStore) async {
        while !Task.isCancelled {
            // The screens stop asking once they're gone; the radio keeps the app awake to ask here.
            if UIApplication.shared.applicationState == .background, due(store, at: .now) {
                await store.pollLive()
            }
            update(store)
            try? await Task.sleep(for: .seconds(2))
        }
    }

    /// Whether the radio's background poll is due, which it then counts as made.
    func due(_ store: RaceStore, at now: Date) -> Bool {
        // A minute without signal: a locked phone asks less often, for the battery.
        let wait = max(store.livePollWait(at: now), store.liveMisses > 6 ? 30 : 0)
        guard store.radio.isOn, now.timeIntervalSince(polled) >= Double(wait) else { return false }
        polled = now
        return true
    }

    func update(_ store: RaceStore, background: Bool = UIApplication.shared.applicationState == .background) {
        // Locked with the radio on, IMSA is what's being followed, whichever sport was left open.
        let radio = background && store.radio.isOn ? RaceSnapshot(store, series: .imsa) : nil
        let snapshot = radio ?? RaceSnapshot(store)
        if let snapshot {
            if written.map({ snapshot.replaces($0, at: .now) && snapshot.differs(from: $0) }) ?? true {
                save(snapshot)
            }
        } else if let written, Self.clears(written, store) {
            save(nil)
        }
        updateActivity(store, snapshot)
    }

    private func save(_ snapshot: RaceSnapshot?) {
        written = snapshot
        write(snapshot)
        WidgetCenter.shared.reloadAllTimelines()
    }

    private static func clears(_ held: RaceSnapshot, _ store: RaceStore) -> Bool {
        held.isCleared(server: store.server?.base.absoluteString, series: RaceSnapshot.name(of: store.series),
                       answered: RaceSnapshot.answered(store), at: .now)
    }

    // An activity can't be handed to another task, so these find it again by id.
    nonisolated private static func update(_ id: String, _ content: ActivityContent<RaceSnapshot>) {
        Task { await Activity<RaceActivityAttributes>.activities.first { $0.id == id }?.update(content) }
    }

    nonisolated private static func end(_ id: String, _ content: ActivityContent<RaceSnapshot>?,
                                        _ policy: ActivityUIDismissalPolicy) {
        Task {
            await Activity<RaceActivityAttributes>.activities.first { $0.id == id }?
                .end(content, dismissalPolicy: policy)
        }
    }

    private func updateActivity(_ store: RaceStore, _ snapshot: RaceSnapshot?) {
        typealias Running = Activity<RaceActivityAttributes>
        if let sent, let activity = Running.activities.first(where: { $0.id == sent.id }),
           activity.activityState == .ended || activity.activityState == .dismissed {
            // Forgotten once ended, so being cleared away afterwards isn't taken for a swipe.
            self.sent = nil
            // Swiped away by hand: that switches it off rather than bringing it straight back.
            if Self.swiped(activity.activityState, started: activity.attributes.started, at: .now) {
                store.activityOn = false
            }
        }
        var running = Running.activities.filter { $0.activityState == .active || $0.activityState == .stale }
        // Whatever the new server shows, even a finished race.
        let server = store.server?.base.absoluteString
        for activity in running where Self.lingers(activity.content.state, server: server) {
            if sent?.id == activity.id { sent = nil }
            Self.end(activity.id, nil, .immediate)
        }
        running.removeAll { Self.lingers($0.content.state, server: server) }
        guard store.activityOn else {
            sent = nil
            for activity in running { Self.end(activity.id, nil, .immediate) }
            return
        }
        guard let snapshot else {
            for activity in running where Self.clears(activity.content.state, store) {
                sent = nil
                Self.end(activity.id, nil, .immediate)
            }
            return
        }
        let content = ActivityContent(state: snapshot,
                                      staleDate: snapshot.finished ? nil
                                          : snapshot.asOf.addingTimeInterval(RaceSnapshot.freshFor))
        if snapshot.finished {
            for activity in running where snapshot.ends(activity.content.state, at: .now) {
                sent = nil
                // Another session's result isn't shown on it.
                if snapshot.sameSession(as: activity.content.state) {
                    Self.end(activity.id, content, .after(.now.addingTimeInterval(3600)))
                } else {
                    Self.end(activity.id, nil, .immediate)
                }
            }
        } else if let activity = running.first {
            guard snapshot.replaces(activity.content.state, at: .now) else { return }
            guard sent?.id != activity.id || sent.map({ snapshot.differs(from: $0.snapshot) }) ?? true else { return }
            sent = (activity.id, snapshot)
            Self.update(activity.id, content)
        } else if UIApplication.shared.applicationState == .active, !snapshot.isOld(at: .now) {
            // iOS starts one only from the screen, and ends it after eight hours; this starts another.
            do {
                let activity = try Running.request(attributes: RaceActivityAttributes(started: .now),
                                                   content: content)
                sent = (activity.id, snapshot)
                store.activityProblem = nil
            } catch {
                store.activityProblem = "iOS wouldn't start it. Check that Live Activities are on in Settings."
            }
        }
    }
}
