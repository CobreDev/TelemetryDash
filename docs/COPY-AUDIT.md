# Copy and flow audit

Branch `race-features`, 8281cd8. Line numbers are as of that commit. Nothing was run; strings were
read from source and checked against the latest screenshots.

## Voice rules for new text

1. Say the fact and stop. No reassurance, no explaining what a label or control already says.
2. Sentence case. Short sentences; no colon or dash splices. ` · ` only joins facts in a metadata line.
3. Old data is **Out of date** (web and iOS), said once where the reader looks first, with its age.
4. Never drop "estimate", "+", "at least", "Not seen", "Not known", "Not announced", "last seen" or an age.
5. One name per thing (see Terms). Finished sessions are **Final**. Saved cars and drivers are **Pinned**.
6. No builder words: feed, dashboard, demo, simulated, server. "Server" is fine only in Settings and connection errors.
7. Eastern times say **ET**. Ages read `3 min ago`, `2 hr ago`. No seconds on dates.
8. A modeled number gets one footnote, in plain sentences.

## Missing required credit

DESIGN.md line 430 requires "Timing data from public NASCAR feeds; unofficial" wherever this is
published. It is only in the README's wording; no web or iOS screen shows it. Add it once at the
foot of the web NASCAR pages and once in iOS Settings.

## Terms: pick one

| Thing | Now | Use |
|---|---|---|
| Old data | "Out of date" (web), "Offline or stale" (iOS), "Not updated" (iOS), "Last standings" | Out of date |
| Saved car | "Favorite(s)" (web, also DESIGN.md 231), "Pin / Pinned" (iOS) | Pin / Pinned cars |
| Session over | "Final" (NASCAR), "Finished" (IMSA web, iOS driver page) | Final |
| Current stint | "This stint" (web), "Current stint" (iOS) | This stint |
| Time behind the wheel | "In car", "Driver in car", "Time in car" | In car |
| Driver swaps | "Driver changes seen" (web), "Driver changes" (iOS) | Driver changes seen |
| Section name | "Stints" (web), "Pit and stints" (iOS) | Stints |
| Unnamed driver | "Not reported" (web), "Driver not named" (iOS) | Driver not named |
| Time remaining | "left" (web), "Remaining" (iOS) | Left |
| Stage end flag | "End of stage" (web), "Stage complete" (iOS) | End of stage |
| Pit columns | "Since pit", "10-lap avg" / "Laps since pit", "10-lap average" | Short forms in tables, long forms fine on the iOS driver page |

## Web: NASCAR

| File:line | Current | Proposed |
|---|---|---|
| `src/app/RaceHeader.tsx:26`, `NoLive.tsx:22` | "Timing data unavailable" / "Timing data is unavailable right now." | "Timing unavailable" (both) |
| `src/app/RaceHeader.tsx:55` | tooltip "This race is over; shown until Monday 00:00 ET" | delete |
| `src/app/RaceHeader.tsx:58` | tooltip "Can't reach the live feed; data may be out of date" | "Updates stopped. Data may be out of date." |
| `src/app/RaceHeader.tsx:58` | tooltip "Live feed connected" | delete |
| `src/app/UpcomingHeader.tsx:51` | tooltip "Not running yet" on an "Upcoming" chip | delete |
| `src/app/LapBar.tsx:25` | tooltip "Lap N: yellow" (raw flag id) | "Lap N: Caution" (use the flag names) |
| `src/app/OverviewTab.tsx:78` | tooltip "Modeled, see note below" | "Estimate" |
| `src/app/ChaseTab.tsx:39` | "Click a driver to show them on the chart" | "Select a driver to chart" |
| `src/app/ChaseTab.tsx:255` | "Points after each race. Start is the reset when the Chase began." | "Start is the points reset for the Chase." |
| `src/app/CompareTab.tsx:252` | "Green-flag laps only: pit, restart and other slow laps (7% off the car's median) are hidden. Shaded bands are cautions." | "Pit, restart and laps 7% off the car's median are hidden. Shaded bands are cautions." |

## Web: IMSA

