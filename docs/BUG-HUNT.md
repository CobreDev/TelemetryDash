# Bug hunt, December 25, 2026

Codex Astra read the branch at `cdb5b98` (server and dashboard; iPhone and widgets). `S` items are
the server and web hunt, `P` the iPhone hunt. Each is fixed with a test, or says why not.

Severity: **Race** (could mislead or miss something during the race), **Fix**, **Minor**.

## Server and web

| # | Sev | Where | What goes wrong | Fix wanted | Status |
| --- | --- | --- | --- | --- | --- |
| S1 | Race | server/sources/imsaLive.ts | An older response (lap 300 green after lap 301 red) replaces the newer one: shown live as green, flag history overwritten, wrong board after restart | Reject older data per feed before cache, recording or display | Fixed: an answer with an older Last-Modified than one taken is refused, also after a restart (imsaLive.test.ts) |
| S2 | Race | src/app/ImsaLive.tsx | A response held 75 s replaces a newer one and says "Updated 0s ago"; requests pile up | Time limit per request, drop superseded answers, count transit time in the age (big screen too) | Fixed: 10 s limit, late answers dropped, time on the way counted in the age (ImsaLive.test.ts) |
| S3 | Race | server/sources/imsaLive.ts | While only the leaderboard fails, the flag file isn't asked for: red missed, green shown | Poll both on their own; keep the last board; act on new flags without positions | Fixed: both files are asked together; a fresh flag for the same session applies to the last board (imsaLive.test.ts) |
| S4 | Fix | imsaLive.ts | Flag changes on an empty board aren't recorded: lost on restart, checkered too | Record flag-only updates with the previous board and its time | Fixed: a flag change over an empty board is recorded with the board still shown (imsaLive.test.ts) |
| S5 | Fix | imsaLive.ts, routes/replay.ts | A blank flag after the checkered turns Final back to Live | Keep a seen finish until a different session | Fixed: once seen, a finish stays for that session, live, after a restart, in recaps and in replay (imsaLive.test.ts, replay.test.ts) |
| S6 | Fix | imsaLive.ts, imsaRecordings.ts | After a restart an expired flag looks recent | Record and restore the flag's own modified and read times | Open |
| S7 | Fix | imsaLive.ts | Identical answers without cache headers stay "live" for ever and add driving time | Compare bodies when there are no validators; keep the last real change time | Fixed: identical contents keep the time of the last real change (imsaLive.test.ts) |
| S8 | Fix | src/data/imsa/live.ts, ImsaLive.tsx, ImsaStints.tsx | A partial board invents class leaders and gaps (a 325-lap gap from a missing lap count) | Leader only with an explicit P1 and unbroken class positions; unknown laps stay unknown | Fixed: no leader, gap or neighbour is taken from a part board, web and iPhone |
| S9 | Fix | ImsaLive.tsx, ImsaDashboard.tsx, src/data/catchUp.ts | Shown pit count skips the tracker's safeguards (one bad "8" becomes "5 pit stops") | Use the validated count everywhere | Fixed: the server sends the tracker's checked count |
| S10 | Fix | src/data/imsa/stints.ts | Joining mid-race, a reset to zero erases seven stops | Rollback bound starts at the first count seen; reject multi-stop drops | Fixed: the reset limit starts at the first count seen |
| S11 | Fix | src/data/replay.ts | A final board with no lap count leaves a one-frame replay | Keep the last good leader lap; never delete frames on an incomplete update | Fixed: the last good leader lap is kept (replay.test.ts) |
| S12 | Fix | src/app/RaceHeader.tsx, useApi.ts | NASCAR header can keep old green under a fresh "Live" | Age each view on its own; follow the session's current flag | Fixed: the header follows the current flag, and a view that stops refreshing is out of date (RaceHeader.test.tsx) |
| S13 | Fix | src/data/nascar/overview.ts | A partial lap file makes the runner-up the winner | Order the finish from all classified results | Fixed: every classified car in NASCAR's results is listed, also one the lap file lacks. Before the results, the order still comes from the lap file (overview.test.ts) |
| S14 | Fix | server/alerts.ts | A red alert waits behind old pit alerts; queued ones send after alerts are off | Flags first, car alerts expire, settings rechecked before each send | Fixed: flags have their own line, car alerts expire after 2 minutes, settings checked before each send (alerts.test.ts) |
| S15 | Fix | server/alerts.ts, src/data/alerts.ts | A restart repeats a red alert and resets the daily limit | Keep sent identifiers and the day's count on disk; a red never delivered still sends | Fixed: the standing red and the day's count are kept on disk; an undelivered red is retried each minute (alerts.test.ts) |
| S16 | Fix | server/routes/alerts.ts | Anyone on the home network can read the ntfy topic, change settings and send tests | Cap request size and rate-limit test sends. A password is the owner's decision (not added) | Fixed: test sends limited to one per 10 s and 20 a day, requests to 16 KB; no password (alertLimits.test.ts) |
| S17 | Fix | server/alerts.ts | Two settings changes at once, or a failed write, lose one | One change at a time; publish only after the save works | Fixed: one change at a time, applied only once saved (alerts.test.ts) |
| S18 | Fix | server/sources/nascarReplay.ts | Half a download overwrites the good cached copy | Parse first, then replace atomically | Fixed: read before saving, written through a temporary file (nascarCache.test.ts) |
| S19 | Fix | server/app.ts, Dockerfile, docker-compose.yml | Unwritable data folder still reports healthy | Check at start; health says degraded | Fixed: health answers 503 when the data folder or a folder in it can’t be written (dataDir.test.ts) |
| S20 | Fix | server/sources/weather.ts, src/data/weather.ts | Empty forecast data reads as 0°F and "No rain expected" | Validate; keep the last good forecast; say what's unavailable | Fixed: an incomplete forecast is refused and the last good one kept (weather.test.ts) |
| S21 | Minor | server/sendFile.ts | Resuming a replaced PDF can splice two versions | Resume only on a matching ETag | Fixed: a part is sent only on a matching ETag (guides.test.ts) |
| S22 | Minor | src/data/nascar/feed.ts, calendar.ts | Eastern time is an hour off right around DST changes | Take the offset at the converted instant | Fixed: the offset is taken at the converted instant (feed.test.ts) |

