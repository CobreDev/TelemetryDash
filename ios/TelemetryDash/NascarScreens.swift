import SwiftUI

struct NascarScheduleScreen: View {
    @Bindable var store: RaceStore
    let openSettings: () -> Void

    private var weekend: NascarWeekend? { store.nascar[store.series] }

    var body: some View {
        RaceBrowser(title: "Schedule", series: $store.series, path: $store.nascarPath,
                    openSettings: openSettings) { mode, select in
            RaceScroll {
                if let schedule = weekend?.schedule {
                    content(schedule, mode: mode, select: select)
                } else if store.server == nil {
                    ContentUnavailableView("No server", systemImage: "network.slash",
                                           description: Text("Add your server in Settings to see NASCAR."))
                } else if let problem = weekend?.problem {
                    ContentUnavailableView("No schedule", systemImage: "calendar", description: Text(problem))
                } else {
                    ProgressView("Loading…").frame(maxWidth: .infinity)
                }
            }
            .refreshable { await store.loadNascar(store.series) }
        } detail: { _ in
            if let qualifying = weekend?.qualifying {
                QualifyingList(qualifying: qualifying)
            } else {
                ContentUnavailableView("Qualifying not posted", systemImage: "stopwatch")
            }
        }
    }

    @ViewBuilder private func content(_ schedule: NascarSchedule, mode: RacePaneLayout.Mode,
                                      select: @escaping (String) -> Void) -> some View {
        EventHeader(label: schedule.title, title: schedule.raceName) {
            Text(schedule.venue).foregroundStyle(RacePalette.quiet)
            if let tv = schedule.tv {
                Label("TV: \(tv.name)", systemImage: "tv").font(.subheadline)
            }
            if let radio = schedule.radio {
                Label("Radio: \(radio)", systemImage: "radio").font(.subheadline)
            }
        }
        if let problem = weekend?.problem {
            Label(problem, systemImage: "wifi.slash").font(.subheadline)
        }
        if let problem = store.reminderProblem {
            Text(problem).font(.subheadline)
        }
        if let qualifying = weekend?.qualifying {
            Button {
                select("qualifying")
            } label: {
                RaceRow {
                    Text(qualifying.title).font(.headline)
                    Text(qualifying.pole ?? qualifying.label)
                        .font(.subheadline)
                        .foregroundStyle(RacePalette.quiet)
                }
            }
            .buttonStyle(.plain)
            .openRow(store.nascarPath.last == "qualifying", in: mode)
            Divider()
        }
        Text("On track").font(.headline).accessibilityAddTraits(.isHeader)
        ForEach(schedule.reminders(for: store.series), id: \.id) { id, session in
            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    Text(session.name).font(.headline)
                    Text("\(session.day) · \(session.time)\(session.cancelled ? " · Cancelled" : session.done ? " · Done" : "")")
                        .font(.subheadline.monospacedDigit())
                        .foregroundStyle(RacePalette.quiet)
                }
                .accessibilityElement(children: .combine)
                Spacer(minLength: 0)
                if !session.cancelled, session.date.timeIntervalSinceNow > 15 * 60 {
                    ReminderButton(name: session.name, on: store.reminders.contains(id)) {
                        Task { await store.toggleReminder(id, session: session, race: schedule.raceName) }
                    }
                }
            }
            Divider()
        }
    }
}

private struct QualifyingList: View {
    let qualifying: NascarQualifying

    var body: some View {
        RaceScroll {
            EventHeader(label: qualifying.label, title: qualifying.title) {
                if let pole = qualifying.pole {
                    Text(pole).font(.subheadline)
                }
            }
            ForEach(qualifying.rows) { row in
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text("\(row.position)")
                        .font(.headline.monospacedDigit())
                        .frame(minWidth: 28, alignment: .trailing)
                    VStack(alignment: .leading, spacing: 4) {
                        Text("#\(row.carNumber) \(row.name)").font(.headline)
                        if qualifying.timed {
                            Text("\(row.time) · \(row.speed) mph · \(row.gap)")
                                .font(.subheadline.monospacedDigit())
                                .foregroundStyle(RacePalette.quiet)
                        }
                        if row.highlight {
                            Text("In the Chase").font(.caption.bold()).foregroundStyle(RacePalette.critical)
                        }
                    }
                    Spacer(minLength: 0)
                }
                .accessibilityElement(children: .combine)
                Divider()
            }
            ForEach(qualifying.notes, id: \.self) { note in
                Text(note).font(.caption).foregroundStyle(RacePalette.quiet)
            }
        }
    }
}

/// Stands in on the tabs NASCAR doesn't have yet.
struct NascarPlaceholder: View {
    let title: String
    @Bindable var store: RaceStore
    let openSettings: () -> Void

    var body: some View {
        RaceBrowser(title: title, series: $store.series, path: .constant([String]()),
                    openSettings: openSettings) { _, _ in
            ContentUnavailableView("\(title) coming soon", systemImage: "hammer",
                                   description: Text("The NASCAR schedule is ready on the Schedule tab."))
        } detail: { _ in
            Color.clear
        }
    }
}

struct ReminderButton: View {
    let name: String
    let on: Bool
    let toggle: () -> Void

    var body: some View {
        Button(on ? "Remove reminder for \(name)" : "Remind me before \(name)",
               systemImage: on ? "bell.fill" : "bell", action: toggle)
            .labelStyle(.iconOnly)
            .frame(minWidth: 44, minHeight: 44)
            .buttonStyle(.plain)
            .foregroundStyle(on ? RacePalette.critical : RacePalette.quiet)
    }
}
