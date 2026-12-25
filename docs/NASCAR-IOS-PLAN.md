# NASCAR in the iPhone app

Status: built 2026-12-24, not pushed; not yet tried on a live session. One app, with a series switcher.

## What you'll see
- A series menu at the top of every tab: IMSA, Cup, O'Reilly, Truck. The app remembers the last one.
- Timing: running order (position, number, driver, gap, last lap), flag, lap and stage, "last updated", pinned drivers. Between races, the last race's results.
- Drivers (the IMSA "Cars" tab): number art, driver, search, pin.
- Schedule: next race weekend's sessions, TV and radio network, qualifying, Chase standings, reminders.

## Limits
- No spotter guide pictures or PDF for NASCAR; number art only.
- No in-app radio. The server only has the radio network's name.
- The server only provides the next race weekend, not the full season.
- "Save weekend" keeps schedule, qualifying, standings, running order or results and number art offline.
- Pins are kept separately per series.

## Phases
0. User, in Xcode: right-click `ios/TelemetryDash` > Convert to Folder, so new files can be added. (Sonnet checks the build.)
1. Series switcher and NASCAR schedule, reminders, qualifying. (Sonnet)
2. Running order, results, Chase standings. (Sonnet)
3. Drivers tab, number art, per-series pins, offline copy. (Sonnet)
4. Duo layouts check, tests, review. (Sonnet tests, Opus reviews)

## Server endpoints used (all exist)
`/api/v1/live`, `/home`, `/series/:id/{upcoming,schedule,qualifying,results,overview,chase/standings,car-badges/:file}`.
Confirm each response shape at the start of its phase.

## Later, not included
Pace, pit stops, fuel, race control, penalties, full-season calendar.

## Checked 2026-12-24 (off-season)
- `results` and `chase/standings` return the Nov 8 Cup finale.
- `upcoming`, `schedule`: 404 "no upcoming race on the schedule" (all three series for `schedule`). `qualifying`: 404 "no-qualifying".
- `overview`: 409 "no-live-session" when nothing is live, so Timing uses `results` between races.
- Open: confirm the server picks up the 2027 schedule once NASCAR's feed has it.
