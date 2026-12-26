import SwiftUI

// The pit wall pieces for everything that isn't the timing tower: panels, countdowns, sessions,
// standings, empty states and how ages are written.

enum Stamp {
    /// "Dec 25, 00:05", with the year once it isn't this one.
    static func text(_ date: Date, now: Date = .now) -> String {
        var day = Date.FormatStyle.dateTime.month(.abbreviated).day()
        if !Calendar.current.isDate(date, equalTo: now, toGranularity: .year) { day = day.year() }
        return "\(date.formatted(day)), \(date.formatted(date: .omitted, time: .shortened))"
    }

    /// "4 sec ago", "3 min ago", "2 hr ago", then the date.
    static func age(_ date: Date, now: Date) -> String {
        let seconds = max(0, Int(now.timeIntervalSince(date)))
        if seconds < 60 { return "\(seconds) sec ago" }
        if seconds < 3600 { return "\(seconds / 60) min ago" }
        if seconds < 86_400 { return "\(seconds / 3600) hr ago" }
        return text(date, now: now)
    }

    /// "Updated Dec 25, 00:05 · 3 min ago"; after a day the date alone says it.
    static func updated(_ date: Date, now: Date) -> String {
        let when = "Updated \(text(date, now: now))"
        return now.timeIntervalSince(date) < 86_400 ? "\(when) · \(age(date, now: now))" : when
    }
}

/// The one mark over figures that are old, with how old. It matches the header's stale band.
struct StaleBanner: View {
    let detail: String

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Label("OUT OF DATE", systemImage: "wifi.slash")
                .font(.tower(.subheadline, .black))
            Text(detail)
                .font(.tower(.footnote, .medium))
                .monospacedDigit()
                .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(.white)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background {
            Color(white: 0.30).overlay { Hatching().stroke(Color.white.opacity(0.12), lineWidth: 5) }.clipped()
        }
        .clipShape(.rect(cornerRadius: 6))
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Countdown

/// The next thing to count down to.
struct NextStart: Equatable {
    let name: String
    let date: Date
    /// False when only the day is published.
    let timed: Bool
    let zone: TimeZone

    /// A day without a time is still ahead until that day is over.
    fileprivate func isAhead(of now: Date) -> Bool {
        if timed { return date > now }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        return calendar.startOfDay(for: date) >= calendar.startOfDay(for: now)
    }
}

/// Time left to a start: calendar days while it is far off or has no published time, then hours
/// and minutes.
struct Countdown: Equatable {
    let figure: String
    /// "days", "day", "min", or empty when the figure says it all.
    let unit: String

    init?(to start: NextStart, from now: Date = .now) {
        guard start.isAhead(of: now) else { return nil }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = start.zone
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: now),
                                           to: calendar.startOfDay(for: start.date)).day ?? 0
        let seconds = start.date.timeIntervalSince(now)
        if !start.timed {
            (figure, unit) = days == 0 ? ("Today", "") : ("\(days)", days == 1 ? "day" : "days")
        } else if seconds >= 48 * 3600 {
            (figure, unit) = ("\(days)", "days")
        } else if seconds >= 3600 {
            let minutes = Int(seconds) / 60
            (figure, unit) = ("\(minutes / 60)h \(minutes % 60)m", "")
        } else {
            (figure, unit) = ("\(Int((seconds / 60).rounded(.up)))", "min")
        }
    }

    /// Under the figure: "days to race".
    func label(_ what: String) -> String {
        if figure == "Today" { return what }
        return unit.isEmpty ? "to \(what)" : "\(unit) to \(what)"
    }
}

extension RaceWeekend {
    /// The race if it is still ahead, otherwise whatever is next.
    func nextStart(after now: Date = .now) -> NextStart? {
        let ahead = sessions.sorted { $0.date < $1.date }.map {
            (race: $0.isRace, start: NextStart(name: $0.name, date: $0.date, timed: $0.hasPublishedTime, zone: timeZone))
        }.filter { $0.start.isAhead(of: now) }
        return (ahead.first { $0.race } ?? ahead.first)?.start
    }
}

extension NascarSchedule {
    static let zone = TimeZone(identifier: "America/New_York")!

    /// "3:00 PM ET" for a time in epoch milliseconds.
    static func easternTime(_ milliseconds: Double) -> String {
        var style = Date.FormatStyle.dateTime.hour().minute()
        style.timeZone = zone
        return "\(Date(timeIntervalSince1970: milliseconds / 1000).formatted(style)) ET"
    }

