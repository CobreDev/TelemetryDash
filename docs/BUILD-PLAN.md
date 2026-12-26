# Build plan: every fix and every phase

Removed since: overnight mode with its wake-me alarm, and the scanner frequencies (December 25, 2026).

Approved December 25, 2026 ("build everything now"). It covers `FOLLOW-UP-PLAN.md` (every fix) and
the rest of `RACE-FEATURES-PLAN.md` (Phase 2 steps 3 to 8, Phase 3, Phase 4).

Still out: day planner, "where I parked", leave-now reminders, packing list, ticket wallet, TV delay
sync, friends features, Apple Watch.

## Rules for every wave

- Sonnet 5.6 builds, Haiku 5.5 runs tests, Opus 5.6 reviews. Commit per feature. Ask before any push.
- At most two builders, each in its own worktree: one for the iPhone, one for web and server only.
  Only the iPhone builder uses the Simulator.
- No new dependency without asking. No invented data: a feature without a reliable source is dropped
  or reduced, and said so.
- Guide artwork and the venue map never go into git or the Docker image.
- Every new number gets its meaning recorded in `DESIGN.md`.
- A new feature gets tests for its risky logic only.

## Calendar

| Date | What |
| --- | --- |
| Jan 1, 11:25 | Current phone install stops opening; reinstall |
| Jan 15 | Recheck the 2027 venue map, fan schedule and spotter guide |
| Jan 18 | No new features; fixes only |
| Jan 22 to 24 | Roar rehearsal |
| Jan 30 to 31 | Rolex 24 |

## Waves

| Wave | iPhone builder | Web and server builder |
| --- | --- | --- |
| 1 | Fix stage 1: misleading information (server and iPhone) | Big-screen mode (2.8) |
| 2 | Fix stage 2: weak signal | Full-season calendar (3), restart and pit crew rankings (3) |
| 3 | Overnight mode (2.3), widgets and Lock Screen activity (2.4) | Who benefits from a caution (3, Opus writes the logic) |
| 4 | Catch me up (2.5), spot the car and scanner (2.6), venue map (2.7) | Car pinning and Catch me up on the dashboard (2.5) |
| 5 | iPhone catches up with the web: pace, pit stops, strategy, fuel, race control, penalties, head-to-head (3) | Battle finder, race preview, one-screen recap (4.1) |
| 6 | Fix stage 3: battery and smoothness | My drivers across series, race replay (4.2) |
| 7 | iPhone screens for waves 5 and 6 web features | Projected finish, live championship standings with IMSA points (4.3) |
| 8 | Track map and "coming around" timer (4.4) | Position estimates behind them (4.4) |
| 9 | Race log, share cards, photo helper (4.5), Siri and car-screen radio controls (4.6) | IndyCar (4.7), NASCAR series switching |
| 10 | Fix stage 4 and 5: tidy-ups and scroll position (iPhone) | Fix stage 4: tidy-ups (web and server) |

The order can shift when two items would touch the same files.

## Done when

| Feature | Done when |
| --- | --- |
| Fix stage 1 | "Caution" and "FCY" are yellow everywhere; a NASCAR outage says so; a retaken lead and a restart report correctly |
| Fix stage 2 | A save reuses its connection and re-fetches only changed files |
| Big-screen mode | Fills a TV or iPad with no scrolling |
| Calendar | Every published race, with add-to-calendar |
| Rankings, caution | Match a recorded race checked by hand |
| Overnight mode | A test red flag wakes the dimmed app |
| Widgets | Flag, time left and pinned cars, each with the data's age, on the phone |
| Catch me up | Changes since the last look, pinned cars first |
| Venue map | Works offline and says which year it is |
| Phase 4 estimates | Labelled as estimates and checked against a recorded race |

## Known limits

- iOS can't update widgets every second, and the Lock Screen activity updates only while the app is
  open or the radio is playing.
- Overnight mode's loud alarm needs the app open on screen. Closed, it is only the ntfy alert.
- NASCAR features can only be tried on recorded races until mid-February.
- IndyCar has only an unofficial, undocumented feed; it may be dropped.
- IMSA's feed has no penalties or race control.

## Needs the phone or the owner

Installs after waves 3, 4, 8 and 9; trying the alarm, widgets and Siri; the venue map PDF; the 2027
spotter guide; pushing and merging to `main` (rebuilds the Unraid server).
