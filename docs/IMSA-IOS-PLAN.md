# TelemetryDash for iPhone

Build a native SwiftUI app in this repository alongside the web dashboard. Use the existing TelemetryDash server for WeatherTech timing, official event information, and installed guides. Keeping the app and API in one repository lets us verify both against the same race data. Aim for a private install on the user’s iPhone. Scope the first version to IMSA WeatherTech across the season, with the 2026 Rolex 24 as a known test event.

## What the first version should do

- **Timing.** Open to the current session or the next event. Pin favorite cars, filter by class, and tap a row for the driver, class position, gap, and available lap and sector times. Show the flag, time remaining, and how old the standings are. Keep car numbers as text so `04` and `4` stay distinct.
- **Cars.** Search by number, team, or driver. Show a car’s livery, lineup, and source guide. Display the event and year on any matched older livery. Let the user find a car quickly with one hand.
- **Schedule.** Show weekend dates and session times in the track’s time zone. Include IMSA’s source links, mark provisional schedules, and show “Time TBA” when the organizer has published only a date. Add one **Save weekend** action to download the available schedule, entries, car pictures, and guide PDF.
- **Radio.** Keep play and pause within reach while switching tabs, and provide playback controls on the Lock Screen. Show trackside FM when officially published. When the stream is unavailable, show the link to IMSA Radio. [Apple media playback](https://developer.apple.com/documentation/avfoundation/configuring-your-app-for-media-playback), [IMSA Radio](https://www.imsa.com/imsa-radio)

## 1. Design the trackside flow

**Claude Sonnet Medium**

- Show a phone-width HTML mockup of race timing, a car detail, and a saved weekend. Use the web dashboard’s IMSA palette, recognizable class markers, and readable timing numbers. Keep the tab bar and back navigation native. Put settings behind a toolbar control and radio above the tab bar when playing.
- Design the same screens for bright daylight, dark mode, large text, and missing data. Include the state after a lost connection and the state with no guide yet.

## 2. Expose shared event data and connect the iPhone

**GPT‑6.2 Sol Medium**

- Extend the existing `/api/v1/series/weathertech` API with the official event calendar and per-event entries. Use the same source data for the web dashboard and iPhone. Attach a server-matched event ID to live timing when known, and return a downloadable guide manifest with the revision and available files. Keep current API clients working and keep the existing Unraid volume layout. [IMSA season calendar](https://www.imsa.com/2027/schedule), [IMSA event documents](https://www.imsa.com/competitors/2027-imsa-weathertech-sportscar-championship-event-information/)
- Create the SwiftUI project through Xcode with a dedicated `ios/` directory. Start with the user’s iPhone as the target device, use iOS 18 as a proposed minimum, and verify its OS before setting that target. Use Apple frameworks for networking, PDFs, and audio. [Apple device testing](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices)
- Give the user a server address field and a connection test. Use the existing private HTTPS address if it is reachable over cellular, or verify a private VPN hostname before track use. Keep standard certificate validation and add an explanation if iOS asks for local network access. [Apple App Transport Security](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity), [Apple local network privacy](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy)
- Build the first vertical slice with Schedule → Cars → car detail, using Daytona 2026 for a known guide and a non-Daytona event to exercise calendar and missing-guide behavior.

## 3. Make saved weekends reliable

**GPT‑6.2 Sol Medium**

- Save each weekend by event ID and revision, with the download size, available contents, and last saved date. If a guide has yet to appear, make the schedule and roster available on their own and show what was saved.
- Download updates into a temporary location and keep the previous complete download until the replacement is verified. Offer retry and removal. Store downloaded weekends in Application Support and exclude the redownloadable files from backup. Keep favorites and server settings independent of download removal. [Apple file storage guidance](https://developer.apple.com/documentation/foundation/using-the-file-system-effectively)
- Test the primary scenario on the phone. Save a weekend, switch on Airplane Mode, force-quit the app, reopen it, search by car number and driver, and open a livery and PDF. Also interrupt a download and confirm the previous copy remains available.

## 4. Add live timing and background radio

**GPT‑6.2 Sol Medium**

- Refresh timing while the app is active and reconnect immediately on return to the foreground. Use the server’s timestamps to label the last standings if updates stop. Check that favorites, filters, and open car details remain usable through a session change or reconnection.
- Use AVFoundation for radio and configure iOS background playback. Verify start, pause, screen lock, Bluetooth, and interruptions on a real iPhone. The internet stream and new timing updates need a connection. Keep the downloaded guide accessible during a drop. [Apple audio session guidance](https://developer.apple.com/documentation/avfaudio/avaudiosession)

## 5. Verify and install

**GPT‑6.2 Sol Medium for implementation and test fixes. GPT‑6.1 Terra Low for Simulator visual checks. Claude Opus High for independent release review.**

- Run the existing server build and tests for API changes. Test Swift decoding and downloaded data recovery with fixtures that cover leading-zero car numbers, provisional dates, missing guide assets, and stale timing. Record the Xcode build and test commands in the repo instructions once verified.
- Use the Simulator for light and dark appearance, large text, VoiceOver, and Reduce Motion. Install on the real iPhone through Xcode and verify cellular server reachability, airplane-mode reopening, and Lock Screen audio. Use saved or simulated timing for rehearsal. Confirm flag and session transitions during the next real WeatherTech session.
- Keep NASCAR support as a separate follow-on. Reuse the event and timing concepts once the WeatherTech experience has been proven at the track.
