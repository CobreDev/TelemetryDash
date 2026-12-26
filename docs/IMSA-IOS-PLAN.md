# TelemetryDash for iPhone

Build a native SwiftUI app under `ios/` in this repository. Reuse the TelemetryDash server on Unraid for WeatherTech data and installed guides. The first release is a private iPhone install for IMSA WeatherTech across the season. Begin with the 2026 Rolex 24 archive and use Sebring to exercise another track. NASCAR is a follow-on after the IMSA experience works at the track.

The [approved iPhone mockup](mockups/IMSA-iPhone.html) is the design reference. Use the native tab bar and back navigation, flat class filters with an underline for the selected class, and guide art with its full rectangular edges visible. Keep car numbers and lap intervals legible in daylight, dark mode, and large text. Use the IMSA palette with native iOS typography and controls.

## Screen outline

| Screen | First release |
| --- | --- |
| **Timing** | Current session or next event. Flag, time remaining, update age, class standings, and pinned cars. Tap a row for the lineup, livery, position, and available timing details. |
| **Cars** | Search the selected weekend by car number, team, or driver. Open the full livery and its published guide. Show the event and year on any livery reused from an older guide. |
| **Schedule** | Season calendar, track-local times, provisional and “Time TBA” states, and official links. Open the weekend’s entries or tap **Save weekend** and see exactly what will be available offline. |
| **Radio** | One player across all screens, with play/pause on the Lock Screen and an official player link. Show event-specific track FM when published. |
| **Settings** | Private server address, **Test connection**, and saved weekend management. |

## 1. Build the native screens with fixtures

**GPT‑6.2 Sol Medium for SwiftUI. GPT‑6.1 Terra Low for Simulator checks.**

