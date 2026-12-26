# TelemetryDash

A live race dashboard for NASCAR (Cup, O'Reilly Auto Parts, Craftsman Truck) and the IMSA
WeatherTech Championship. NASCAR: running order, pace, pit stops, strategy, fuel, lap-time
comparisons, race control, penalties and the Chase. IMSA: class timing, pit stops and driver stints,
standings, spotter guides and the radio. Both: calendar, weather, battles, replays, phone alerts and
an iPhone app. The server is one Docker container that serves the web UI (desktop and phone) and a
JSON API at `/api/v1`.

Timing comes from NASCAR's and IMSA's public feeds and is unofficial. How it looks and what each
number means is in [docs/DESIGN.md](docs/DESIGN.md).

## Develop

```bash
npm install
npm run dev:api   # API on :8787
npm run dev:web   # UI on :5173, proxying /api
npm test
```

| Path | What's there |
| --- | --- |
| `src/app` | The dashboard (React) |
| `src/cards` | View models: display-ready data shared by the UI and the API |
| `src/data` | NASCAR feed types, the live recorder, running order, pace, fuel and points |
| `src/format`, `src/tokens`, `src/series` | Number formats, design tokens, series profiles |
| `server` | The API (Hono): `routes/`, data selection in `bundle.ts`, NASCAR and IMSA access in `sources/` |
| `ios` | The iPhone app and its widgets (SwiftUI). Build and test commands are in `AGENTS.md` |

## iPhone app

Open `ios/TelemetryDash.xcodeproj` in Xcode, install on your phone, then enter the server's address
in the app's Settings. It needs iOS 27. Away from home the phone has to be able to reach the server,
for example over Tailscale.

## Phone alerts

The server sends alerts through the free [ntfy](https://ntfy.sh) app, so they arrive with this app
closed: red and green flags, and pit stops and class lead changes for pinned cars. Turn them on in
the iPhone app's Settings, then subscribe to the topic it shows in ntfy. Anyone who knows the topic
can read the alerts, so keep it private.

## Run on Unraid

Every push to `main` builds a `linux/amd64` image with GitHub Actions (tests run in the build) and
publishes it as `ghcr.io/cobredev/telemetrydash:latest` and `:sha-<commit>`. The image is public.

1. Copy `unraid/telemetrydash.xml` to
   `/boot/config/plugins/dockerMan/templates-user/my-telemetrydash.xml`, then Docker > **Add
   Container** > Template: **telemetrydash** > Apply. It maps `/data` to
   `/mnt/user/appdata/telemetrydash` and runs as `99:100`.
2. Open `http://<server>:8099`.

**Updating:** Docker > **Check for Updates** > **Apply update**, or schedule it with the Auto Update
Applications plugin outside race hours. A restart mid-race is safe: the session is saved to `/data`
and missed laps are filled in from NASCAR's official lap times. To roll back, set the Repository to
`ghcr.io/cobredev/telemetrydash:sha-<commit>`.

### Files to copy in by hand

The spotter guides, car pictures and venue maps aren't ours, so they are in neither git nor the
image. A new install has none until you copy them from the computer that has them. First stop the
container (Docker > **telemetrydash** > **Stop**): a running server can write over the copied alert
settings. Then, with SSH turned on in Unraid (replace `tower` with your server's name), from this
repository:

```bash
ssh root@tower mkdir -p /mnt/user/appdata/telemetrydash/imsa
scp -r data/imsa/guides data/imsa/maps root@tower:/mnt/user/appdata/telemetrydash/imsa/
scp data/alerts.json root@tower:/mnt/user/appdata/telemetrydash/
ssh root@tower chown -R 99:100 /mnt/user/appdata/telemetrydash
```

`alerts.json` holds the ntfy topic and your alert choices, so the phone's ntfy subscription keeps
working. Run only one server with a topic, or every alert arrives twice: stop the old one. Then
start the container, open the iPhone app against this server, check that a guide and a venue map
load, and tap **Send test alert** in Settings.

`/api/v1/health` answers 503, and Unraid shows the container as unhealthy, when it can't write to
`/data`. The `chown` line above fixes an ownership problem; a full disk needs space freed.

To build the image yourself instead:

```bash
docker buildx build --platform linux/amd64 -t telemetrydash:latest --load .
```

## Data

Live data only. The server follows NASCAR's and IMSA's live feeds during sessions, records them
and keeps the session on disk. A finished race stays up from NASCAR's official files until Monday;
between races, series views show the next race, the last results and Chase standings.

When nothing is live for a NASCAR series, timing endpoints answer `409` with
`{ error: "no-live-session", live, next }`. IMSA's `/live` answers `{ live: null }`.

## API

NASCAR series endpoints are under `/api/v1/series/:id` (`cup`, `oreilly`, `craftsman`) and return
display-ready strings, so every client shows the same numbers. IMSA's are under
`/api/v1/series/weathertech`.

| Route | Returns |
| --- | --- |
| `GET /api/v1/health` | 200, or 503 when the data folder can't be written to |
| `GET /api/v1/live` | What's live (series, session, lap, flag) and when its data last changed |
| `GET /api/v1/home` | The series to open to |
| `GET`/`PUT /api/v1/alerts` · `POST /alerts/test` | Alert settings and a test alert |
| `GET /api/v1/battles` | The closest fights on track now |
| `GET /api/v1/series/:id/replays` · `/replays/:raceId` | Finished races, and one lap by lap (also `weathertech`) |
| `GET /api/v1/drivers` · `/drivers/follow?ids=` | Drivers to follow, and where the followed ones stand |
| `GET /api/v1/calendar` | Every published race of the season, NASCAR and IMSA (`?series=cup,weathertech`) |
| `GET /api/v1/calendar.ics` | The same as a calendar file (`?series=`, or `?event={id}` for one) |
| `GET /api/v1/series` · `/series/:id` | Series profiles |
| `/cards/pace-rankings` | Header data and pace rankings (`?limit=10` for a top 10) |
| `/overview` | Running order, or best-lap timing in practice and qualifying |
| `/chase` | Chase standings as they run |
| `/chase/season` | The whole Chase: standings, results in every Chase race, points by race |
| `/chase/standings` | Chase standings after the last race |
| `/race-control` · `/penalties` | Race notes and flag changes; penalties read from the notes |
| `/pit-road` · `/strategy` · `/fuel` · `/laps` · `/top-speed` | The data tabs |
| `/cautions` | Who each caution helped and caught out, newest first |
| `/rankings` | Restart rankings for the race |
| `/projection` | An estimate of where each running car finishes, or why there isn't one |
| `/upcoming` · `/schedule` · `/qualifying` · `/results` | The next race, its sessions, qualifying, the last results |
| `/car-badges/:number.png` | Team number art (a cached copy of NASCAR's) |
| `/preview` · `/recap` · `/weather` · `/watch` · `/standings` | Race preview and recap, track weather, where to watch, championship table (also `weathertech`) |

IMSA only, under `/api/v1/series/weathertech`:

| Route | Returns |
| --- | --- |
| `/events` | The season: events, sessions and entry lists |
| `/live` · `/live/cars/:number` | Class timing, and one car's stint history |
| `/flags` | Flag periods the server has seen this session |
| `/recordings` · `/recordings/:id` | Races this server recorded |
| `/weekend` · `/race-report/:number` | The 2026 Rolex 24 archive and each car's report |
| `/maps` · `/guides` | Venue maps and spotter guides copied in by hand |
