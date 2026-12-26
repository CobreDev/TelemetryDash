# Race features plan

Removed since: overnight mode with its wake-me alarm, and the scanner frequencies (December 25, 2026).

Status: approved 2026-12-24; on 2026-12-25 all remaining phases were approved (`BUILD-PLAN.md`). ntfy is included, with the Phase 2 alerts.

Left out on purpose: packing list, ticket wallet, TV delay sync, friends (pick'em, shared pins) and
Apple Watch.

Order follows the calendar: the Roar (Jan 22–24, practice, a rehearsal), the Rolex 24 a week later,
then NASCAR from mid-February. Each phase ships and gets used before the next is detailed. The Rolex 24 is attended in person, so the venue features stay in
Phase 2.

## Signing and what it allows

The app is signed for the phone with a FlareStore distribution certificate (profile expires
2027-11-03). The Apple account is free.

- The profile covers one explicit app ID, so the app is re-signed as `app.ruby9664.cassava5788` and
  the widget extension as `app.ruby9664.cassava5788.widget`, both with that profile. Tested on the
  phone 2026-12-24: widgets, Lock Screen activity and an app group all work.
- No push key is available, so the server can't send Apple notifications to a closed app. While IMSA
  Radio is playing the app stays running and can alert and update by itself. Alerts with the app
  closed go through the free ntfy app, via ntfy.sh.
- No CarPlay permission: only the standard radio controls on the car screen. A full CarPlay app is
  out.
- Apple can revoke reseller certificates without warning. Backups: an Xcode install with the free
  account the day before the event (lasts 7 days), and the web dashboard.

## Phase 0: check the data (Haiku 5.5 Low searches, Sonnet 5.6 Medium decides)

A feature with no reliable source is reported and dropped or reduced, never filled with invented data.

- Driver scanner frequencies (NASCAR and IMSA) and whether they may be reused.
- Daytona venue map points: grandstands, fan zones, merch, restrooms, parking.
- Fan schedule: autograph sessions, grid walk, concerts.
- Track temperature; weather and radar source that also covers Canada.
- IMSA recordings: do pit flag, stop count and driver name change cleanly enough to build stints?
- NASCAR full-season schedule, and a usable IndyCar timing feed.
- Sign a tiny test widget and Lock Screen activity with FlareStore and confirm both run on the phone.
- The phone reaches the server over cellular, away from home.

### Phase 0 results (2026-12-24)

| Check | Result |
| --- | --- |
| Scanner frequencies | No current per-car list. Sheet is limited to published race control and track FM |
| Daytona venue map | 2026 official PDF exists, 2027 not yet. Keep it on the phone only, never in the repo or image |
| Fan schedule | Provisional and conflicting. Recheck mid-January |
| Weather | Open-Meteo (free, non-commercial, credit required). Radar: RainViewer (personal use) |
| Track temperature | No source. Dropped |
| Where to watch, Rolex 24 | NBC, NBCSN and Peacock, announced by IMSA |
| NASCAR 2027 schedule | Available from NASCAR's `cacher/2027/race_list_basic.json` |
| IndyCar timing | Only unofficial and undocumented. Fragile |
| IMSA recordings for stint checks | None on the Mac |
| Widgets with FlareStore | Work on the phone: Home Screen widget, Lock Screen activity, shared data |

## Phase 1: before the Roar (Sonnet 5.6 Medium)

| Feature | Where | Done when |
| --- | --- | --- |
| Weak-signal mode, plus "Save weekend" for NASCAR | iPhone | Airplane Mode keeps schedule, cars and last timing, each with its age |
| IMSA pit and stint tracking: stops, time in car, driver changes | Server, web, iPhone | A replayed recording gives stints that match its stops |
| Class battles | Web, iPhone | Gap to the car ahead and behind within class |
| Weather: forecast, radar, rain arrival, sunset, overnight low | Web, iPhone | Daytona shows current data and its age |
| Where to watch, per session | Web, iPhone | Every published session shows TV or stream, or "not announced" |

Next likely driver stop is an estimate and is labelled as one.

## Phase 2: before the Rolex 24 (Sonnet 5.6 Medium)

Approved 2026-12-25. Dropped: "where I parked" and the day planner (session reminders exist).
Series switching within NASCAR comes later.

| Step | Feature | Where | Done when |
| --- | --- | --- | --- |
| 1 | One IMSA / NASCAR switcher | Web, iPhone | NASCAR opens to the live or next race's series |
| 2 | Alerts through ntfy: red flag and green flag for everyone, pit and class lead for pinned cars | Server, iPhone | A made-up race sends each alert once to the locked phone |
| 3 | Overnight mode: dim screen, wake-me alert for a red flag | iPhone | A test red flag wakes it |
| 4 | Lock Screen and Home Screen widgets | iPhone | Flag, time left and pinned cars, with data age |
| 5 | Catch me up (adds car pinning to the dashboard) | Web, iPhone | Changes since last look, pinned cars first |
| 6 | Spot the car and scanner sheet (race control and track radio only) | iPhone | Number search shows livery, offline |
| 7 | Venue map | iPhone | Works offline; says which year's map it is |
| 8 | Big-screen mode | Web | Fills a TV or iPad with no scrolling |

Steps 1 to 4 are meant to be tried at the Roar. Penalty alerts wait on finding an IMSA source; the
timing feed has none.

## Phase 3: before NASCAR opens (Sonnet 5.6 Medium)

- iPhone catches up with the web: pace, pit stops, strategy, fuel, race control, penalties and
  head-to-head.
- Full-season calendar with add-to-calendar (web, iPhone).
- Restart and pit crew rankings (web, iPhone).
- Who benefits from this caution (web, iPhone; Opus 5.6 High for the logic).

## Phase 4: during the season (Sonnet 5.6 Medium, Opus 5.6 High for estimates)

In this order, a few at a time:

1. Battle finder, race preview, one-screen recap.
2. My drivers across series, race replay.
3. Projected finish and live championship standings, including IMSA points.
4. Track map with moving cars, then the "coming around" timer. Positions are estimated from timing
   lines, so both are approximate.
5. Race log, share cards, photo helper.
6. Siri ("where's car 10?") and radio controls on the car screen.
7. IndyCar.

## Every phase

- Haiku 5.5 runs builds and tests. Sonnet 5.6 does Simulator and browser checks.
- Opus 5.6 High reviews before any push.
- A push to `main` updates the server image, so it waits for approval. Update the server outside
  race sessions.
- Each new number gets its meaning recorded in `DESIGN.md`.
