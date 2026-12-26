import EventKitUI
import SwiftUI

// The season's published races for every series. One race goes into the system event editor;
// a whole series is a calendar subscription from the server.

struct SeasonCalendar: Codable {
    struct Event: Codable, Identifiable {
        let id, seriesId, name, track: String
        /// "2027-02-21"; the last day differs for a weekend window.
        let date, endDate: String
        /// Epoch milliseconds; nil until a start time is published.
        let startsAt: Double?
        /// Nil until a finish time is published.
        let endsAt: Double?
        let tv: String?
        let done: Bool

        private static func day(_ text: String) -> Date? {
            try? Date(text, strategy: .iso8601.year().month().day())
        }
        private static func format(_ text: String, _ style: Date.FormatStyle) -> String {
            day(text).map { $0.formatted(style) } ?? text
        }
        private static var utc: Date.FormatStyle { Date.FormatStyle(timeZone: .gmt) }

        var month: String { Self.format(date, Self.utc.month(.wide).year()) }

        /// "Sun, Feb 21", or both ends for a weekend with no race day announced.
        var days: String {
            let style = Self.utc.month(.abbreviated).day()
            if startsAt != nil || date == endDate { return Self.format(date, style.weekday(.abbreviated)) }
            return "\(Self.format(date, style))–\(Self.format(endDate, style))"
        }

        /// The day of the month, or both ends of a weekend window.
        var dayNumbers: String {
            let day = { (text: String) in Self.format(text, Self.utc.day()) }
            return startsAt != nil || date == endDate ? day(date) : "\(day(date))–\(day(endDate))"
        }

        var time: String {
            guard let startsAt else { return "Time TBA" }
            var style = Date.FormatStyle.dateTime.hour().minute()
            style.timeZone = NascarSchedule.zone
            return "\(Date(timeIntervalSince1970: startsAt / 1000).formatted(style)) ET"
        }
    }

    /// One calendar entry, with the same rules as the server's .ics.
    struct Draft: Equatable {
        let title, location, notes: String
        /// With no published finish the end is the start, rather than a made-up length.
        let start, end: Date
        let allDay: Bool
    }

    var events: [Event]
    /// Series whose schedule the server couldn't read.
    let unavailable: [String]
    /// When the server last gave the races held for those series.
    var kept: [String: Date]?

    /// A series the server couldn't read this time keeps the races already held.
    func keeping(_ held: SeasonCalendar?, from date: Date?) -> SeasonCalendar {
        guard let held, !unavailable.isEmpty else { return self }
        var next = self
        let races = held.events.filter { unavailable.contains($0.seriesId) }
        next.events += races
        // Races kept twice over keep the date they were first read.
        next.kept = Dictionary(Set(races.map(\.seriesId)).compactMap { id in
            (held.kept?[id] ?? date).map { (id, $0) }
        }, uniquingKeysWith: { first, _ in first })
        next.events.sort { ($0.date, $0.startsAt ?? 0) < ($1.date, $1.startsAt ?? 0) }
        return next
    }

    /// The series the server couldn't read, each with the age of any races still shown for it.
    func describe(_ missing: [String], now: Date = .now) -> String {
        missing.map { id in
            Self.title(id) + (kept?[id].map { " (list updated \(Stamp.text($0, now: now)))" } ?? "")
        }.joined(separator: ", ")
    }

    static func title(_ series: String) -> String {
        switch Series(rawValue: series) {
        case .imsa: "IMSA"
        case .oreilly: "NASCAR O'Reilly"
        case .truck: "NASCAR Trucks"
        case .cup: "NASCAR Cup"
        case nil: "All series"
        }
    }
}

