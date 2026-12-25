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
                    if let checked = weekend?.checked {
                        AgeNote(what: "Schedule", date: checked)
                    }
                    chaseRow(mode: mode, select: select)
                    ConditionsRows(store: store, path: store.nascarPath, mode: mode, select: select)
                    NascarOfflineSection(store: store)
                } else {
                    ProgressView("Loading…").frame(maxWidth: .infinity)
                }
            }
            .refreshable {
                await store.loadNascar(store.series)
                await store.loadConditions(store.series)
            }
        } detail: { selected in
            if selected == "weather" {
                WeatherScreen(store: store)
            } else if selected == "watch" {
                WatchScreen(store: store)
            } else if selected == "chase", let chase = weekend?.chase {
                ChaseList(chase: chase, checked: weekend?.chaseChecked, failed: weekend?.problem != nil)
            } else if let qualifying = weekend?.qualifying {
                QualifyingList(qualifying: qualifying, label: weekend?.qualifyingLabel() ?? qualifying.label,
                               checked: weekend?.checked, failed: weekend?.problem != nil)
            } else {
                ContentUnavailableView("Qualifying not posted", systemImage: "stopwatch")
            }
        }
    }

    @ViewBuilder private func chaseRow(mode: RacePaneLayout.Mode, select: @escaping (String) -> Void) -> some View {
        if let chase = weekend?.chase {
            Button {
                select("chase")
            } label: {
                RaceRow {
                    Text(chase.title).font(.headline)
                    if let leader = chase.rows.first {
                        Text("Leader: #\(leader.carNumber) \(leader.lastName), \(leader.points) pts")
                            .font(.subheadline)
                            .foregroundStyle(RacePalette.quiet)
                    }
                    AgeNote(what: "Standings", date: weekend?.chaseChecked)
                }
            }
            .buttonStyle(.plain)
            .openRow(store.nascarPath.last == "chase", in: mode)
            Divider()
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
        AgeNote(what: "Schedule", date: weekend?.checked, failed: weekend?.problem != nil)
        if let problem = store.reminderProblem {
            Text(problem).font(.subheadline)
        }
        if let qualifying = weekend?.qualifying {
            Button {
                select("qualifying")
            } label: {
                RaceRow {
                    Text(qualifying.title).font(.headline)
                    Text(qualifying.pole ?? weekend?.qualifyingLabel() ?? qualifying.label)
                        .font(.subheadline)
                        .foregroundStyle(RacePalette.quiet)
                }
            }
            .buttonStyle(.plain)
            .openRow(store.nascarPath.last == "qualifying", in: mode)
            Divider()
        }
        chaseRow(mode: mode, select: select)
        ConditionsRows(store: store, path: store.nascarPath, mode: mode, select: select)
        NascarOfflineSection(store: store)
        Text("On track").font(.headline).accessibilityAddTraits(.isHeader)
        ForEach(schedule.reminders(for: store.series), id: \.id) { id, session in
            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    Text(session.name).font(.headline)
                    Text("\(session.day) · \(session.hasTime ? session.time : "Time TBA")\(session.cancelled ? " · Cancelled" : session.done ? " · Done" : "")")
                        .font(.subheadline.monospacedDigit())
                        .foregroundStyle(RacePalette.quiet)
                    if let watch = session.watch {
                        Label("TV: \(watch)", systemImage: "tv").font(.subheadline)
                    }
                }
                .accessibilityElement(children: .combine)
                Spacer(minLength: 0)
                if !session.cancelled, session.hasTime, session.date.timeIntervalSinceNow > 15 * 60 {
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
    let label: String
    let checked: Date?
    let failed: Bool

    var body: some View {
        RaceScroll {
            EventHeader(label: label, title: qualifying.title) {
                AgeNote(what: "Qualifying", date: checked, failed: failed)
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
                        if row.highlight { ChaseBadge() }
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
