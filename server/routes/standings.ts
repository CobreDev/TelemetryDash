// Championship standings: NASCAR's as they run during a points race, else after the last one;
// IMSA's as last published.
import type { Hono } from 'hono';
import { nascarStandings } from '../../src/cards/standings.model';
import { raceIsOver, raceLength, runningOrder, seriesOf } from '../bundle';
import { imsaStandings } from '../sources/imsaStandings';
import { liveBundle } from '../sources/nascarLive';
import { finishedRaces, racePoints } from '../sources/nascarReplay';

/** Exhibitions pay no points and a race's file can be missing, so a few races back is far enough. */
const RACES_BACK = 6;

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
      if (b?.isRace && (b.race.race_type_id ?? 1) === 1 && b.atLap > 0 && b.atLap < raceLength(b) && b.livePoints?.length)
        return c.json(nascarStandings({ profile: s.profile, race: b.race, points: b.livePoints, running: runningOrder(b) }));
      for (const race of await finishedRaces(s.feedSeries, RACES_BACK, new Date(), raceIsOver)) {
        if ((race.race_type_id ?? 1) !== 1) continue;
        const points = await racePoints(s.feedSeries, race);
        if (points?.length) return c.json(nascarStandings({ profile: s.profile, race, points }));
      }
      return c.json({ error: 'no points published' }, 503);
    } catch (e) {
      return c.json({ error: `standings unavailable: ${(e as Error).message}` }, 503);
    }
  });
}
