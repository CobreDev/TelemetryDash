# Follow-up fixes plan (written December 25, 2026, approved the same day; order in BUILD-PLAN.md)

Everything the alert review and the branch cleanup review left unfixed. Branch: `race-features`
(not pushed past the last GitHub copy). Each stage: Sonnet builds, Haiku runs the tests, Opus
reviews, then commit. Ask before any push. Line numbers move; search by name.

## Stage 1: things that could mislead at the track (before the Roar)

1. One IMSA flag reader in `src/data/imsa/live.ts`, used by `server/alerts.ts`,
   `server/sources/imsaLive.ts`, `ImsaLive.tsx`, `ImsaDashboard.tsx`, `TimingTower.swift` and
   `WeekendFixtures.swift`. "Caution" and "FCY" count as yellow everywhere; "checkered" is
   tested before "red".
2. "Couldn't reach NASCAR" answers 503, "no race scheduled" answers 404 with an error code
   (`server/routes/weekend.ts`, `weather.ts`). The phone and web stop matching on the wording.
3. Alerts: a pinned car retaking the class lead within 5 minutes is reported once it has held
   it; an old red flag is not sent again after a server restart.
4. Alerts on the phone: the "topic has changed" notice stays until it has been seen; the
   background send ends cleanly if iOS runs out of time (share the helper with
   `Downloads.swift` and `Radio.swift`).

## Stage 2: weak signal (before the Roar)

1. Save weekend reuses one connection (`Downloads.swift`).
2. Number art downloads 4 to 6 at a time and keeps copies under 7 days old (`WeakSignal.swift`).
3. Updating a saved guide fetches only changed files (server answers 304; `server/sendFile.ts`,
   `GuideDownload.save`).
4. NASCAR live timing fetches its two parts together; Chase standings are re-read every 15
   minutes instead of every minute (pull to refresh still forces it).
5. Weather and where-to-watch fetch together; where-to-watch is re-read every few hours.
6. A server restart mid-race reads the recording once, not twice (`imsaLive.ts`,
   `imsaRecordings.ts`).

## Stage 3: battery and smoothness

1. The 1-second timer drives only the header, not the whole timing tower.
2. Number art is kept in memory, and missing art isn't asked for again until relaunch.
3. Radar tiles past zoom 7 download each parent image once.
4. Saved copies are written off the main thread, only when changed (IMSA's "received at" date
   must still move).

## Stage 4: tidy-ups (after the Rolex 24; nothing visible should change)

- `Conditions.swift`: one refresh function for weather and watch.
- One reminder rescheduling loop; one car-number search rule; one row-panel style.
- `OverviewTab.tsx` uses `DriverName` (needs a slot before the first name).
- `season.json` saved with `RaceServer.keep`.
- Drop unused response fields (`platforms`, `ageText`, `temperatureF`, `precipitationIn`),
  after checking the installed app doesn't require them.
- The server gives each session an id, replacing the name plus 36 hours guess.
- Pit history is built only where it is served, not built and then blanked for `/live`.
- The IMSA catch-all route is registered after all others; CORS is applied to read routes only,
  so new write routes start closed.

## Stage 5: scroll position (after the Rolex 24, may be dropped)

Replace the timed sleeps in `RaceComponents.swift` with SwiftUI's scroll position. Prototype
first and try folded, unfolded and rotating on the phone; keep the current code if it feels worse.