    func nextStart(after now: Date = .now) -> NextStart? {
        let ahead = sessions.filter { !$0.cancelled }.sorted { $0.date < $1.date }.map {
            (race: $0.kind == "race",
             start: NextStart(name: $0.name, date: $0.date, timed: $0.hasTime, zone: Self.zone))
        }.filter { $0.start.isAhead(of: now) }
        return (ahead.first { $0.race } ?? ahead.first)?.start
    }
}

// MARK: - Panels

extension View {
    /// A flat block on the page, with an optional color edge down its left.
    func panel(edge: Color? = nil, open: Bool = false) -> some View {
        background {
            ZStack {
                RacePalette.panel
                if open { RacePalette.line.opacity(0.5) }
            }
        }
        .overlay(alignment: .leading) {
            if let edge { edge.frame(width: 5).accessibilityHidden(true) }
        }
        .clipShape(.rect(cornerRadius: 6))
        .accessibilityAddTraits(open ? .isSelected : [])
    }
}

/// A panel that opens something.
struct LinkPanel<Content: View>: View {
    var edge: Color?
    var open = false
    let action: () -> Void
    @ViewBuilder let content: Content

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 4) { content }
                Spacer(minLength: 0)
                Image(systemName: "chevron.forward").font(.caption.bold())
                    .foregroundStyle(RacePalette.quiet)
                    .accessibilityHidden(true)
            }
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .padding(.leading, edge == nil ? 12 : 17)
            .padding(.trailing, 12)
            .padding(.vertical, 10)
            .panel(edge: edge, open: open)
            .contentShape(Rectangle())
            .accessibilityElement(children: .combine)
        }
        .buttonStyle(.plain)
    }
}

/// Nothing to list: what is missing, and why if that helps.
struct EmptyPanel: View {
    let title: String
    let symbol: String
    var message: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Image(systemName: symbol)
                .font(.largeTitle)
                .foregroundStyle(RacePalette.quiet)
                .accessibilityHidden(true)
            Text(title)
                .font(.tower(.title, .black))
                .accessibilityAddTraits(.isHeader)
            if let message {
                Text(message).font(.subheadline).foregroundStyle(RacePalette.quiet)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .padding(.leading, 5)
        .panel(edge: RacePalette.line)
        .accessibilityElement(children: .combine)
    }
}

extension EmptyPanel {
    /// `purpose` finishes "Add your server in Settings".
    static func noServer(_ purpose: String) -> EmptyPanel {
        EmptyPanel(title: "No server", symbol: "network.slash",
                   message: "Add your server in Settings \(purpose).")
    }
}

/// One plain fact on its own line, such as something that isn't known.
struct NoteLine: View {
    let text: String

    init(_ text: String) { self.text = text }

    var body: some View {
        Text(text)
            .font(.tower(.subheadline, .semibold))
            .foregroundStyle(RacePalette.quiet)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.leading, 17)
            .padding(.trailing, 12)
            .padding(.vertical, 10)
            .panel(edge: RacePalette.line)
    }
}

/// The last race's winner, from its results.
struct WinnerPanel: View {
    let winner: any NascarDriver
    /// The race's name, with its date when the results give one.
    let race: String
    /// The results are a kept copy, so there may have been a race since.
    let old: Bool
    let store: RaceStore

    var body: some View {
        HStack(spacing: 12) {
            ArtPlate(number: winner.carNumber, store: store)
            VStack(alignment: .leading, spacing: 1) {
                Text((old ? "Last winner seen" : "Last winner").uppercased())
                    .font(.tower(.caption, .heavy))
                    .foregroundStyle(RacePalette.quiet)
                Text(winner.name).font(.tower(.title3, .black))
                Text(race).font(.tower(.footnote, .medium)).foregroundStyle(RacePalette.quiet)
            }
            Spacer(minLength: 0)
        }
        .padding(.leading, 17)
        .padding(.trailing, 12)
        .padding(.vertical, 8)
        .panel(edge: TowerFlag.amber)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(old ? "Last winner seen" : "Last winner"), car \(winner.carNumber), "
                            + "\(winner.name), \(race)")
    }
}

