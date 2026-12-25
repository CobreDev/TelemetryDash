import SwiftUI

struct NascarScheduleScreen: View {
    @Bindable var store: RaceStore
    let openSettings: () -> Void

    private var weekend: NascarWeekend? { store.nascar[store.series] }

    var body: some View {
        RaceBrowser(title: "Schedule", store: store, path: $store.nascarPath,
                    openSettings: openSettings) { mode, select in
            RaceScroll(spacing: 8, margin: 10, remember: store.scrollMemory("schedule")) {
                if let schedule = weekend?.schedule {
                    content(schedule, mode: mode, select: select)
                } else if store.server == nil {
                    EmptyPanel(title: "No server", symbol: "network.slash",
                               message: "Add your server in Settings to see NASCAR.")
                } else if let problem = weekend?.problem {
                    empty(problem, mode: mode, select: select)
                } else {
                    ProgressView("Loading…").frame(maxWidth: .infinity)
                }
            }
            .refreshable {
                await store.loadNascar(store.series, forced: true)
                await store.loadConditions(store.series, forced: true)
            }
        } detail: { selected in
            if selected == "weather" {
                WeatherScreen(store: store)
            } else if selected == "watch" {
                WatchScreen(store: store)
            } else if selected == "calendar" {
                CalendarScreen(store: store)
            } else if let selected, RaceWeekDetail.handles(selected) {
                RaceWeekDetail(path: selected, store: store)
            } else if selected == "chase" || (selected == nil && weekend?.qualifying == nil),
                      let chase = weekend?.chase {
                ChaseList(chase: chase, checked: weekend?.chaseChecked, failed: weekend?.unreachable == true,
                          store: store)
            } else if let qualifying = weekend?.qualifying {
                QualifyingList(qualifying: qualifying, label: weekend?.qualifyingLabel() ?? qualifying.label,
                               checked: weekend?.checked, failed: weekend?.problem != nil, store: store)
            } else if selected == nil {
                ContentUnavailableView("No qualifying or standings yet", systemImage: "stopwatch")
            } else {
                ContentUnavailableView("Qualifying not posted", systemImage: "stopwatch")
            }
        }
    }

    /// No schedule: between seasons, or the server couldn't be read.
    @ViewBuilder private func empty(_ problem: String, mode: RacePaneLayout.Mode,
                                    select: @escaping (String) -> Void) -> some View {
        let offSeason = problem == RaceServer.noRace
        EmptyPanel(title: offSeason ? "No upcoming race" : "No schedule", symbol: "calendar",
                   message: offSeason ? nil : problem)
        if offSeason {
            LastWinner(store: store)
        }
        if let checked = weekend?.checked {
            AgeNote(what: "Schedule", date: checked, failed: !offSeason)
        }
        RaceWeekStrip(path: store.nascarPath, mode: mode, select: select)
        chaseRow(mode: mode, select: select)
        CalendarRow(store: store, path: store.nascarPath, mode: mode, select: select)
        ConditionsRows(store: store, path: store.nascarPath, mode: mode, select: select, hidesMissing: offSeason)
        // Between seasons only a copy already saved is worth a section.
        if !offSeason || store.savedNascar(store.series) != nil {
            NascarOfflineSection(store: store)
        }
    }

    @ViewBuilder private func chaseRow(mode: RacePaneLayout.Mode, select: @escaping (String) -> Void) -> some View {
        if let chase = weekend?.chase {
            LinkPanel(edge: TowerFlag.amber, open: store.nascarPath.last == "chase" && mode != .single,
                      action: { select("chase") }) {
                Text(chase.title).font(.tower(.headline, .bold))
                if let leader = chase.rows.first {
                    HStack(spacing: 8) {
                        ArtPlate(number: leader.carNumber, store: store)
                        Text("Leader: \(leader.lastName), \(leader.points) pts")
                            .font(.tower(.subheadline, .semibold))
                            .monospacedDigit()
                    }
                }
                AgeNote(what: "Standings", date: weekend?.chaseChecked)
            }
        }
    }

