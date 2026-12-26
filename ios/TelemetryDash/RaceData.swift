import SwiftUI

// NASCAR's race data screens: the server's card views, each kept on the phone with its age.

/// One server view as last read, kept per server for no signal.
struct RaceCard<Value: Codable>: Codable {
    var value: Value?
    /// When the server last answered.
    var checked: Date?
    /// The race the value was read for, so a kept copy can't pass for another race.
    var race: String?
    /// Why the server had nothing to give, when that was its answer rather than a failure.
    var none: String?
    var problem: String?
    /// Read back from the phone and not yet replaced by the server.
    var cached: Bool?
    /// Which session the server built the value from; older servers don't say.
    var session: CardSession?

    /// A finished race doesn't age; a running one does after 90 seconds without an answer.
    func isOld(at now: Date, running: Bool) -> Bool {
        problem != nil || cached == true || (running && now.timeIntervalSince(checked ?? .distantPast) > 90)
    }

    /// The Timing tab has moved on to a race this copy isn't of.
    func isAnotherRace(_ timing: NascarTiming?) -> Bool {
        guard let race, let current = timing?.status?.header.raceName else { return false }
        return race != current
    }

    /// The one answer for the header and every row.
    func isStale(at now: Date, timing: NascarTiming?) -> Bool {
        if problem != nil || cached == true || isAnotherRace(timing) { return true }
        let unfinished = timing?.status?.final == false
        switch session?.state {
        case "final", "ended": return false
        case "stopped": return true
        case "live":
            return (session?.age ?? 0) + now.timeIntervalSince(checked ?? .distantPast) > 90
                || (unfinished && timing?.isStale(at: now) == true)
        default:
            return isOld(at: now, running: unfinished && timing?.running == true)
                || (unfinished && timing?.isStale(at: now) == true)
        }
    }

    /// Every moment at which this card can turn old with no further word.
    func staleMoments(_ timing: NascarTiming?) -> [Date?] {
        [checked?.addingTimeInterval(90), checked?.addingTimeInterval(90 - (session?.age ?? 0)), timing?.staleFrom]
    }

    /// When the figures were current: by NASCAR's feed, not by when the server last answered.
    func figuresDate(_ timing: NascarTiming?) -> Date? {
        if let session { return checked?.addingTimeInterval(-session.age) }
        guard let checked, let timing, timing.status?.final == false, !isAnotherRace(timing) else { return checked }
        return min(checked, timing.asOf)
    }

    /// The header's small label and flag band. A session is only called what something says it is.
    func heading(at now: Date, timing: NascarTiming?) -> (label: String, band: String) {
        let status = isAnotherRace(timing) ? nil : timing?.status
        if isStale(at: now, timing: timing) {
            return ("", session?.state == "stopped" ? "Feed stopped" : "Out of date")
        }
        switch session?.state ?? status.map({ $0.final ? "final" : "live" }) {
        case "live": return ("Live", status?.flagTitle ?? "Live")
        case "final": return ("Final", status?.flagTitle ?? "Finished")
        case "ended": return ("", "Session ended")
        default: return ("", "Session not confirmed")
        }
    }
}

/// The server's name for the session a view was built from.
struct CardSession: Codable, Equatable {
    let race: String
    /// Practice or qualifying's own name; nil for a race.
    let run: String?
    /// "live", "stopped", "ended" or "final".
    let state: String
    /// Seconds old the figures were when the server answered.
    let age: Double
}

private struct Labelled: Decodable { let session: CardSession? }

/// The server's "nothing on track" answer.
private struct NoSession: Decodable {
    struct Next: Decodable { let raceName, track, startsET: String }
    let error: String
    let next: Next?

    var text: String {
        guard let next else { return "Nothing on track." }
        let day = (try? Date(String(next.startsET.prefix(10)), strategy: .iso8601.year().month().day()))
            .map { $0.formatted(Date.FormatStyle(timeZone: .gmt).month(.abbreviated).day().year()) }
        return "Nothing on track. Next: \(next.raceName) at \(next.track)\(day.map { ", \($0)" } ?? "")."
    }
}

