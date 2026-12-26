// Points read while a Chase race is running must never pass for its final ones.
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { config } from './config';
import { chaseRaces, racePoints } from './sources/nascarReplay';

const race = { race_id: 1, race_name: 'Chase 400', race_date: '2026-10-11T15:00:00', race_season: 2026, playoff_round: 1, scheduled_laps: 200, actual_laps: 200 };
const start = Date.parse('2026-10-11T19:00:00Z');
const points = [{ driver_id: 1, car_number: '5', points: 91 }];

const dataDir = config.dataDir;
beforeAll(async () => {
  config.dataDir = await mkdtemp(join(tmpdir(), 'chase-'));
  const schedule = join(config.dataDir, 'nascar', '2026');
  await mkdir(schedule, { recursive: true });
  await writeFile(join(schedule, 'race_list_basic.json'), JSON.stringify({ series_1: [race] }));
  await utimes(join(schedule, 'race_list_basic.json'), start / 1000, start / 1000);
});
afterAll(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await rm(config.dataDir, { recursive: true, force: true });
  config.dataDir = dataDir;
});

describe('the Chase page during a race', () => {
  it('leaves no points behind for the final standings, even with NASCAR down afterwards', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: start + 3600_000 });
    // The weekend feed during the race: an order, and no margin of victory yet.
    const weekend = { weekend_race: [{ race_id: 1, margin_of_victory: '', results: [{ car_number: '5', finishing_position: 1, laps_completed: 100 }] }] };
    vi.stubGlobal('fetch', async (url: string) =>
      url.endsWith('live_points.json') ? Response.json(points) : url.endsWith('weekend-feed.json') ? Response.json(weekend) : new Response('', { status: 403 }));
    const [running] = await chaseRaces('cup');
    expect(running!.livePoints).toEqual(points);

    vi.setSystemTime(start + 2 * 24 * 3600_000);
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
    expect(await racePoints(1, race as never)).toBeUndefined();
    // The page itself still has what it last read.
    expect((await chaseRaces('cup'))[0]!.livePoints).toEqual(points);
  });
});