/// Days until the next race, on one line's height.
struct NextRacePanel: View {
    let race: String
    let start: NextStart

    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { context in
            if let countdown = Countdown(to: start, from: context.date) {
                HStack(spacing: 12) {
                    Text(countdown.figure)
                        .font(.tower(.largeTitle, .black))
                        .monospacedDigit()
                    VStack(alignment: .leading, spacing: 1) {
                        Text(countdown.label(start.name).uppercased())
                            .font(.tower(.caption, .heavy))
                            .foregroundStyle(RacePalette.quiet)
                        Text(race).font(.tower(.headline, .bold))
                    }
                    Spacer(minLength: 0)
                }
                .padding(.leading, 17)
                .padding(.trailing, 12)
                .padding(.vertical, 8)
                .panel(edge: RacePalette.line)
                .accessibilityElement(children: .combine)
            }
        }
    }
}

struct SearchField: View {
    let prompt: String
    @Binding var text: String
    let identifier: String
    var focus: FocusState<Bool>.Binding?
    @FocusState private var own: Bool

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass").foregroundStyle(RacePalette.quiet).accessibilityHidden(true)
            TextField(prompt, text: $text)
                .focused(focus ?? $own)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .accessibilityIdentifier(identifier)
            if !text.isEmpty {
                Button("Clear search", systemImage: "xmark.circle.fill") { text = "" }
                    .labelStyle(.iconOnly)
                    .frame(minWidth: 44, minHeight: 44)
            }
        }
        .padding(.horizontal, 12)
        .frame(minHeight: 48)
        .background(RacePalette.panel, in: .rect(cornerRadius: 10))
        .overlay {
            RoundedRectangle(cornerRadius: 10).strokeBorder(RacePalette.line)
                .allowsHitTesting(false)
        }
    }
}

/// Columns for a picture grid; one column at accessibility text sizes.
struct PictureGrid<Content: View>: View {
    /// The narrowest a picture may get.
    let minimum: CGFloat
    @ViewBuilder let content: Content
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        let columns = dynamicTypeSize.isAccessibilitySize
            ? [GridItem(.flexible())]
            : [GridItem(.adaptive(minimum: minimum), spacing: 8, alignment: .top)]
        LazyVGrid(columns: columns, alignment: .leading, spacing: 8) { content }
    }
}

// MARK: - Coverage and sessions

/// Each channel on its own plate. "Not announced" and "Not listed" are plain words.
struct ChannelTags: View {
    let watch: String

    var body: some View {
        if watch.hasPrefix("Not ") {
            Text("TV: \(watch)").font(.tower(.footnote, .medium)).foregroundStyle(RacePalette.quiet)
        } else {
            let channels = watch.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 4) { tags(channels) }
                VStack(alignment: .leading, spacing: 3) { tags(channels) }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("TV: \(watch)")
        }
    }

    private func tags(_ channels: [String]) -> some View {
        ForEach(channels, id: \.self) { channel in
            Text(channel)
                .font(.tower(.footnote, .heavy))
                .foregroundStyle(.white)
                .padding(.horizontal, 6)
                .padding(.vertical, 1)
                .background(Color(red: 0.23, green: 0.25, blue: 0.29), in: .rect(cornerRadius: 3))
        }
    }
}

/// One on-track session: a large time, the name, where to watch, and a reminder.
struct SessionRow<Trailing: View>: View {
    @Environment(\.shownSeries) private var shown
    /// "09:55" or "TBA".
    let time: String
    var zone = ""
    let name: String
    /// "Final", "Cancelled", "Next" or a note; the first two dim the row.
    var state: String?
    /// A second line under the name.
    var detail: String?
    var watch: String?
    var race = false
    /// The whole row in words.
    let spoken: String
    @ViewBuilder let trailing: Trailing

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @ScaledMetric(relativeTo: .title3) private var timeWidth: CGFloat = 70

