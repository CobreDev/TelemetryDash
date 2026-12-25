import SwiftUI

// The next race's preview and the last race's recap, as the server puts them together for both sports.

struct RaceDayFact: Codable { let label, value: String }

struct RaceDayGroup: Codable {
    struct Row: Codable {
        /// A finishing or points position, or the year of a past win.
        let label, number, name, value: String
    }
    let title: String
    /// IMSA's class; empty otherwise.
    let classId: String
    let rows: [Row]
}

struct RacePreview: Codable {
    struct Session: Codable {
        let name: String
        /// "2027-01-30"
        let date: String
        /// Epoch milliseconds; nil until a time is published.
        let startsAt: Double?
        let watch: String?
    }
    let name, venue: String
    let location: String?
    let date: String
    let startsAt: Double?
    let facts: [RaceDayFact]
    let sessions: [Session]
    let groups: [RaceDayGroup]
    let notes: [String]
}

struct RaceRecap: Codable {
    let name, venue, date: String
    /// False for anything but posted official results.
    let official: Bool
    let facts: [RaceDayFact]
    let groups: [RaceDayGroup]
    let notes: [String]
}

enum RaceDayText {
    /// "Sun, Feb 21, 2027" for the day at the track, "2027-02-21".
    static func day(_ text: String) -> String {
        guard let date = try? Date(text, strategy: .iso8601.year().month().day()) else { return text }
        return date.formatted(Date.FormatStyle(timeZone: .gmt).weekday(.abbreviated).month(.abbreviated).day().year())
    }

    /// The day, then its start in Eastern time or that there is none yet.
    static func start(_ date: String, _ startsAt: Double?) -> String {
        guard let startsAt else { return "\(day(date)) · Time TBA" }
        var time = Date.FormatStyle.dateTime.hour().minute()
        time.timeZone = NascarSchedule.zone
        return "\(day(date)) · \(Date(timeIntervalSince1970: startsAt / 1000).formatted(time)) ET"
    }
}

extension RaceCard {
    /// For views read every few minutes: a failed or saved copy, or one not asked about for ten
    /// minutes, is not shown as current.
    func isKept(at now: Date) -> Bool {
        problem != nil || cached == true || now.timeIntervalSince(checked ?? .distantPast) > 600
    }
}

/// One server view that changes rarely, read while on screen and kept for no signal.
struct KeptViewScreen<Value: Codable, Content: View>: View {
    let store: RaceStore
    let title: String
    /// Under `/api/v1/`.
    let path: String
    let noneTitle: String
    @ViewBuilder let content: (Value, RaceCard<Value>, _ old: Bool) -> Content

    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        RaceScroll(spacing: 8, margin: 10) {
            PageHeading(title)
            if store.server == nil {
                EmptyPanel(title: "No server", symbol: "network.slash",
                           message: "Add your server in Settings to see this.")
            } else {
                TimelineView(.periodic(from: .now, by: 30)) { context in
                    let card = store.card(path, as: Value.self)
                    VStack(alignment: .leading, spacing: 8) {
                        if let value = card.value {
                            let old = card.isKept(at: context.date)
                            content(value, card, old)
                        } else if let none = card.none {
                            let old = card.isKept(at: context.date)
                            EmptyPanel(title: noneTitle, symbol: "flag.slash", message: none)
                            if old { AgeNote(what: title, date: card.checked, failed: true, reason: card.problem) }
                        } else if let problem = card.problem {
                            EmptyPanel(title: "Not read yet", symbol: "wifi.slash", message: problem)
                        } else {
                            ProgressView("Loading…").frame(maxWidth: .infinity)
                        }
                    }
                }
            }
        }
        .refreshable { await load() }
        .task(id: "\(scenePhase == .active) \(store.server?.base.absoluteString ?? "") \(path)") {
            while scenePhase == .active, store.server != nil, !Task.isCancelled {
                let read = await load()
                try? await Task.sleep(for: .seconds(read ? 120 : 15))
            }
        }
    }

    @discardableResult
    private func load() async -> Bool {
        await store.loadCard(path, as: Value.self, race: nil)
    }
}

struct RacePreviewScreen: View {
    let store: RaceStore

