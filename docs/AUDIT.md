# Branch audit, December 25, 2026 (`race-features` at 871179e)

Three independent passes: server and web code (Opus), iPhone and widget code (Opus, read only),
and the iPhone screens in the Simulator (Sonnet, folded panel). `npm test` 357 of 357, type check
clean. Stage 1 items N1, S5, S4, S14, S15, S17 and P7 and Stage 2 items S16, S18 and S19 are since fixed
(N2's copy steps are written, not yet followed on Unraid). Stage 3 items S7 to S11, S20, P2, P4,
P5, P6, P8, P10 and P12 are fixed too, as are Stage 4's P9 (needs the phone), P13 to P15 and the
phone items under Batch 2. Batch 3's screens are fixed (Stage 5; Subscribe in Calendar needs the
phone). 2027's entry counts did not reproduce: they are IMSA's pre-event list. Nothing else here
is. S and P numbers are from `BUG-HUNT.md`; line numbers are there
or searchable by name.

## Batch 1: could mislead or miss something at the Rolex

| Ref | Where | Problem | Fix |
| --- | --- | --- | --- |
| N1 | ImsaLive.tsx, data/imsa/live.ts, RaceScreens.swift, TelemetryDashApp.swift | A fresh red reads "Out of date" when the car table stands still (web and phone ignore `flagHeardAt`; phone also needs `feedChangedAt`). That IMSA's table stalls under red is unconfirmed | Age the flag and the table separately |
| S5, S4 | imsaLive.ts, routes/replay.ts | A blank flag or a restart after the checkered loses the finish: recap, replay, last winner | Keep and record a seen finish |
| S14, S15, S17 | server/alerts.ts | Red waits behind pit alerts and sends after alerts are off; restart repeats it; two changes lose one | Flags first, recheck settings, keep sent ids, one change at a time |
| P7 | Surfaces.swift, RaceSnapshot.swift | Looking at NASCAR takes over widgets and ends the IMSA Lock Screen activity | Tag by server, series and session; clear on empty |
| N2, S19 | README, unraid, server/app.ts | An Unraid install lacks guides, maps, pictures and the ntfy topic; unwritable data folder says healthy | Document the copy step; report degraded |

## Batch 2: before the Roar

- Wrong numbers: S8 invented class leaders and gaps, S9 pit counts, S10 stop reset, S11 replay.
- Phone: P2 timing looks up to 30 s newer; P10 flag lost after offline relaunch; P4 Save weekend
  steps back; P8 alert changes go to the wrong server; P9 radio reconnect while locked (needs the
  phone); P5, P6 bad guide replaces good; P12 old rosters.
- New on phone: Catch me up resets after a lock then Control Center (also P14); NASCAR > Automatic
  does nothing with the second pane open; `Battles.swift` and `Surfaces.swift` poll every 10 s
  regardless (battery); P13 loops while locked with the radio on; P15 narrow pane names.
- Server: S7, S16, S18, S20, S21 (minor now).

## Batch 3: screens

- Timing chips after a finished race open "Nothing on track" pages, though Recap and Replay have data.
- Driver pages from the Drivers tab are nearly empty.
- "Subscribe in Calendar" did nothing (Simulator with localhost; check on the phone).
- 2027 Rolex preview shows entry counts that look like 2026's (inferred).
- Past IMSA sessions say FINAL and do nothing when tapped.
- Developer wording: venue map "data folder", Settings widget and weekend counts, My drivers footnote.
- Off-season wording: Catch me up, Chase "Leader" for the champion, pinned IMSA car with empty columns.
- Smaller: "POINTS" means race points; "22 WINDOW" in the calendar; no year in the IMSA list;
  subpage titles keep the tab name; chip row cut off; submenu loses its checkmark across sports;
  Replay opens at lap 0; radio shows no connecting status.

## Later (NASCAR, February) and tidy-ups

- S12 header can keep green under a red; S13 runner-up listed as winner; N3 weak-signal late answers
  on NASCAR web; N4 rain-shortened race never final; P11 finished race says Live; a red at a stage
  break reads "End of stage"; S22.
- README, DESIGN.md, BUILD-PLAN.md and RACE-FEATURES-PLAN.md still describe old or removed things.
- Unused: most of `daytona-timing.json`, `FlagPeriod.seen`, `liveChecked`, `startSeen`,
  `observedAt`, `expectedAt`, `imsaTimingUrl`.

## Owner decision

Switching to NASCAR stops IMSA Radio and it does not restart on return.
