# Audit fix plan (approved December 25, 2026)

Covers every open item from `AUDIT.md` (IDs S and P are from `BUG-HUNT.md`). Branch
`race-features`. Line numbers move; search by name.

## Roadmap and status (updated December 25, 2026)

| Stage | What gets fixed | Target | Status |
| --- | --- | --- | --- |
| 1 | Red flag display, lost finish, alerts, widgets | Jan 3 | Done, on the phone, not pushed. Review fixes in `REVIEW-FIX-PLAN.md`; the last three were not re-reviewed |
| 2 | Server ready for Unraid | Jan 8 | Built (`STAGE-2-PLAN.md`); not pushed or tried on Unraid |
| 3 | Right numbers and weak signal | Jan 14 | Built (`STAGE-3-PLAN.md`); not pushed or on the phone |
| 4 | Phone behavior and battery | Jan 18 | Built (`STAGE-4-PLAN.md`); not pushed or on the phone |
| 5 | Confusing screens (IMSA first) | Jan 18 | Built (`STAGE-5-PLAN.md`); not pushed or on the phone |
| 6 | NASCAR problems | Mid-February | Built (`STAGE-6-PLAN.md`); not pushed or tried on a live race |
| 7 | Cleanup, nothing visible | After the Rolex 24 | Built early (`STAGE-7-PLAN.md`); not pushed |

Owner: sign in to Xcode before Jan 1, 6:44 PM; approve the push and copy files to Unraid in stage 2;
use the Roar (Jan 22 to 24) to check red flags, alerts, widgets, radio and battery.

Not in any stage (after the Rolex 24): track map and "coming around" timer; race log, share cards and
photo helper; Siri and car-screen controls; IndyCar.

## Rules

- Sonnet 5.6 builds, Haiku 5.5 runs tests, Opus 5.6 reviews each stage. Commit per fix group.
- At most two builders, each in its own worktree: **A** = `server/` and `src/`, **B** = `ios/`.
  Only B uses the Simulator, and only one Simulator runs.
- Reproduce each bug first (a failing test or the same taps), then show it passes. An item that
  doesn't reproduce is recorded as such, not "fixed". Unconfirmed items are marked (?).
- No new dependency. Nothing is pushed or merged to `main` without the owner's go-ahead.
- Each stage updates `BUG-HUNT.md`, `DESIGN.md` and `AUDIT.md` for what it changed.

## Owner decisions (the default is used unless changed)

| # | Question | Default |
| --- | --- | --- |
| D1 | Switching to NASCAR stops IMSA Radio | Keep it playing until stopped |
| D2 | Timing buttons that are empty after a race | Hide them until a session runs; Recap and Replay stay |
| D3 | Password for alert settings on the home network (S16) | No password; limit test sends and request size |
| D4 | Old private channel list `data/scanner/list.json` on the Mac | Leave it |

## Stage 1: before anything else (by Jan 3)

| Item | Builder | What is wrong | Fix | Done when |
| --- | --- | --- | --- | --- |
| N1 (?) | A, B | Fresh red reads "Out of date" when the car table stands still | Web `ImsaLive.tsx`, `data/imsa/live.ts`: age flag by `flagHeardAt`, table by `updatedAt`. Phone: decode `flagHeardAt` and `feedChangedAt` again (`TelemetryDashApp.swift`, `RaceScreens.swift`); show "Red flag, positions from 14:02"; keep 10 s polling while the feed changes | A frozen table with a fresh red shows Red on web, big screen and phone; an old flag still reads "Last seen" |
| S5, S4 | A | Finish lost after a blank flag or a restart | `imsaLive.ts`, `routes/replay.ts`: keep a seen finish until a different session; record flag-only changes | Checkered, blank, restart still gives Final, recap, replay and last winner |
| S14 | A | Red waits behind pit alerts; queued alerts send after off | `server/alerts.ts`: flags jump the queue, car alerts expire, settings rechecked before each send | Test with a stuck send |
| S15 | A | Restart repeats a red; failed red never retried; daily limit resets | Keep sent IDs and day count on disk; retry an undelivered red | Restart test sends it once |
| S17 | A | Two settings changes, or a failed write, lose one | One change at a time; publish after save | Concurrent-change test |
| P7 | B | Peeking at NASCAR takes over widgets and ends the IMSA activity; an empty series leaves the old race | `Surfaces.swift`, `Shared/RaceSnapshot.swift`: tag by server, series, session; only the same session ends its activity; old results don't replace a running race; clear on empty | IMSA activity survives a NASCAR visit (test, then phone) |