    var body: some View {
        let large = dynamicTypeSize.isAccessibilitySize
        let layout = large
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 12))
        let past = state == "Final" || state == "Cancelled"
        HStack(spacing: 0) {
            layout {
                VStack(alignment: .leading, spacing: -2) {
                    Text(time)
                        .font(.tower(.title3, .black))
                        .monospacedDigit()
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                    if !zone.isEmpty {
                        Text(zone).font(.tower(.caption, .bold)).foregroundStyle(RacePalette.quiet)
                    }
                }
                .foregroundStyle(past ? RacePalette.quiet : .primary)
                .frame(width: large ? nil : timeWidth, alignment: .leading)
                VStack(alignment: .leading, spacing: 3) {
                    Text(name)
                        .font(.tower(.headline, .bold))
                        .foregroundStyle(past ? RacePalette.quiet : .primary)
                        .fixedSize(horizontal: false, vertical: true)
                    if let state {
                        Text(state.uppercased()).font(.tower(.caption, .heavy)).foregroundStyle(RacePalette.quiet)
                    }
                    if let detail {
                        Text(detail)
                            .font(.tower(.footnote, .medium))
                            .foregroundStyle(RacePalette.quiet)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if let watch { ChannelTags(watch: watch) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(spoken)
            trailing
        }
        .padding(.leading, 17)
        .padding(.trailing, 4)
        .padding(.vertical, 8)
        .panel(edge: race ? shown.accent : RacePalette.line)
    }
}

// MARK: - Standings

/// One line of a list that only reads: position, number art, name and a large figure.
struct StandingRow: View {
    let position: Int
    let number: String
    let name: String
    var chase = false
    var detail = ""
    let value: String
    var caption = ""
    /// How much of the points bar to fill.
    var share: Double?
    let label: String
    let store: RaceStore

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @ScaledMetric(relativeTo: .title2) private var positionWidth: CGFloat = 34
    @ScaledMetric(relativeTo: .headline) private var plateWidth: CGFloat = 46

    var body: some View {
        let large = dynamicTypeSize.isAccessibilitySize
        let leader = position == 1
        let layout = large
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 8))
        layout {
            Text("\(position)")
                .font(.tower(.title2, .black))
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .foregroundStyle(leader ? .black : .primary)
                .frame(width: large ? nil : positionWidth)
                .padding(.horizontal, large ? 6 : 0)
                .frame(maxHeight: large ? nil : .infinity)
                .background(leader ? TowerFlag.amber : Color.primary.opacity(0.08))
            ArtPlate(number: number, store: store).frame(width: large ? nil : plateWidth)
            VStack(alignment: .leading, spacing: 3) {
                Text(name).font(.tower(.headline, .bold)).fixedSize(horizontal: false, vertical: true)
                if let share {
                    GeometryReader { geometry in
                        ZStack(alignment: .leading) {
                            Color.primary.opacity(0.1)
                            (leader ? TowerFlag.amber : Color.primary.opacity(0.55))
                                .frame(width: geometry.size.width * share)
                        }
                    }
                    .frame(height: 6)
                    .clipShape(.rect(cornerRadius: 3))
                }
                if !detail.isEmpty {
                    Text(detail).font(.tower(.footnote, .medium)).monospacedDigit()
                        .foregroundStyle(RacePalette.quiet)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 4)
            VStack(alignment: large ? .leading : .trailing, spacing: 0) {
                Text(value).font(.tower(.title2)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
                if !caption.isEmpty {
                    Text(caption).font(.tower(.footnote, .semibold)).monospacedDigit()
                        .foregroundStyle(RacePalette.quiet)
                }
            }
        }
        .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
        .fixedSize(horizontal: false, vertical: true)
        // Stacked rows need air beside the class edge; side by side the number block sits on it.
        .padding(.leading, large ? 17 : 5)
        .padding(.trailing, large ? 12 : 10)
        .padding(.vertical, large ? 8 : 0)
        .background(RacePalette.panel)
        .background(chase ? TowerFlag.amber.opacity(0.09) : .clear)
        .overlay(alignment: .leading) {
            (chase ? TowerFlag.amber : RacePalette.line).frame(width: 5).accessibilityHidden(true)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
    }
}

/// Points bars start just under the last driver, so a close field can still be told apart.
enum PointsBar {
    static func shares(_ points: [String]) -> [Double?] {
        let values = points.map { Double($0) }
        guard let high = values.compactMap({ $0 }).max(), let low = values.compactMap({ $0 }).min()
        else { return values.map { _ in nil } }
        let floor = low - max(1, (high - low) * 0.2)
        return values.map { value in value.map { ($0 - floor) / (high - floor) } }
    }
}

/// Draws its content again as each moment passes, so a long list is marked old on time without
/// being rebuilt every second. New data redraws it as usual.
struct RedrawnAt<Content: View>: View {
    /// When something on screen changes by age alone, such as data turning old.
    let moments: [Date?]
    @ViewBuilder let content: () -> Content
    @State private var passed = 0

    var body: some View {
        let _ = passed
        content().task(id: moments) {
            for moment in moments.compactMap({ $0 }).sorted() {
                // The rules say "more than", so wake just after. One already past still redraws:
                // it may have passed while this was off screen, where no timer runs.
                let wait = moment.timeIntervalSinceNow + 0.05
                if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
                if Task.isCancelled { return }
                passed += 1
            }
        }
    }
}