extension RaceServer {
    /// Reads one view over what is held. "Nothing to show" replaces the copy; a failure keeps it.
    static func card<Value: Codable>(_ path: String, after held: RaceCard<Value>, race: String?,
                                     get: RaceGet) async -> RaceCard<Value> {
        var next = held
        do {
            let (data, status) = try await get(path)
            let refusal = refusal(data)
            if status == 200 {
                let session = try? JSONDecoder().decode(Labelled.self, from: data).session
                next = RaceCard(value: try JSONDecoder().decode(Value.self, from: data), checked: .now,
                                race: session?.race ?? race, session: session)
            } else if status == 409, refusal?.error == "no-live-session" {
                next = RaceCard(checked: .now, none: try JSONDecoder().decode(NoSession.self, from: data).text)
            } else if status == 404, refusal?.code == "no-race", let error = refusal?.error {
                // "No upcoming race" and "no recording of the finish" are answers.
                next = RaceCard(checked: .now, none: error.prefix(1).uppercased() + error.dropFirst() + ".")
            } else if status == 404, refusal?.error == "not a race" {
                next = RaceCard(checked: .now, race: race, none: "For races only.")
            } else {
                throw URLError(.badServerResponse)
            }
        } catch {
            next.problem = problem(reading: error)
        }
        return next
    }

    func cardFile(_ path: String, in root: URL = URL.applicationSupportDirectory) -> URL {
        folder(in: root).appending(path: "cards/\(path).json")
    }
}

extension RaceStore {
    private func cardKey(_ path: String) -> String { "\(server?.base.absoluteString ?? "")|\(path)" }

    /// What is held for a view: from this run, else the copy on the phone.
    func card<Value: Codable>(_ path: String, as type: Value.Type = Value.self) -> RaceCard<Value> {
        if let held = raceCards[cardKey(path)] as? RaceCard<Value> { return held }
        guard let file = server?.cardFile(path), let data = SavedCopies.read(file),
              var kept = try? JSONDecoder().decode(RaceCard<Value>.self, from: data) else { return RaceCard() }
        kept.cached = true
        kept.problem = nil
        return kept
    }

    /// False when the server couldn't be read.
    @discardableResult
    func loadCard<Value: Codable>(_ path: String, as type: Value.Type, race: String?,
                                  from endpoint: String? = nil, query: [URLQueryItem] = [],
                                  lacking: (Value) -> String? = { _ in nil }) async -> Bool {
        guard let server else { return false }
        // `path` names the kept copy; `endpoint` is what to ask, when a query makes them differ.
        let held = card(path, as: type)
        var next = await RaceServer.card(path, after: held, race: race) {
            try await server.fetch(endpoint ?? $0, query: query)
        }
        // A screen that was left cancels its read; that isn't a lost signal.
        guard server == self.server, !Task.isCancelled else { return false }
        // An answer that says it is missing something doesn't replace a copy that has it.
        if let why = next.value.flatMap(lacking), let value = held.value, lacking(value) == nil {
            next = held
            next.problem = why
        }
        keepCard(next, path)
        return next.problem == nil
    }

    /// Shows an answer, and saves one the server actually gave.
    func keepCard<Value: Codable>(_ card: RaceCard<Value>, _ path: String) {
        guard let server else { return }
        raceCards[cardKey(path)] = card
        if card.problem == nil { server.keepJSON(card, at: server.cardFile(path)) }
    }
}

/// The screens reached from NASCAR's Timing tab.
enum RaceData: String, CaseIterable {
    case raceControl, penalties, pace, pitStops, strategy, fuel, headToHead, rankings

    var title: String {
        switch self {
        case .raceControl: "Race control"
        case .penalties: "Penalties"
        case .pace: "Pace"
        case .pitStops: "Pit stops"
        case .strategy: "Strategy"
        case .fuel: "Fuel"
        case .headToHead: "Head to head"
        case .rankings: "Restart rankings"
        }
    }

    /// The name it goes by in the Timing tab's navigation path, apart from car numbers.
    var path: String { "data:\(rawValue)" }

    /// Hidden only when the server has just said it has nothing to show, when every button would
    /// be empty. A saved or failed read can't say that: a session may have started since.
    static func offered(_ timing: NascarTiming?) -> Bool {
        guard let timing else { return false }
        return !(timing.quiet == true && !timing.isOld)
    }