- Create the iPhone app and test target in Xcode, with SwiftUI, Swift Concurrency, and observable view state. Verify the target iPhone’s software version before setting the proposed iOS 18 minimum. Set the signing team in Xcode when ready to run on the phone. Use system frameworks for networking, storage, PDFs, and audio. [Apple device testing](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices)
- Implement the approved navigation, search, flat class filters, and shared car detail as the first walkthrough. Use local fixtures for the 2026 Rolex 24, a non-Daytona weekend with unpublished session details, and a live timing session that loses its connection. Include a missing-guide state and a guide with car numbers `04` and `4`.
- Build with the iOS 27.1 SDK or later for iPhone Duo. Use one column on the outer display in portrait, landscape, and tent use, and in narrow Split View on either side. Use two panes on the open inner display in portrait and landscape and keep the panes clear of the hinge in book mode. In tabletop mode, put race information or the selected detail above the hinge and the list and controls below. Keep the current tab, search, filters, and selection across these changes. [Apple iPhone Duo guidance](https://developer.apple.com/iphone-duo/prepare/)
- **Done when** Schedule → Daytona → Cars → a livery works in the Simulator, the non-Daytona weekend shows the correct track and time zone, and light mode, dark mode, large Dynamic Type, VoiceOver, and Reduce Motion have been checked.
- On iPhone Duo, also check both displays and orientations, tent, book and tabletop modes, and Split View on both sides. Fold and unfold with a car open and confirm the selected car and search survive.

## 2. Connect the shared API and set up the phone’s server access

**GPT‑6.2 Sol Medium**

- Serve the existing verified calendar and rosters from TelemetryDash. The website and iPhone should consume the same event IDs and source records. Keep dated IMSA schedule and entry-list links next to the data, with the release status where published. [IMSA season calendar](https://www.imsa.com/2027/schedule), [IMSA event documents](https://www.imsa.com/competitors/2027-imsa-weathertech-sportscar-championship-event-information/)
- Extend the existing API along the lines below. Reuse current timing, recordings, and image/PDF routes. Add fields across existing responses only when compatible, keep the current Unraid data layout, and leave official data absent when IMSA has yet to publish it.

| API under `/api/v1/series/weathertech` | iPhone use |
| --- | --- |
| `GET /events` | Upcoming and past WeatherTech weekends, dates, track time zones, and official source links. |
| `GET /events/:id` | Sessions, entries, radio information, and availability of guide images and PDF. Include a download manifest with an event revision and available asset URLs and sizes. |
| Existing `GET /live` | Current standings, session timestamp, flag and timing values, and an optional server-matched event ID for joining to the correct event roster and guide. Show timing under the feed’s session name when the match is uncertain. |
| Existing `GET /guides/…`, `GET /recordings`, and Daytona archive routes | Fetch installed guide assets and open recorded or archived timing. |

- Add **Test connection** with a clear status for unreachable server, TLS failure, and a compatible server ready to use. Confirm the phone can reach the private HTTPS address over cellular. Use the existing private access route if it works, with normal certificate validation and a local network permission description where applicable. [Apple App Transport Security](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity), [Apple local network privacy](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy)
- **Done when** the app loads Daytona’s real entries and installed art from TelemetryDash, displays Sebring on the same backend, and the phone connects over Wi-Fi and cellular. Server contract tests cover leading-zero numbers, absent assets, and backward compatibility with the web view.

## 3. Save weekends for offline use

**GPT‑6.2 Sol Medium**

- **Save weekend** downloads the event schedule, roster, available livery images, and the guide PDF when installed. Show the size, progress, saved date, and included files. A weekend with a published schedule only can still be saved and will show which files are pending.
- Store downloaded weekends in Application Support by server, event ID, and revision. Verify a replacement in a staging directory before switching to it, so a dropped signal, cancel, or app closure leaves the previous download usable. Add retry and remove actions, keep favorites and the server address independent of downloads, and exclude redownloadable files from backup. [Apple file storage guidance](https://developer.apple.com/documentation/foundation/using-the-file-system-effectively)
- **Done when** a physical iPhone can save a weekend, go into Airplane Mode, fully close and reopen the app, search for a car number and a driver, and open both a livery and PDF. Interrupt an update and repeat the lookup from the previous copy.

## 4. Add live timing and IMSA Radio

**GPT‑6.2 Sol Medium**

- Refresh live timing while the app is active and reconnect on foreground return. Mark old standings with their last update time. Preserve the selected class and favorites when updates arrive, and give clear states for idle, stale, and finished sessions. Keep the last standings visible during a dropped connection.
- Use one AVFoundation player across tabs, with system media controls and background playback. Verify interruptions, Bluetooth, and screen lock on a physical iPhone. Show the published FM fallback where available and the official online player link. The stream and new timing updates need a connection. [Apple audio session guidance](https://developer.apple.com/documentation/avfaudio/avaudiosession), [IMSA Radio](https://www.imsa.com/imsa-radio)
- **Done when** a simulated session can progress from practice to race, lose its connection, and recover with favorite cars still visible. Start IMSA Radio on the actual phone, switch tabs, lock the screen, and confirm playback and play/pause controls.

## 5. Install and verify the first race build

**GPT‑6.2 Sol Medium for integration and fixes. GPT‑6.1 Terra Low for Simulator checks. Claude Opus High for independent release review.**

- Run the TelemetryDash build and tests for server changes. Run the iOS build and focused tests for API decoding, exact car-number search, interrupted downloads, and stale timing. Record the verified Xcode build and test commands in the repo instructions.
- Install on the real iPhone through Xcode and verify the full race-day flow. Save a weekend on Wi-Fi, use it offline, reconnect on cellular, and listen to the radio while browsing. Rehearse with recordings, then confirm flags and session transitions during a real WeatherTech session. Authorization for a server push and the independent review gate apply before publishing any server changes.

**First implementation checkpoint.** The native Schedule → Cars → livery flow on the Simulator, with the two sample weekends and the approved visual treatment. The next checkpoint connects the same screens to Unraid without changing how they work.