    @ViewBuilder private func content(_ schedule: NascarSchedule, mode: RacePaneLayout.Mode,
                                      select: @escaping (String) -> Void) -> some View {
        TimelineView(.periodic(from: .now, by: 30)) { context in
            let start = schedule.nextStart(after: context.date)
            let countdown = start.flatMap { Countdown(to: $0, from: context.date) }
            ScoreHeader(label: store.series.title, title: schedule.raceName, band: schedule.title,
                        symbol: "calendar", figure: countdown?.figure,
                        figureLabel: start.flatMap { countdown?.label($0.name) },
                        details: [schedule.venue, schedule.tv.map { "TV: \($0.name)" },
                                  schedule.radio.map { "Radio: \($0)" }].compactMap { $0 })
        }
        let problem = weekend?.problem
        AgeNote(what: "Schedule", date: weekend?.checked, failed: problem != nil, reason: problem)
        RaceWeekStrip(path: store.nascarPath, mode: mode, select: select)
        if let problem = store.reminderProblem {
            Text(problem).font(.subheadline)
        }
        PageHeading("On track")
        ForEach(days(schedule), id: \.day) { day in
            Text(day.day.uppercased())
                .font(.tower(.footnote, .heavy))
                .foregroundStyle(RacePalette.quiet)
                .accessibilityAddTraits(.isHeader)
                .padding(.top, 4)
            VStack(spacing: 2) {
                ForEach(day.sessions, id: \.id) { id, session in
                    row(id, session, race: schedule.raceName)
                        .keepsPlace(id)
                }
            }
        }
        if let qualifying = weekend?.qualifying {
            LinkPanel(edge: RacePalette.line, open: store.nascarPath.last == "qualifying" && mode != .single,
                      action: { select("qualifying") }) {
                Text(qualifying.title).font(.tower(.headline, .bold))
                Text(qualifying.pole ?? weekend?.qualifyingLabel() ?? qualifying.label)
                    .font(.tower(.subheadline, .semibold))
                    .foregroundStyle(RacePalette.quiet)
            }
            .padding(.top, 8)
        }
        chaseRow(mode: mode, select: select)
        CalendarRow(store: store, path: store.nascarPath, mode: mode, select: select)
        ConditionsRows(store: store, path: store.nascarPath, mode: mode, select: select)
        NascarOfflineSection(store: store)
    }

    private func days(_ schedule: NascarSchedule)
        -> [(day: String, sessions: [(id: String, session: NascarSchedule.Session)])] {
        var days: [(day: String, sessions: [(id: String, session: NascarSchedule.Session)])] = []
        for entry in schedule.reminders(for: store.series) {
            if days.last?.day == entry.session.day {
                days[days.count - 1].sessions.append(entry)
            } else {
                days.append((entry.session.day, [entry]))
            }
        }
        return days
    }

    private func row(_ id: String, _ session: NascarSchedule.Session, race: String) -> some View {
        let state = session.cancelled ? "Cancelled" : session.done ? "Final" : nil
        let time = session.hasTime ? session.time.replacingOccurrences(of: " ET", with: "") : "TBA"
        let spoken = [session.name, state, session.day, session.hasTime ? session.time : "Time TBA",
                      session.watch.map { "TV: \($0)" }].compactMap { $0 }.joined(separator: ", ")
        return SessionRow(time: time, zone: session.hasTime ? "ET" : "", name: session.name, state: state,
                          watch: session.watch, race: session.kind == "race", spoken: spoken) {
            if !session.cancelled, session.hasTime, session.date.timeIntervalSinceNow > 15 * 60 {
                ReminderButton(name: session.name, on: store.reminders.contains(id)) {
                    Task { await store.toggleReminder(id, session: session, race: race) }
                }
            }
        }
    }
}

/// The winner of the last race the server sent results or a final order for.
struct LastWinner: View {
    let store: RaceStore

    var body: some View {
        // Nothing while the first read is still under way.
        if let timing = store.nascarTiming[store.series] {
            if let last = timing.lastWinner {
                WinnerPanel(winner: last.driver, race: last.race,
                            old: timing.problem != nil || timing.cached == true, store: store)
            } else {
                NoteLine("Last winner: Not known")
            }
        }
    }
}

private struct QualifyingList: View {
    let qualifying: NascarQualifying
    let label: String
    let checked: Date?
    let failed: Bool
    let store: RaceStore

    var body: some View {
        RaceScroll(spacing: 8, margin: 10) {
            ScoreHeader(label: "", title: qualifying.title, band: label, symbol: "stopwatch", stale: failed,
                        details: [qualifying.pole].compactMap { $0 }) {
                AgeNote(what: "Qualifying", date: checked, failed: failed)
            }
            VStack(spacing: 2) {
                ForEach(qualifying.rows) { row in
                    let detail = [qualifying.timed ? "\(row.speed) mph" : nil, row.highlight ? "Chase" : nil]
                        .compactMap { $0 }.joined(separator: " · ")
                    let spoken = ["Position \(row.position)", "car \(row.carNumber)", row.name,
                                  qualifying.timed ? "\(row.time), \(row.speed) miles per hour, gap \(row.gap)" : nil,
                                  row.highlight ? "in the Chase" : nil].compactMap { $0 }.joined(separator: ", ")
                    StandingRow(position: row.position, number: row.carNumber, name: row.name, chase: row.highlight,
                                detail: detail, value: qualifying.timed ? row.time : "",
                                caption: qualifying.timed ? row.gap : "", label: spoken, store: store)
                }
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