## iPhone and widgets

| # | Sev | Where | What goes wrong | Fix wanted | Status |
| --- | --- | --- | --- | --- | --- |
| P1 | Race | Overnight.swift, server imsaLive.ts | A second red during a signal gap stays silent; a server restart during a red rings again | No session means unknown, not cleared; track session and red period, using the server's flag history after a gap | Fixed for IMSA: no session is unknown; a red still out at a later answer, after a gap or not, rings again only if the server’s flag history shows another flag first heard since, by the server’s own clock. A second red the server also missed stays quiet (OvernightTests.swift) |
| P2 | Fix | TelemetryDashApp.swift, WeekendFixtures.swift | Download time isn't counted, so old IMSA timing looks current and can trigger the alarm | Age from the request's start; drop very late answers | Fixed: aged from the asking; answers over 20 s late are dropped |
| P3 | Fix | Overnight.swift, Nascar.swift, paceRankings.model.ts | NASCAR alarm rings on stopped timing and misses a red at a stage break | Raw flag from `/live`, same race and series, fresh and active only | Open |
| P4 | Fix | WeakSignal.swift, TelemetryDashApp.swift | A slow Save weekend installs older timing over newer, ringing twice | Compare timestamps before installing each part | Fixed: the newer of each part is kept |
| P5 | Fix | WeekendFixtures.swift, Downloads.swift, server guides.ts | An update while the server's guide is unreadable replaces a good guide with an empty one | Reject empty manifests and invalid images or PDFs | Fixed: empty or unreadable updates are refused, phone and server |
| P6 | Fix | WeekendFixtures.swift | A resumed guide download mixes two editions | Guide revision in the resume identity, or recheck by ETag | Fixed with a server that sends the guide revision |
| P7 | Fix | Surfaces.swift, Shared/RaceSnapshot.swift | Widgets and Lock Screen activity show the previous sport's or server's race | Identify by server, series and session; clear on empty | Fixed in tests; Lock Screen activity needs the phone |
| P8 | Fix | TelemetryDashApp.swift, Alerts.swift | An unsent "alerts off" is delivered to whichever server is set next | Keep pending changes with their server | Fixed in tests; old-server delivery needs the phone |
| P9 | Fix | Radio.swift | On a locked phone, reconnect can be suspended before it starts | Background time from the first stall; Play and foreground reconnect at once (needs the phone to confirm) | Fixed in tests; needs the phone |
| P10 | Fix | TelemetryDashApp.swift, WeekendFixtures.swift | An IMSA final is lost after an offline relaunch | Save the merged result with its flag | Fixed: the carried flag is saved |
| P11 | Fix | Nascar.swift, NascarTimingScreen.swift | A finished race still says Live, 0 laps to go | Use the server's session state | Fixed: the server marks a race over on the live feed as final (nascarFinish.test.ts) |
| P12 | Fix | TelemetryDashApp.swift, RaceScreens.swift | A guide update leaves old drivers, teams and classes | Rebuild guide rosters after install or removal; live class for running cars | Fixed: rosters rebuild at once; the live class wins |
| P13 | Fix | ConditionsScreens.swift, CatchUp.swift | Radar and polling keep working on a locked phone; image caches unbounded | Pause when inactive, keep visible tiles, cap caches | Fixed: loops stop off screen, caches capped |
| P14 | Minor | CatchUp.swift, TelemetryDashApp.swift | "Start over from now" can bring back the old comparison | Clear the departure snapshot and old flag history | Fixed: a departure is used once; Start over clears it |
| P15 | Minor | RaceBrowser.swift, TimingTower.swift | A narrow Duo pane squeezes out driver names | Stacked row by available width | Fixed: figures move under the name in a narrow pane |

## Checked and fine

A synthetic 24-hour race (60 cars, 8,640 updates) restored and replayed with no memory problem. No
crash found on the iPhone. The app group works with the re-signed bundle ID.
