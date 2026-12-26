// Race-day views that the web and the iPhone read the same way: the closest battles now, the next
// race's preview and the last race's recap.
import type { Hono } from 'hono';
import { imsaPreview, imsaRecap, nascarPreview, nascarRecap, nextImsaRace } from '../../src/cards/raceDay.model';
import { BATTLE_WITHIN, imsaBattles, nascarBattles, type BattleBoard, type BattlesView } from '../../src/data/battles';
import { archiveId, calendar } from '../../src/data/imsa/calendar';
import rosters from '../../src/data/imsa/daytona-2027-entries.json';
import type { ImsaEntry, ImsaSnapshot } from '../../src/data/imsa/types';
import { flagFromFeed } from '../../src/data/nascar/feed';
import { parseDriverName } from '../../src/data/nascar/names';
import { buildFinish } from '../../src/data/nascar/overview';
import { trackLocation } from '../../src/data/nascar/tracks';
import { noRace, raceIsOver, raceLength, scheduleDown, seriesOf } from '../bundle';
import timing from '../data/imsa/daytona-timing.json';
import weekend from '../data/imsa/daytona-weekend.json';
import { imsaLive } from '../sources/imsaLive';
import { recordedRaces } from '../sources/imsaRecordings';
import { liveBundle, liveStatus } from '../sources/nascarLive';
import { lastRaceFiles, lastRaceResults, nextRace, trackInfo, winnersAt } from '../sources/nascarReplay';

/** NASCAR not answering for this long, or its feed not moving, and the gaps aren't "now". */
const UNHEARD_AFTER = 30_000;
const UNCHANGED_AFTER = 2 * 60_000;

async function nascarBoard(now: number): Promise<BattleBoard | null> {
  const status = liveStatus();
  if (!status?.active || !status.isRace) return null;
  const b = await liveBundle(status.seriesId).catch(() => null);
  if (!b?.isRace || b.atLap >= raceLength(b)) return null;
  const flag = flagFromFeed(b.currentFlag);
  const old = now - status.polledAt > UNHEARD_AFTER || now - status.updatedAt > UNCHANGED_AFTER;
  const paused = old ? 'old-timing' : flag === 'green' || flag === 'white' ? null : 'not-green';
  const names = new Map(b.lapTimes.laps.map((car) => {
    const name = parseDriverName(car.FullName);
    return [car.Number, `${name.firstName} ${name.lastName}`.trim()];
  }));
  return {
    seriesId: status.seriesId,
    event: b.race.race_name,
    updatedAt: status.updatedAt,
    paused,
    battles: paused ? [] : nascarBattles(Object.entries(b.carInfo ?? {}).flatMap(([number, car]) =>
      car.position ? [{ number, driver: names.get(number) || null, position: car.position, gap: car.gap, inPit: !!car.pit, out: !!car.out }] : [])),
  };
}

const entries: Record<string, ImsaEntry[]> = rosters;

/** Last year's imported official results for the same event: only the 2026 Rolex 24 so far. */
const previousAt = (eventId: string) => (eventId === 'daytona-2027'
  ? { year: archiveId.slice(-4), results: (timing as Record<string, ImsaSnapshot>)['race-final']!, entries: weekend.entries }
  : undefined);

export function raceDayRoutes(api: Hono) {
  api.get('/battles', async (c) => {
    await imsaLive.ready();
    const now = Date.now();
    return c.json({ now, within: BATTLE_WITHIN, nascar: await nascarBoard(now), imsa: imsaBattles(imsaLive.current(), now) } satisfies BattlesView);
  });

  // The two weathertech paths come before the series ones, which would take them.
  api.get('/series/weathertech/preview', (c) => {
    const event = nextImsaRace(Date.now());
    if (!event) return noRace(c);
    return c.json(imsaPreview(event, { entries: entries[event.id], previous: previousAt(event.id) }));
  });

  api.get('/series/weathertech/recap', async (c) => {
    // Only the newest recording: an older one with a finish wouldn't be the last race.
    const [last] = await recordedRaces();
    const id = last && calendar.find((e) => e.id === last.id)?.id;
    const recap = last && imsaRecap(last, id ? entries[id] : undefined);
    return recap ? c.json(recap) : noRace(c, 'this server has no recording of the last race’s finish');
  });

  api.get('/series/:id/preview', async (c) => {
    const s = seriesOf(c);
    if (!s) return c.json({ error: 'unknown series' }, 404);
    const race = await nextRace(s.feedSeries, new Date(), raceIsOver).catch(() => null);
    if (race === null) return scheduleDown(c);
    if (!race) return noRace(c);
    const [track, winners, standings] = await Promise.all([
      trackInfo(race.track_id),
      race.track_id === undefined ? [] : winnersAt(s.profile.id, race.track_id),
      lastRaceResults(s.profile.id).catch(() => undefined),
    ]);
    return c.json(nascarPreview({
      seriesId: s.profile.id, race, now: Date.now(), location: track && trackLocation(track), winners, standings,
    }));
  });

  api.get('/series/:id/recap', async (c) => {
    const s = seriesOf(c);
    if (!s) return c.json({ error: 'unknown series' }, 404);
    const files = await lastRaceFiles(s.profile.id, raceIsOver).catch(() => null);
    if (files === null) return scheduleDown(c);
    if (!files) return noRace(c, 'no finished race yet');
    const { race, weekend: feed, results, lapTimes, pits, livePoints } = files;
    const atLap = Math.max(0, ...lapTimes?.laps.map((car) => car.Laps.at(-1)?.Lap ?? 0) ?? []);
    const order = !results && lapTimes ? buildFinish(lapTimes, pits, atLap) : [];
    // Neither official results nor laps: nothing to show yet.
    if (!results && !order.length) return c.json({ error: 'no results published yet' }, 503);
    return c.json(nascarRecap({ seriesId: s.profile.id, race, weekend: feed, results, order, livePoints }));
  });
}
