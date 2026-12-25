// Race-day views that the web and the iPhone read the same way: the closest battles now.
import type { Hono } from 'hono';
import { BATTLE_WITHIN, imsaBattles, nascarBattles, type BattleBoard, type BattlesView } from '../../src/data/battles';
import { flagFromFeed } from '../../src/data/nascar/feed';
import { parseDriverName } from '../../src/data/nascar/names';
import { raceLength } from '../bundle';
import { imsaLive } from '../sources/imsaLive';
import { liveBundle, liveStatus } from '../sources/nascarLive';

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

export function raceDayRoutes(api: Hono) {
  api.get('/battles', async (c) => {
    const now = Date.now();
    return c.json({ now, within: BATTLE_WITHIN, nascar: await nascarBoard(now), imsa: imsaBattles(imsaLive.current(), now) } satisfies BattlesView);
  });
}