extension SeasonCalendar.Event {
    /// All-day dates are read in the phone's own calendar, so they stay on the printed day.
    func draft(in calendar: Calendar = Calendar(identifier: .gregorian)) -> SeasonCalendar.Draft? {
        func day(_ text: String) -> Date? {
            let parts = text.split(separator: "-").compactMap { Int($0) }
            guard parts.count == 3 else { return nil }
            return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
        }
        let timed = startsAt.map { Date(timeIntervalSince1970: $0 / 1000) }
        guard let start = timed ?? day(date) else { return nil }
        let end = timed == nil ? day(endDate) ?? start
            : endsAt.map { Date(timeIntervalSince1970: $0 / 1000) } ?? start
        return SeasonCalendar.Draft(
            title: "\(SeasonCalendar.title(seriesId)): \(name)\(timed == nil ? " (time TBA)" : "")",
            location: track,
            notes: [timed == nil ? "Start time not announced." : nil, tv.map { "TV: \($0)" }]
                .compactMap { $0 }.joined(separator: "\n"),
            start: start, end: end, allDay: timed == nil)
    }
}

/// The system's new-event sheet. It runs outside the app, so no calendar permission is asked for.
private struct EventEditor: UIViewControllerRepresentable {
    let draft: SeasonCalendar.Draft
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> EKEventEditViewController {
        let editor = EKEventEditViewController()
        let store = EKEventStore()
        let event = EKEvent(eventStore: store)
        event.title = draft.title
        event.location = draft.location
        event.notes = draft.notes
        event.isAllDay = draft.allDay
        event.startDate = draft.start
        event.endDate = draft.end
        editor.eventStore = store
        editor.event = event
        editor.editViewDelegate = context.coordinator
        return editor
    }

    func updateUIViewController(_ controller: EKEventEditViewController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(dismiss: dismiss) }

    final class Coordinator: NSObject, EKEventEditViewDelegate {
        let dismiss: DismissAction
        init(dismiss: DismissAction) { self.dismiss = dismiss }

        func eventEditViewController(_ controller: EKEventEditViewController,
                                     didCompleteWith action: EKEventEditViewAction) {
            dismiss()
        }
    }
}

extension RaceServer {
    static func calendar(after held: RaceCard<SeasonCalendar>, get: RaceGet) async -> RaceCard<SeasonCalendar> {
        var next = await card("calendar", after: held, race: nil, get: get)
        if next.problem == nil { next.value = next.value?.keeping(held.value, from: held.checked) }
        return next
    }

    /// The server's .ics: a series' season, or all of them for "all".
    func calendarFileURL(_ series: String) -> URL {
        let file = base.appending(path: "api/v1/calendar.ics")
        return series == "all" ? file : file.appending(queryItems: [URLQueryItem(name: "series", value: series)])
    }

    /// Opening the file over http imports it once; webcal is what Calendar subscribes to.
    func calendarSubscribeURL(_ series: String) -> URL {
        let file = calendarFileURL(series)
        var parts = URLComponents(url: file, resolvingAgainstBaseURL: false)
        parts?.scheme = "webcal"
        return parts?.url ?? file
    }
}

extension RaceStore {
    func loadCalendar() async {
        guard let server else { return }
        let next = await RaceServer.calendar(after: card("calendar")) { try await server.fetch($0) }
        guard server == self.server, !Task.isCancelled else { return }
        keepCard(next, "calendar")
    }
}

/// The way in from either sport's Schedule.
struct CalendarRow: View {
    let store: RaceStore
    let path: [String]
    let mode: RacePaneLayout.Mode
    let select: (String) -> Void

    var body: some View {
        if store.server != nil {
            LinkPanel(edge: RacePalette.line, open: path.last == "calendar" && mode != .single,
                      action: { select("calendar") }) {
                Label("Season calendar", systemImage: "calendar.badge.plus").font(.tower(.headline, .bold))
                Text("Every series, with add to calendar")
                    .font(.tower(.footnote, .medium))
                    .foregroundStyle(RacePalette.quiet)
            }
        }
    }
}

struct CalendarScreen: View {
    let store: RaceStore
    @State private var choice: String?
    @State private var adding: SeasonCalendar.Event?
    /// The system wouldn't hand the subscription to Calendar.
    @State private var notOpened = false
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase

    private var series: String { choice ?? store.series.rawValue }