| File:line | Current | Proposed |
|---|---|---|
| `src/app/ImsaDashboard.tsx:173` | "Live timing is temporarily unavailable." | "Live timing unavailable." |
| `src/app/ImsaDashboard.tsx:46`, `:478` | "EST" / "PDT" (`timeZoneName: 'short'`) | "ET" / "PT" (`'shortGeneric'`) |
| `src/app/ImsaDashboard.tsx:199` | "Recorded timing · 1/31/2026, 1:40:00 PM" (device format, no zone) | "Recorded timing · Jan 31, 1:40 PM ET" |
| `src/app/ImsaDashboard.tsx:408` | "Full session schedule TBA" | "More sessions TBA" |
| `src/app/ImsaDashboard.tsx:432` | "Official IMSA calendar · Verified December 23, 2026" | "Official IMSA calendar · checked Dec 23, 2026" |
| `src/app/ImsaStints.tsx:51` | stint and next-stop times in the device's zone, unlabelled | same zone rule as the schedule, labelled |
| `src/app/ImsaStints.tsx:94-96` | "This stint", "Driver in car", "Driver changes seen" | "In car" for the second; others stay |
| `src/app/ImsaStints.tsx:97` | "Next stop (estimate)" with no footnote (iOS has one) | add "From this car's last N stints." |
| `src/app/ImsaStints.tsx:102` | "“+” means at least that long: the server didn’t see it start." | "“+” means at least that long. The start wasn’t seen." |
| `src/app/ImsaLive.tsx:186` | "In car is since the driver was seen to get in. “+” means at least that long: the start wasn’t seen." | "“+” means at least that long. The start wasn’t seen." |
| `src/app/ImsaTimeline.tsx:105-106` | "Numbers are stints; narrow breaks are between stints. Hatched is not known; pieces of unknown length are not to scale." | "Numbers are stints. Hatched: length not known, not to scale." |

## Shared card text (web, some also reaches iOS)

| File:line | Current | Proposed |
|---|---|---|
| `src/cards/overview.model.ts:107` | "Est. fuel is modeled; NASCAR publishes no fuel data (see the Fuel tab)." | "Est. fuel is an estimate. See the Fuel tab." |
| `src/cards/overview.model.ts:161` | "Laps run before the dashboard joined the session have no times." | "Laps run before recording started have no times." |
| `src/cards/tabs.model.ts:183-184` | two footnotes: "Modeled, not measured: NASCAR publishes no fuel data. Assumes…" + "Laps left and Reaches assume green from here; cautions stretch fuel further." | one: "Estimate; NASCAR publishes no fuel data. Assumes full tanks at each stop, caution laps at 35%, N green laps a tank (longest run so far) and green from here." (keep the numbers from the constants) |
| `src/cards/tabs.model.ts:169` | "Short 1 laps" | "Short 1 lap" |
| `src/cards/tabs.model.ts:249` | "Each car's fastest lap. NASCAR publishes no speed-trap data, so this isn't top speed." | "Average speed on each car's fastest lap, not top speed." |
| `src/cards/penalties.model.ts:113` | "Read from NASCAR's race notes. Where a note doesn't say, the punishment is the standard one: pass-through under green, tail of the field under caution." | "From NASCAR's race notes. If a note names no punishment, the standard one is shown: pass-through under green, tail of the field under caution." |
| `src/cards/chaseSeason.model.ts:111` | "The Chase starts at X on Sep 6: 10 races." | "The Chase is 10 races, starting Sep 6 at X." |
| `src/cards/chaseSeason.model.ts:209` | "Standings if the race ended now; ± is the move from where they started it." | "If the race ended now. ± is the move since the start." |
| `src/cards/qualifying.model.ts:111` | "Live: best lap so far for each car, refreshed as laps complete." | "Best lap so far for each car." |
| `src/cards/qualifying.model.ts:112` | "Qualifying didn’t run; NASCAR set the starting lineup by the rulebook." (chip already says "Set by the rulebook") | "Qualifying didn’t run." |
| `src/data/nascar/replay.ts:54` | "Tire falloff: 0.0Ns per lap of tire age (fit across the field)" | "Tire falloff (estimate): 0.0Ns per lap, field-wide." |
| `server/routes/weekend.ts:68` | "NASCAR schedule feed" (link label on iOS) | "NASCAR TV schedule" |

## iOS: shell, Settings, saving

| File:line (`ios/TelemetryDash/`) | Current | Proposed |
|---|---|---|
| `TelemetryDashApp.swift:704` | "TelemetryDash server" | keep |
| `TelemetryDashApp.swift:712` | "Test connection" | "Connect" (it saves and connects) |
| `TelemetryDashApp.swift:723` | "Open official player" | "Open IMSA Radio", or delete (see streamlining) |
| `RaceScreens.swift:125`, `WeakSignal.swift:236` | section heading "Offline" (reads as "you are offline") | "For no signal" |
| `RaceScreens.swift:127` | "Add your server in Settings to save this weekend's car art and guide." | "Add your server in Settings to save for no signal." |
| `TelemetryDashApp.swift:385`, `:439` | "Save stopped. Any earlier copy is unchanged." | "Save stopped. Earlier copy kept." |
| `TelemetryDashApp.swift:434` | "The server has no spotter guide to save yet." | "No spotter guide to save yet." |
| `WeakSignal.swift:49` | "The server lists no upcoming race right now." | "No upcoming race listed." |
| `WeakSignal.swift:96` | "The server sent something this app can't read." | keep |
| `WeakSignal.swift:221` | "X built into the app, not yet updated from your server" | "X built into the app, not updated yet" |

## iOS: IMSA

