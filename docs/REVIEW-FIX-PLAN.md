# Stage 1 code review: fix plan (December 25, 2026, requested by the owner)

Six findings from the review of `f94c139..33fd356`. Each is reproduced with a failing test before
it is fixed; one that doesn't reproduce is recorded, not "fixed". No new dependency. No push.

| # | What the owner would see | Fix | Done when |
| --- | --- | --- | --- |
| 1 | A practice or qualifying Lock Screen activity stays frozen for hours after it ends (`Surfaces.swift`) | A finished snapshot also ends an activity of the same server and series that it replaces. Another series' or server's running race, and newer timing, are never ended by it | Practice then results ends the activity; NASCAR results don't end a running IMSA race; last week's results don't end this race during a feed dropout |
| 2 | An old widget says "Last seen" with the red flag's time over much older places (`RaceSnapshot.swift`) | When old and `positionsFrom` is set, state the places' time too | Widget and activity text show both times |
| 3 | A red flag alert not yet delivered is lost after a brief green flicker (`server/alerts.ts`) | Keep an undelivered red through a flicker no longer than the repeat guard; send nothing while the flag isn't red; drop it after that | Red, send fails, green 30 s, red: one alert arrives. A real green drops it |
| 4 | Flag history lists a green or red after the finish (`imsaLive.ts`, `imsaRecordings.ts`) | Feed the flag history the same flag the board shows (after the finish keeper). A mistaken checkered that is released resumes the history | Live and after restart, no flag period after the finish |
| 5 | Just after a server restart, flag history and car pages say nothing is running (`routes/`) | Every route that reads live IMSA state waits for `imsaLive.ready()` | Each route answers from the recording on a fresh collector |
| 6 | The same red could ring every minute on a poor server connection (`server/alerts.ts`) | A timed-out send may have arrived: after 3 timeouts, slow to one try every 5 minutes (changed after review: stopping could lose a red). Refused or failed requests keep retrying each minute | Always-timeout: slows, and delivers on recovery. Always-refused: keeps retrying, then delivers once |

After building: `npm test`, `npm run build`, iPhone tests, independent Opus review of this work and
of the earlier cleanup commit `33fd356`, restart the Mac server, install on the phone.