    var body: some View {
        RaceScroll(spacing: 8, margin: 10) {
            PageHeading("Season calendar")
            if let server = store.server {
                content(server, store.card("calendar", as: SeasonCalendar.self))
            } else {
                EmptyPanel(title: "No server", symbol: "network.slash",
                           message: "Add your server in Settings to see the season.")
            }
        }
        .sheet(item: $adding) { event in
            if let draft = event.draft() { EventEditor(draft: draft).ignoresSafeArea() }
        }
        .refreshable { await store.loadCalendar() }
        .task(id: "\(scenePhase == .active) \(store.server?.base.absoluteString ?? "")") {
            if scenePhase == .active { await store.loadCalendar() }
        }
    }

    @ViewBuilder private func content(_ server: RaceServer, _ card: RaceCard<SeasonCalendar>) -> some View {
        Picker("Series", selection: Binding(get: { series }, set: { choice = $0 })) {
            ForEach([Series.cup, .oreilly, .truck, .imsa].map(\.rawValue) + ["all"], id: \.self) { id in
                Text(SeasonCalendar.title(id)).tag(id)
            }
        }
        .frame(minHeight: 44)
        if let value = card.value {
            let old = card.problem != nil || card.cached == true
            let missing = value.unavailable.filter { series == "all" || $0 == series }
            // One series shown from a kept list is as old as that list.
            let held = value.kept?[series]
            AgeNote(what: "Calendar", date: held ?? card.checked, failed: old || held != nil, reason: card.problem)
            if !missing.isEmpty {
                NoteLine("Schedule unavailable: \(value.describe(missing)).")
            }
            let events = value.events.filter { series == "all" || $0.seriesId == series }
            if events.isEmpty, missing.isEmpty { NoteLine("No races published yet.") }
            if !events.isEmpty, missing.isEmpty {
                Button("Subscribe in Calendar", systemImage: "calendar.badge.plus") {
                    openURL(server.calendarSubscribeURL(series)) { notOpened = !$0 }
                }
                .font(.tower(.headline, .bold))
                .frame(minHeight: 44)
                if notOpened { NoteLine("Couldn't open Calendar.") }
            }
            let next = events.first { !$0.done }?.id
            ForEach(Array(events.enumerated()), id: \.element.id) { index, event in
                if index == 0 || events[index - 1].month != event.month { PageHeading(event.month) }
                row(event, next: event.id == next)
            }
            Text("Published schedules, times US Eastern. A race without a start time goes in as all day. "
                 + "Subscribing keeps the list up to date while your phone can reach the server.")
                .font(.caption)
                .foregroundStyle(RacePalette.quiet)
        } else if let problem = card.problem {
            EmptyPanel(title: "Not read yet", symbol: "wifi.slash", message: problem)
        } else {
            ProgressView("Loading…").frame(maxWidth: .infinity)
        }
    }

    private func row(_ event: SeasonCalendar.Event, next: Bool) -> some View {
        let which = series == "all" ? SeasonCalendar.title(event.seriesId) : nil
        // NASCAR keeps a finished race's recap and replay; only IMSA has nothing to open.
        let state = event.done ? (event.seriesId == "weathertech" ? "No results saved" : "Final") : next ? "Next" : nil
        let watch = event.tv ?? "Not announced"
        let spoken = [state, which, event.name, event.track, event.days, event.time, "TV: \(watch)"]
            .compactMap { $0 }.joined(separator: ", ")
        // A window's days are the figure itself, so nothing goes under it.
        let day = event.startsAt == nil && event.date != event.endDate ? "" : event.days.components(separatedBy: ", ")[0]
        return SessionRow(time: event.dayNumbers, zone: day.uppercased(),
                          name: event.name, state: state,
                          detail: [which, event.track, event.days, event.time].compactMap { $0 }.joined(separator: " · "),
                          watch: watch, race: next, spoken: spoken) {
            Button("Add \(event.name) to calendar", systemImage: "calendar.badge.plus") {
                adding = event
            }
            .labelStyle(.iconOnly)
            .frame(minWidth: 44, minHeight: 44)
            .buttonStyle(.plain)
        }
    }
}