    var body: some View {
        KeptViewScreen(store: store, title: "Race preview", path: "series/\(store.series.rawValue)/preview",
                       noneTitle: "No upcoming race") { (preview: RacePreview, card: RaceCard<RacePreview>, old: Bool) in
            ScoreHeader(label: store.series.title, title: preview.name, band: old ? "Out of date" : "Next race",
                        symbol: "calendar", stale: old,
                        details: [preview.venue, preview.location, RaceDayText.start(preview.date, preview.startsAt)]
                            .compactMap { $0 })
            AgeNote(what: "Preview", date: card.checked, failed: old, reason: card.problem, marked: true)
            RaceDayFacts(facts: preview.facts)
            if !preview.sessions.isEmpty {
                PageHeading("On track")
                VStack(spacing: 2) {
                    ForEach(Array(preview.sessions.enumerated()), id: \.offset) { _, session in
                        let when = RaceDayText.start(session.date, session.startsAt)
                        let watch = session.watch.flatMap { $0 == "Not listed" ? nil : $0 }
                        VStack(alignment: .leading, spacing: 3) {
                            Text(session.name).font(.tower(.headline, .bold))
                            RowDetail(when)
                            if let watch { ChannelTags(watch: watch) }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.leading, 17)
                        .padding(.trailing, 12)
                        .padding(.vertical, 8)
                        .panel(edge: RacePalette.line)
                        .accessibilityElement(children: .combine)
                    }
                }
            }
            RaceDayGroups(groups: preview.groups)
            CardNotes(notes: preview.notes)
        }
    }
}

struct RaceRecapScreen: View {
    let store: RaceStore

    var body: some View {
        KeptViewScreen(store: store, title: "Last race", path: "series/\(store.series.rawValue)/recap",
                       noneTitle: "No recap") { (recap: RaceRecap, card: RaceCard<RaceRecap>, old: Bool) in
            // A kept recap may no longer be of the last race.
            ScoreHeader(label: old ? "" : recap.official ? "Official results" : "Unofficial", title: recap.name,
                        flag: .checkered, band: old ? "Out of date" : recap.official ? "Final" : "Unofficial",
                        stale: old,
                        details: [recap.venue, RaceDayText.day(recap.date)].filter { !$0.isEmpty })
            AgeNote(what: "Recap", date: card.checked, failed: old, reason: card.problem, marked: true)
            RaceDayFacts(facts: recap.facts)
            RaceDayGroups(groups: recap.groups)
            CardNotes(notes: recap.notes)
        }
    }
}

private struct RaceDayFacts: View {
    let facts: [RaceDayFact]

    var body: some View {
        VStack(spacing: 2) {
            ForEach(facts, id: \.label) { fact in
                VStack(alignment: .leading, spacing: 1) {
                    Text(fact.label.uppercased())
                        .font(.tower(.caption, .heavy))
                        .foregroundStyle(RacePalette.quiet)
                    Text(fact.value)
                        .font(.tower(.headline, .bold))
                        .monospacedDigit()
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(RacePalette.panel)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(fact.label), \(fact.value)")
            }
        }
        .clipShape(.rect(cornerRadius: 6))
    }
}

private struct RaceDayGroups: View {
    let groups: [RaceDayGroup]
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        ForEach(groups, id: \.title) { group in
            let raceClass = RaceClass(rawValue: group.classId)
            PageHeading(group.title)
            VStack(spacing: 2) {
                ForEach(Array(group.rows.enumerated()), id: \.offset) { _, row in
                    let large = dynamicTypeSize.isAccessibilitySize
                    let layout = large
                        ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2))
                        : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 10))
                    layout {
                        Text(row.label).font(.tower(.title3, .black)).monospacedDigit()
                            .frame(minWidth: large ? nil : 34, alignment: .leading)
                        VStack(alignment: .leading, spacing: 1) {
                            Text("#\(row.number) \(row.name)")
                                .font(.tower(.headline, .bold))
                                .fixedSize(horizontal: false, vertical: true)
                            if !row.value.isEmpty { RowDetail(row.value) }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .padding(.leading, 17)
                    .padding(.trailing, 12)
                    .padding(.vertical, 8)
                    .panel(edge: raceClass?.color ?? RacePalette.line)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("\(row.label), car \(row.number), \(row.name), \(row.value)")
                }
            }
        }
    }
}

/// Preview, recap and replay, from either sport's Schedule on one line.
struct RaceWeekStrip: View {
    static let screens = [(path: "preview", title: "Preview"), (path: "recap", title: "Recap"),
                          (path: "replay", title: "Replay")]

    let path: [String]
    let mode: RacePaneLayout.Mode
    let select: (String) -> Void

    var body: some View {
        StripButtons(items: Self.screens, open: mode == .single ? nil : path.last, name: "Preview, recap and replay",
                     select: select)
    }
}

/// The detail for a path the strip opened; nil for any other.
struct RaceWeekDetail: View {
    let path: String
    let store: RaceStore

    var body: some View {
        switch path {
        case "preview": RacePreviewScreen(store: store)
        case "replay": ReplayScreen(store: store)
        default: RaceRecapScreen(store: store)
        }
    }

    static func handles(_ path: String?) -> Bool { RaceWeekStrip.screens.contains { $0.path == path } }
}