Then: Opus review, full tests once, install on the phone (**required by Jan 1, 6:44 PM**, so install
the current build first if this stage isn't done).

## Stage 2: server ready for Unraid (by Jan 8)

| Item | What is wrong | Fix | Done when |
| --- | --- | --- | --- |
| N2 | New install lacks guides, car pictures, maps and the ntfy topic | README and Unraid template: copy `data/imsa/guides`, `data/imsa/maps`, `data/alerts.json`, owner 99:100; run only one server per topic; send a test | Steps followed on Unraid, phone loads guide and map and gets one test alert |
| S19 | Unwritable data folder says healthy | Check at start (`app.ts`), health reports degraded; fix compose ownership | Read-only folder test |
| S18 | Half a download overwrites the good replay copy | `nascarReplay.ts`: parse, then replace atomically | Half-file test |
| S16 | Unlimited test sends and request size | Size cap and rate limit (D3) | Tests |

The owner approves the push and merge to `main`, outside any race session. Docker image build is
checked before the merge.

## Stage 3: right numbers and weak signal (by Jan 14)

Web and server (A):

| Item | Fix | Done when |
| --- | --- | --- |
| S8 | Leader only with explicit P1 and unbroken class positions; unknown laps stay unknown (`data/imsa/live.ts`, `ImsaLive.tsx`, `ImsaStints.tsx`) | Partial board shows no invented gap |
| S9 | Use the checked pit count in table, car page and `catchUp.ts` | One bad "8" doesn't show |
| S10 | Reset bound starts at first count seen; reject multi-stop drops (`stints.ts`) | 7 stops stay 7 |
| S11 | Final board with no lap count keeps the frames (`replay.ts`) | 50 frames stay 50 |
| S7 (?) | Compare bodies when there are no cache headers | Repeats age |
| S20 | Validate forecast; keep last good; say unavailable | No "NaN°F" or "0°F" |

iPhone (B):

| Item | Fix | Done when |
| --- | --- | --- |
| P2 | Date IMSA answers from when they were asked; drop very late ones | Delayed-answer test |
| P10 | Save the merged final | Offline relaunch keeps checkered |
| P4 | Save weekend installs each part only if newer | Slow-save test |
| P8 | Keep a pending alert change with its server; turn the old one off on change | Server-switch test |
| P5 (+ `guides.ts`) | Refuse an empty manifest or unreadable files | Good guide survives |
| P6 (?) | Guide revision or ETag in the resume identity | Mixed-edition test |
| P12 | Rebuild rosters on guide save or remove; group by live class | Names update at once |
| Save weekend (?) | No 30 s limit on its first steps | Trickle test passes schedule |

## Stage 4: phone behaviour and battery (by Jan 18)

| Item | Fix | Done when |
| --- | --- | --- |
| NASCAR > Automatic | Clear paths when chosen; a second-pane selection doesn't block following (`showHome`) | Works unfolded with a car open |
| `/home` | Don't ask while a series is picked | No request |
| Catch me up, P14 | Clear `left` and `leftAt` after a return; save a look for each series with timing; "Start over" clears old lines; correct `aGlanceDoesNotReplaceTheLastLook` | Lock then Control Center keeps the comparison |
| Battery | `Battles.swift` backs off on failure; `Surfaces.swift` uses `livePollWait()` | No 10 s loop offline or with no session |
| P13 | Loops stop when not on screen; cap image caches | Locked with radio: only radio and activity traffic |
| P9 (phone) | Background time from first stall; Play and retry act while stalled | Owner: locked phone recovers after Airplane Mode |
| D1 | Radio survives the sport switch; a stop control stays reachable | Switch both ways, still playing |
| P15 | Stacked row by available width | Names readable unfolded in half pane |
| Small | Cache car picture and `entries.json`; skip finished venue map files; mark saved NASCAR results as saved | Tests or taps |

**Jan 18: feature freeze.** Stages 5 and 6 change wording and layout only where noted; anything
risky left over waits until after the Rolex 24.

## Stage 5: screens (IMSA items by Jan 18)

| Screen | Change |
| --- | --- |
| Timing buttons after a race | D2. Wrap the chips so none are cut; page headings match buttons; each subpage has its own title |
| Drivers tab car page | Show last result, points, team and next race |
| 2027 preview entries (?) | Check the source; label "2026 entries" or hide |
| Past sessions | Say no results are saved, and don't look tappable |
| Venue map | "No map for this track yet"; hide the button when the server has none |
| Settings | Say what to do about widgets; clearer connection line; credit IMSA and NASCAR |
| Catch me up, pinned car off-season | Show last race and next date; team name; hide empty timing columns |
| Chase after season | "2026 final standings", "Champion" |
| Timing results | "Race pts" header |
| Calendar, IMSA list | "22–24" not "22 WINDOW"; year headers |
| My drivers | Plain one-line note; say how Follow differs from Pin |
| Sport menu | Keep checkmarks; show when NASCAR is on Automatic |
| Replay | Open at lap 1; play button |
| IMSA Radio | Show connecting, live or nothing on air |
| Subscribe (?) | Owner tries on the phone; if it fails, show why or remove |

Done when: a Simulator walk folded and unfolded, then the owner looks on the phone.

## Stage 6: NASCAR (after the Rolex 24, before mid-February)

| Item | Fix |
| --- | --- |
| S12 | Header ages each view and follows the current flag |
| S13 | Finish order from all classified results |
| N3 | NASCAR web: time limit, drop late answers, count transit |
| N4 (?) | Quiet checkered counts as finished for a shortened race |
| P11 | Decode `session.state` "final"; stop saying Live |
| Stage break | Red wins over "End of stage" (`paceRankings.model.ts`) |
| S22, S21 | Correct DST offset; resume only on matching ETag |

## Stage 7: tidy-ups (after the Rolex 24, nothing visible changes)

- Remove: unused `daytona-timing.json` snapshots, `snapshots`, `imsaTimingUrl`, `alKamelTimingUrl`,
  `FlagPeriod.seen`, `liveChecked`, `startSeen`, `observedAt`, `expectedAt`, the multi-holder
  `StayAwake`, stale "server's pick" comments.
- Rewrite README (IMSA, iPhone, ntfy, API table), Docker and Unraid descriptions, `config.ts`
  comment, DESIGN.md's "future" text, and drop removed features from BUILD-PLAN, RACE-FEATURES-PLAN
  and HIGH-GEAR-PLAN.

## Closed, no work

P1 (Overnight removed), P3's alarm part, S6 (fixed in practice), S1, S2 (IMSA), S3 on the server.

## Dates and checks only the owner can do

| When | What |
| --- | --- |
| Jan 1 | Sign in to Xcode; reinstall |
| After stage 2 | Approve push; copy files to Unraid; confirm a test alert |
| Jan 15 | Recheck venue map, fan schedule, spotter guide |
| Jan 22 to 24 | Roar rehearsal: red flag display, alerts, widgets, radio locked, weak signal, battery |
