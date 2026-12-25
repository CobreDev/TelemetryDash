// Championship standings: NASCAR's as they run during a points race, else after the last one;
// IMSA's as last published.
import type { Hono } from 'hono';
import { nascarStandings } from '../../src/cards/standings.model';
import { easternToEpoch } from '../../src/data/nascar/feed';
import { raceIsOver, raceLength, runningOrder, seriesOf } from '../bundle';
import { imsaStandings } from '../sources/imsaStandings';
import { liveBundle, livePointsState, seenFinish } from '../sources/nascarLive';
import { finishedRaces, raceById, racePoints } from '../sources/nascarReplay';

/** Exhibitions pay no points and a race's file can be missing, so a few races back is far enough. */
const RACES_BACK = 6;
/** The schedule's lookup counts a race as finished this long after its start. */
const SCHEDULE_WAITS_MS = 5 * 3600_000;

export function standingsRoutes(api: Hono) {
  api.get('/series/weathertech/standings', async (c) => {
    try {
      return c.json(await imsaStandings());
    } catch (e) {
      return c.json({ error: (e as Error).message }, 503);
    }
  });

  api.get('/series/:id/standings', async (c) => {
    const s = seriesOf(c);
    if (!s) return c.json({ error: 'unknown series' }, 404);
    try {
      const b = await liveBundle(s.profile.id);
      /** Why the last race's standings show while a newer race is on or just over. */
      let missing: string | undefined;
      if (b?.isRace && (b.race.race_type_id ?? 1) === 1 && b.atLap > 0) {
        if (b.over || b.atLap >= raceLength(b)) {
          // The finish has been seen, so don't wait the 5 hours the schedule's lookup does.
          const published = await racePoints(s.feedSeries, b.race);
          if (published?.length) return c.json(nascarStandings({ profile: s.profile, race: b.race, points: published }));
          missing = 'This race’s final points aren’t in yet.';
        } else {
          const feed = livePointsState();
          if (feed === 'reading' && b.livePoints?.length)
            return c.json(nascarStandings({ profile: s.profile, race: b.race, points: b.livePoints, running: runningOrder(b) }));
          if (feed === 'stalled') missing = 'The running race’s points can’t be read right now.';
        }
      }
      // A finish seen earlier, even if another series has had the feed since.
      const seen = seenFinish(s.feedSeries);
      const race = seen && (await raceById(s.feedSeries, seen.raceId));
      if (race && (race.race_type_id ?? 1) === 1 && Date.now() < easternToEpoch(race.race_date) + SCHEDULE_WAITS_MS) {
        const points = (await racePoints(s.feedSeries, race)) ?? seen!.points;
        return c.json(nascarStandings({ profile: s.profile, race, points }));
      }
      for (const race of await finishedRaces(s.feedSeries, RACES_BACK, new Date(), raceIsOver)) {
        if ((race.race_type_id ?? 1) !== 1) continue;
        const points = await racePoints(s.feedSeries, race);
        if (!points?.length) continue;
        const view = nascarStandings({ profile: s.profile, race, points });
        if (missing) view.notes = [missing, ...view.notes];
        return c.json(view);
      }
      return c.json({ error: 'no points published' }, 503);
    } catch (e) {
      return c.json({ error: `standings unavailable: ${(e as Error).message}` }, 503);
    }
  });
}