    init?(path: String) {
        guard path.hasPrefix("data:") else { return nil }
        self.init(rawValue: String(path.dropFirst(5)))
    }
}

/// A few buttons over as many lines as they need, so the data screens take no tabs of their own.
struct RaceDataStrip: View {
    let open: String?
    let select: (String) -> Void

    var body: some View {
        StripButtons(items: RaceData.allCases.map { (path: $0.path, title: $0.title) }, open: open,
                     name: "Race data", select: select)
    }
}

/// Buttons that open a screen each, wrapping onto further lines.
struct StripButtons: View {
    @Environment(\.shownSeries) private var shown
    let items: [(path: String, title: String)]
    let open: String?
    let name: String
    let select: (String) -> Void

    var body: some View {
        WrappingRow(spacing: 6) {
            ForEach(items, id: \.path) { screen in
                let chosen = open == screen.path
                Button { select(screen.path) } label: {
                    Text(screen.title)
                        .font(.tower(.subheadline, .bold))
                        .fixedSize()
                        .padding(.horizontal, 12)
                        .frame(minHeight: 44)
                        .background(RacePalette.panel, in: .rect(cornerRadius: 6))
                        .overlay(alignment: .bottom) {
                            if chosen { Rectangle().fill(shown.accent).frame(height: 3) }
                        }
                        .clipShape(.rect(cornerRadius: 6))
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(chosen ? .isSelected : [])
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(name)
    }
}

/// Left to right, starting a new line when the next view doesn't fit.
struct WrappingRow: Layout {
    var spacing: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let frames = frames(subviews, width: proposal.width ?? .infinity)
        return CGSize(width: frames.map(\.maxX).max() ?? 0, height: frames.map(\.maxY).max() ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (view, frame) in zip(subviews, frames(subviews, width: bounds.width)) {
            view.place(at: CGPoint(x: bounds.minX + frame.minX, y: bounds.minY + frame.minY),
                       proposal: ProposedViewSize(frame.size))
        }
    }

    private func frames(_ subviews: Subviews, width: CGFloat) -> [CGRect] {
        var point = CGPoint.zero
        var line: CGFloat = 0
        return subviews.map { view in
            let size = view.sizeThatFits(.unspecified)
            if point.x > 0, point.x + size.width > width {
                point = CGPoint(x: 0, y: point.y + line + spacing)
                line = 0
            }
            let frame = CGRect(origin: point, size: size)
            point.x += size.width + spacing
            line = max(line, size.height)
            return frame
        }
    }
}

/// The frame every data screen shares: the race and its flag, how old the figures are, and the
/// view itself. It reads the view while on screen.
struct RaceCardScreen<Value: Codable, Top: View, Content: View>: View {
    let store: RaceStore
    let screen: RaceData
    /// Under `series/{id}/`.
    let endpoint: String
    var every: TimeInterval = 15
    /// Says so instead of drawing when the server's view is of practice or qualifying.
    var racesOnly = false
    @ViewBuilder var top: Top
    @ViewBuilder let content: (Value, _ stale: Bool) -> Content

    @Environment(\.scenePhase) private var scenePhase

    private var path: String { "series/\(store.series.rawValue)/\(endpoint)" }
    private var timing: NascarTiming? { store.nascarTiming[store.series] }
    private func running(_ card: RaceCard<Value>) -> Bool {
        card.session?.state == "live"
            || (timing?.status?.final == false && timing?.running == true)
    }

    var body: some View {
        // Looked up once: before the first answer, each lookup reads and decodes the saved copy.
        let card = store.card(path, as: Value.self)
        let running = running(card)
        // Rows are drawn again only as the card can turn old; the header, with its times, each second.
        return RedrawnAt(moments: card.staleMoments(timing)) {
            RaceScroll(spacing: 8, margin: 10) {
                PageHeading(screen.title)
                top
                if store.server == nil {
                    EmptyPanel.noServer("to see NASCAR")
                } else {
                    let stale = card.isStale(at: .now, timing: timing)
                    if card.value != nil {
                        TimelineView(.periodic(from: .now, by: 1)) { context in
                            header(card, at: context.date, stale: card.isStale(at: context.date, timing: timing))
                        }
                    }
                    if racesOnly, card.session?.run != nil {
                        EmptyPanel(title: "Nothing to show", symbol: "flag.slash", message: "For races only.")
                    } else if let value = card.value {
                        content(value, stale)
                    } else if let none = card.none {
                        EmptyPanel(title: "Nothing to show", symbol: "flag.slash", message: none)
                    } else if let problem = card.problem {
                        EmptyPanel(title: "Not read yet", symbol: "wifi.slash", message: problem)
                    } else {
                        ProgressView("Loading…").frame(maxWidth: .infinity)
                    }
                }
            }
        }
        .refreshable { await load() }
        .task(id: "\(scenePhase == .active) \(path) \(running)") {
            while scenePhase == .active, store.server != nil, !Task.isCancelled {
                let read = await load()
                try? await Task.sleep(for: .seconds(!read || running ? every : 60))
            }
        }
    }

    @discardableResult
    private func load() async -> Bool {
        await store.loadCard(path, as: Value.self, race: timing?.status?.header.raceName)
    }

    @ViewBuilder private func header(_ card: RaceCard<Value>, at now: Date, stale: Bool) -> some View {
        let status = card.isAnotherRace(timing) ? nil : timing?.status
        let heading = card.heading(at: now, timing: timing)
        let ended = card.session?.state == "ended"
        VStack(alignment: .leading, spacing: 8) {
            ScoreHeader(label: heading.label,
                        title: card.race ?? status?.header.raceName ?? store.series.title,
                        flag: ended ? .none : status.map { TowerFlag($0.flag) } ?? .none,
                        band: heading.band, stale: stale,
                        details: [card.session?.run, ended ? nil : status?.lapTitle].compactMap { $0 })
            AgeNote(what: "Figures", date: card.figuresDate(timing), failed: stale, reason: card.problem,
                    marked: true)
        }
    }
}

/// One car in a data list: position, number art, name, what else there is to say, and a figure.
struct DataRow<Below: View>: View {
    var position: String?
    let number: String
    let name: String
    var chase = false
    var value = ""
    var caption = ""
    var stale = false
    /// The whole row in words.
    let spoken: String
    let store: RaceStore
    @ViewBuilder var below: Below

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @ScaledMetric(relativeTo: .title3) private var positionWidth: CGFloat = 30
    @ScaledMetric(relativeTo: .headline) private var plateWidth: CGFloat = 46

    var body: some View {
        let large = dynamicTypeSize.isAccessibilitySize
        let layout = large
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 8))
        layout {
            if let position {
                Text(position)
                    .font(.tower(.title3, .black))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .frame(width: large ? nil : positionWidth)
            }
            ArtPlate(number: number, store: store).frame(width: large ? nil : plateWidth)
            VStack(alignment: .leading, spacing: 3) {
                Text(name).font(.tower(.headline, .bold)).fixedSize(horizontal: false, vertical: true)
                below
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if !value.isEmpty {
                VStack(alignment: large ? .leading : .trailing, spacing: 0) {
                    Text(value).font(.tower(.title3, .black)).monospacedDigit().lineLimit(1)
                        .foregroundStyle(stale ? RacePalette.quiet : .primary)
                    if !caption.isEmpty {
                        Text(caption).font(.tower(.footnote, .medium)).monospacedDigit()
                            .foregroundStyle(RacePalette.quiet)
                    }
                }
                .fixedSize()
            }
        }
        .padding(.leading, 13)
        .padding(.trailing, 10)
        .padding(.vertical, 8)
        .panel(edge: chase ? TowerFlag.amber : RacePalette.line)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(stale ? "Last seen, \(spoken)" : spoken)
    }
}

/// A figure or a few words under a row's name.
struct RowDetail: View {
    let text: String

    init(_ text: String) { self.text = text }

    var body: some View {
        Text(text)
            .font(.tower(.footnote, .medium))
            .monospacedDigit()
            .foregroundStyle(RacePalette.quiet)
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// The server's footnotes on modeled numbers.
struct CardNotes: View {
    let notes: [String]

    var body: some View {
        ForEach(notes, id: \.self) { note in
            Text(note).font(.caption).foregroundStyle(RacePalette.quiet)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}
