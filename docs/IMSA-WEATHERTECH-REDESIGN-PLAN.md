# IMSA WeatherTech dashboard redesign

Build a phone-first race dashboard in TelemetryDash for the full 2027 WeatherTech season. Give Timing, Cars, and Schedule their own tabs, keep IMSA Radio within reach, and use the 2026 Rolex 24 archive and recorded sessions to verify the experience.

## 1. Build the calendar from IMSA publications

**GPT‑6.2 Sol Medium**

- Use IMSA’s current WeatherTech calendar for the fan-facing weekend dates. Give each event a stable ID, season, track, local time zone, and official link. Include the Roar as a test and filter the calendar to WeatherTech. Mid-Ohio in the mockup belongs to Michelin Pilot Challenge. [IMSA 2027 season calendar](https://www.imsa.com/2027/schedule)
- Use IMSA’s event pages and dated competitor documents for WeatherTech session times, entry lists, and links to published guides. Prefer a newer official schedule or bulletin when it explicitly changes a date or time. Keep weekend ranges and individual session times distinct. For example, IMSA’s fan schedule lists Sebring on March 17–20 and its competitor overview extends through March 21. Show March 17–20 in the fan calendar. When a session time is missing or the official event page says “Coming Soon,” display “Time TBA.” Mark provisional schedules and show confirmed times in the track’s time zone. [IMSA event information](https://www.imsa.com/competitors/2027-imsa-weathertech-sportscar-championship-event-information/), [IMSA Sebring schedule](https://www.imsa.com/events/2027-sebring-international-raceway?series=weathertech&tab=schedule)
- Seed a checked-in calendar that works when IMSA’s site is unavailable. Store the source link and last-verified date with the data. Update it when IMSA posts a revision and recheck it before release and ahead of race weekends. Show the last verified dates and link to IMSA for updates. In the current calendar, the Roar is January 22–24, the Rolex 24 weekend is January 27–31, and Road America is August 5–8. [IMSA 2027 season calendar](https://www.imsa.com/2027/schedule)
- Use event-specific at-track FM listings from IMSA or the venue. IMSA Radio currently lists 107.9 FM at Daytona and 100.9 FM at Sebring. Keep the stream and the official player link available for events without a published track frequency. [IMSA Radio](https://www.imsa.com/imsa-radio)

## 2. Make timing, guides, and results event-aware

**GPT‑6.2 Sol Medium**

- Use the existing timing feed for session status and standings and keep optional Al Kamel enrichment. Match the live session to the calendar by series, event name or known alias, and date. Keep the Roar and Rolex 24 distinct even though they share a venue. If a WeatherTech session can’t be matched confidently, show its feed name and timing without attaching a calendar event’s guide, entry list, or frequency.
- Use the selected event’s published entry list and installed guide where available. Search by number, team, or driver when the event data supports it. Prefer the current event’s livery. Use an older picture only when the vehicle and entrant match, and show the event and year it came from. If only the car number matches, show the current car details and a guide link when available. Continue serving installed artwork from the mounted data folder.
- Put the 2026 Daytona archive under **Past** and preserve its checkpoints, practice, qualifying, and car reports. For other events, show the latest usable result from a recorded race session and label it “Recorded timing.” Read existing recordings without rewriting them and use the last complete snapshot if a file ends mid-write. Provide an IMSA results link whether or not a race was captured locally. [IMSA WeatherTech results](https://www.imsa.com/weathertech/results/)

## 3. Build the three-tab layout

**Claude Sonnet Medium for visual design. GPT‑6.2 Sol Medium for implementation.**

- **Timing** opens to the current event when WeatherTech is on track. Use a compact event header with session, flag, time remaining, and update status. On phones, show class filter buttons, compact standings rows, and a short section for favorites. Tapping a row opens the car’s details. On desktop, keep the full timing table and optional sectors. When idle, show the next event and its weekend dates. Start a race countdown once IMSA publishes a race start time.
- **Cars** brings together search, the selected event’s entry list, livery viewer, and car details. Use the same detail view from timing and search, with a clear way back to the previous view.
- **Schedule** shows the next event first, then upcoming WeatherTech weekends and past races. Show sessions below their weekend when IMSA publishes them. Link each event to its IMSA schedule and any available results.
- Use an IMSA-inspired black and red header and class-colored number plates with text labels. Keep the IMSA Radio player mounted in a compact bottom bar so it keeps playing across tabs and car details. Account for the phone’s bottom safe area and keep the last row clear of the player. Scope the theme to the IMSA view.

## 4. Verify and review

**GPT‑6.2 Sol Medium for build and tests. GPT‑6.1 Terra Low for visual review when requested. Claude Opus High for independent pre-push review.**

- Run `npm run build` and `npm test`. Add focused coverage for event matching, support-race exclusion, track-local dates, guide fallback, and interrupted recordings.
- Rehearse Daytona and a non-Daytona event such as Sebring or Road Atlanta. Check the three tabs at phone and desktop widths, including the narrow timing view, favorite cars, radio playback across tabs, and the path back to NASCAR. Check an event with no guide, a weekend with unpublished session times, and a stale timing feed.
- Confirm feed names, timing updates, and interruptions during a real WeatherTech session when available. Document any live verification still pending. Build on a new local branch, then complete independent review before requesting push approval.

## Updating event data

- Update the [calendar](../src/data/imsa/calendar.ts) and its verification date when IMSA revises a date or publishes session times. The Roar and Rolex 24 entry lists use the December 9 pre-event publications linked from each event.
- Keep installed guides under `DATA_DIR/imsa/guides/<guide-id>/`. The directory name can match the calendar event ID, or `guide.json` can specify an `eventId` when the directory already has another name. Optional `entries` in the guide manifest provide car number, class, team, vehicle, and drivers for search and livery matching. An optional `sourceUrl` links to the published guide. For IMSA entry lists already included by the app, update the bundled roster from IMSA when it issues a revision.
