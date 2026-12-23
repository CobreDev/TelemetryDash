# IMSA WeatherTech in TelemetryDash

## First release

Add IMSA WeatherTech to the dashboard’s existing series navigation. Use the 2026 Rolex 24 at Daytona to build and verify the experience while live timing is unavailable. Show the WeatherTech weekend schedule and the archived race classification. Include qualifying and practice results where usable archive files are available. The existing `/api/v1` service will also supply the event, timing, and entry data to the future iOS app.

## 1. Verify the Daytona sources

**GPT‑6.2 Sol Medium**

- Locate the final and class classifications, entry list, schedule, stint reports, and available timing checkpoints. Check which files are machine-readable and record the origin and revision of each imported report.
- Compare the IMSA and Al Kamel live displays and document supported feed access. Confirm which fields can be obtained and used by TelemetryDash. Check actual update frequency and reconnect behavior when a WeatherTech session is live.
- Verify the official IMSA Radio playback options. Identify event-specific livery artwork we can display in TelemetryDash and keep a link to the published spotter guide for every entry.

Use the [IMSA Daytona results](https://www.imsa.com/weathertech/results?event_id=322&season_id=2026), [Al Kamel timing](https://livetiming.alkamelsystems.com/IMSA), [IMSA Radio](https://www.imsa.com/imsa-radio), and the [2026 Rolex 24 spotter guide coverage](https://www.dailysportscar.com/2026/01/24/andy-blackmore-spotters-guide-2026-imsa-liveries.html) as starting points.

## 2. Build the archived timing page

**GPT‑6.2 Sol Medium**

- Use the existing sanctioning-body selector and series styling to open the WeatherTech page. Register IMSA API routes alongside the existing race routes. The NASCAR timing and pace views are backed by NASCAR-specific feeds, so the IMSA page should load its own session and timing data.
- Load the 2026 weekend schedule and a reproducible snapshot of the race results. Model competitions by event and session, and join timings and liveries through the event entry. Keep car numbers as text so numbers such as `023` retain their leading zero.
- Show overall and in-class positions, gap to the class leader, laps completed, and available lap times. Filter by GTP, LMP2, GTD PRO, and GTD. Clearly label final results and any selectable archived checkpoints. Only show a current driver or sector split when that specific snapshot supports it.
- Cross-check final positions, laps, and gaps against the official overall and class classifications. Add driver stints and available sector or pit detail from Al Kamel for the matching entry and session. Give both timing sources direct links on the page.

## 3. Add the spotter guide and radio

**GPT‑6.2 Sol Medium**

- Search the race entries by car number, team, or driver. Selecting a result or timing row opens the same car detail with class, model, driver lineup, and the event livery. Use cleared artwork where available. For the remaining entries, show their details and link to the original guide.
- Keep IMSA Radio accessible while browsing timing and car details. If the official stream works in the dashboard, add click-to-play controls and test them on desktop and mobile Safari. Provide a direct link to the official player and show the at-track frequency when IMSA publishes one for the event. Clearly associate any broadcast or replay with its own session.

## 4. Connect live timing and verify the release

**GPT‑6.2 Sol Medium for implementation and checks. Claude Sonnet Medium for independent pre-push review.**

- Feed live and archive data into the same IMSA timing view. Select one source for live ordering and gaps. Supplement it with fields from the other source only when the session, entry, and data age match. Keep the last good snapshot visible with its timestamp if updates stop. Show the source links when direct timing is unavailable.
- Run `npm run build` and `npm test`. Cover class gaps in seconds and laps, leading-zero entry numbers, driver changes, stale timing, and sessions with missing fields. Compare Daytona’s final table with official results and check switching between IMSA and all three NASCAR series.
- Check the deployed build at phone and desktop widths. Search for a car, open it from timing, confirm its livery or guide link, and try the radio controls. Verify refresh, interruption recovery, and session transitions during a live WeatherTech session. Until then, report live verification as pending.
- Send the complete diff and check results for independent review before requesting push approval.
