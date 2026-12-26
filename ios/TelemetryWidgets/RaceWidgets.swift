import ActivityKit
import SwiftUI
import WidgetKit

@main
struct TelemetryWidgetBundle: WidgetBundle {
    var body: some Widget {
        RaceWidget()
        RaceLiveActivity()
    }
}

struct RaceEntry: TimelineEntry {
    let date: Date
    let snapshot: RaceSnapshot?
}

/// Shows only what the app last saved: now, and again when that turns old.
struct RaceProvider: TimelineProvider {
    func placeholder(in context: Context) -> RaceEntry { RaceEntry(date: .now, snapshot: nil) }

    func getSnapshot(in context: Context, completion: @escaping (RaceEntry) -> Void) {
        completion(RaceEntry(date: .now, snapshot: AppGroup.read()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<RaceEntry>) -> Void) {
        let snapshot = AppGroup.read()
        var entries = [RaceEntry(date: .now, snapshot: snapshot)]
        if let snapshot, !snapshot.isOld(at: .now), !snapshot.finished {
            entries.append(RaceEntry(date: snapshot.asOf.addingTimeInterval(RaceSnapshot.freshFor),
                                     snapshot: snapshot))
        }
        completion(Timeline(entries: entries, policy: .never))
    }
}

struct RaceWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "race", provider: RaceProvider()) { entry in
            RaceWidgetView(entry: entry)
        }
        .configurationDisplayName("Race")
        .description("Flag, time left and pinned cars, as last seen by the app.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline])
    }
}

struct RaceWidgetView: View {
    let entry: RaceEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        content.containerBackground(.background, for: .widget)
    }

    @ViewBuilder private var content: some View {
        if let snapshot = entry.snapshot {
            let old = snapshot.isOld(at: entry.date)
            switch family {
            case .accessoryInline:
                // A clock time beside a final result would pass for the current one.
                Text([snapshot.finished ? snapshot.age(at: entry.date, old: old) : old ? "Old" : snapshot.flagText,
                      snapshot.cars.first.map { "#\($0.number) \($0.place)" },
                      snapshot.finished ? nil : snapshot.placesTime(at: entry.date)]
                    .compactMap { $0 }.joined(separator: " · "))
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 0) {
                    Text([old ? "Old: \(snapshot.flagText)" : snapshot.flagText, snapshot.left]
                        .compactMap { $0 }.joined(separator: " · "))
                        .font(.headline)
                    Text(snapshot.cars.isEmpty ? snapshot.event
                         : snapshot.cars.map { "#\($0.number) \($0.place)" }.joined(separator: ", "))
                    Text(snapshot.age(at: entry.date, old: old))
                }
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .frame(maxWidth: .infinity, alignment: .leading)
            default:
                RaceCard(snapshot: snapshot, now: entry.date, old: old, gaps: family != .systemSmall,
                         limit: 3)
            }
        } else if family == .accessoryInline {
            Text("Open TelemetryDash")
        } else {
            Text("Open TelemetryDash to fill this in.")
                .font(.footnote)
        }
    }
}

/// The flag, time left and pinned cars, on a Home Screen widget or the Lock Screen.
struct RaceCard: View {
    let snapshot: RaceSnapshot
    let now: Date
    let old: Bool
    var gaps = true
    var limit = 3

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text((old ? "Last: \(snapshot.flagText)" : snapshot.flagText).uppercased())
                .font(.caption.weight(.heavy))
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .padding(.horizontal, 6)
                .padding(.vertical, 2)
                .foregroundStyle(old ? .white : snapshot.flag.ink)
                .background(old ? Color.gray : snapshot.flag.fill, in: .rect(cornerRadius: 4))
            if let left = snapshot.left {
                Text(left)
                    .font(.headline.monospacedDigit())
                    .foregroundStyle(old ? .secondary : .primary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            if snapshot.cars.isEmpty {
                Text(snapshot.event).font(.caption).lineLimit(2)
            } else {
                ForEach(snapshot.cars.prefix(limit), id: \.number) { car in
                    HStack(spacing: 4) {
                        Text("#\(car.number)").fontWeight(.bold)
                        Text(car.place)
                        if gaps {
                            Spacer(minLength: 4)
                            Text(car.gap)
                        }
                    }
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(old || snapshot.positionsFrom != nil ? .secondary : .primary)
                    .lineLimit(1)
                }
            }
            Spacer(minLength: 0)
            Text("\(snapshot.series) · \(snapshot.age(at: now, old: old))")
                .font(.caption2.weight(old ? .bold : .regular))
                .foregroundStyle(.secondary)
                .lineLimit(snapshot.finished || snapshot.positionsFrom != nil ? 2 : 1)
                .minimumScaleFactor(0.6)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

struct RaceLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: RaceActivityAttributes.self) { context in
            let snapshot = context.state
            let old = context.isStale || snapshot.stale
            RaceCard(snapshot: snapshot, now: .now, old: old, limit: 2)
                .fixedSize(horizontal: false, vertical: true)
                .padding(12)
        } dynamicIsland: { context in
            let snapshot = context.state
            let old = context.isStale || snapshot.stale
            let dot = Image(systemName: old ? "clock" : "flag.fill")
                .foregroundStyle(old ? .gray : snapshot.flag.fill)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) {
                    RaceCard(snapshot: snapshot, now: .now, old: old, limit: 2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            } compactLeading: {
                dot
            } compactTrailing: {
                Text(old ? snapshot.time(at: .now) : snapshot.cars.first.map { "#\($0.number) \($0.place)" }
                     ?? snapshot.flagText)
                    .font(.caption2)
                    .lineLimit(1)
            } minimal: {
                dot
            }
        }
    }
}

extension RaceSnapshot.Flag {
    var fill: Color {
        switch self {
        case .green: Color(red: 0.17, green: 0.70, blue: 0.29)
        case .yellow: Color(red: 1, green: 0.82, blue: 0)
        case .red: Color(red: 0.80, green: 0, blue: 0.13)
        case .white: .white
        case .checkered, .none: Color(red: 0.23, green: 0.25, blue: 0.29)
        }
    }

    var ink: Color {
        switch self {
        case .green, .yellow, .white: .black
        case .red, .checkered, .none: .white
        }
    }
}