| File:line | Current | Proposed |
|---|---|---|
| `RaceScreens.swift:81` | "Session times are not published yet." | "Session times TBA" (matches web) |
| `RaceScreens.swift:107` | heading "Coverage" | "Where to watch" (same name as NASCAR) |
| `RaceScreens.swift:166` | "EST" | "ET" (generic zone name) |
| `RaceScreens.swift:185` | "The entry list and spotter guide are pending." | "No entry list or spotter guide yet." |
| `RaceScreens.swift:245` | "Spotter guide pending" | "No spotter guide yet" |
| `RaceScreens.swift:444`, `NascarTimingScreen.swift:64` | band "Offline or stale" | "Out of date" |
| `RaceScreens.swift:446` | "Last update" / "Remaining" | "Last update" / "Left" |
| `RaceComponents.swift:344` | "Offline or stale · last Jan 30, 2027 at 17:33:52" | "Out of date · updated Jan 30, 17:33" |
| `Stints.swift:66` | "at least N" | "At least N" |
| `Stints.swift:129` | "Pit and stints" | "Stints" |
| `Stints.swift:140` | "+ means at least: the start wasn't seen." | "“+” means at least that long. The start wasn't seen." |
| `Stints.swift:169-171` | "Current stint", "Time in car", "Driver changes" | "This stint", "In car", "Driver changes seen" |
| `CarPages.swift:136` | "No car behind in class" (web: "No car behind") | "No car behind" |
| `CarPages.swift:133` | "No car ahead in class" (web: "Leads the class") | "Leads the class" |
| `CarPages.swift:288` | "Hatched: length not known, so its width doesn't show time." | "Hatched: length not known, not to scale." |

## iOS: NASCAR and weather

| File:line | Current | Proposed |
|---|---|---|
| `NascarScreens.swift:19` | "No schedule" + "No upcoming race on the schedule yet." | when that is the reason: title "No upcoming race", no description (keep the description for connection errors) |
| `NascarTimingScreen.swift:81` | band "Not updated" | "Out of date" |
| `NascarTimingScreen.swift:260` | "Finished" | "Final position" |
| `WeakSignal.swift:203` | "Not updated · timing from Dec 25, 2026 at 00:05" | "Out of date · updated Dec 25, 00:05" |
| `ConditionsScreens.swift:54` | "Track weather isn't available yet." / "Where to watch isn't available yet." | "No weather yet" / "No coverage listed yet" |
| `ConditionsScreens.swift:93` + `:101` | "Forecast conditions, not current" and, below, an "Out of date" label | heading "Out of date forecast"; delete the label at `:101`; keep the age |
| `ConditionsScreens.swift:244` | "Radar needs a signal." | keep |
| `src/data/weather.ts:131` | "Current conditions at the track, not a race weekend forecast." | "Not a race weekend forecast." |

## Streamlining: safe to do

- **One stale line per spot.** iOS NASCAR results and schedule show the problem label and then the
  age note for the same failure (`NascarTimingScreen.swift:84` + `:87`, `NascarScreens.swift:83` + `:85`,
  plus the "Not updated" band). Merge into one line: reason plus age.
- **Web IMSA schedule** prints race TV channels twice: under each session (`ImsaDashboard.tsx:404`)
  and again in the broadcast list (`:410-415`). Show the list only for events with no session rows.
- **Web IMSA timing** links Al Kamel twice (`ImsaDashboard.tsx:180` and `:275`). Drop `:180` while
  the radio bar is showing.
- **iOS off-season NASCAR schedule** stacks "No schedule", two "isn't available yet" lines and a Save
  button with nothing to save. Show the empty state and standings only.
- **iOS IMSA timing with no session** still shows class filters over no cars. Hide them.
- Delete the tooltips marked "delete" above.

## Streamlining: owner's call

1. **Remove iOS demo mode.** With no server, the app shows made-up timing ("Daytona · Race demo",
   "Updated 5s ago", "Demo timing for N of M cars", a "Simulated connection" switch in Settings;
   `RaceScreens.swift:274-295`, `:400`, `:457-465`, `:499`, `TelemetryDashApp.swift:717-721`).
   Recommended: replace with "Add your server in Settings", as NASCAR already does. It breaks the
   "live data only" rule.
2. **Built-in 2026 Daytona and Sebring data** when no server is set (`WeekendFixtures.swift`).
   Removing it leaves a blank first launch.
3. **Fresh "updated" lines.** The IMSA schedule screen shows three "updated Dec 24, 2026 at 22:07"
   lines. Recommended: show ages only when a read failed or the data is old.
4. **"At last update" on every heading** of a stale IMSA car page (class battle, stints, bar, next
   stop). Recommended: keep the top band and "around 18:00, from the last update"; drop the heading
   suffixes. Listed here because these are staleness markers.
5. **IMSA Radio section in iOS Settings** duplicates the "Official player" link beside the radio.
6. **iOS schedule "Coverage" section** repeats the TV line already on each session.
