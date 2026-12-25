import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { orderOf, runningOrder } from './bundle';
import { config } from './config';
import { cachedJson, carBadge, finishedRaceBundle } from './sources/nascarReplay';

let dir: string;
const realDir = config.dataDir;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'td-nascar-')); config.dataDir = dir; });
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  config.dataDir = realDir;
  await rm(dir, { recursive: true, force: true });
});

const stub = (answer: () => Response) => {
  const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => answer());
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
};

describe('NASCAR fetches', () => {
  it('asks once for a badge NASCAR does not have, and again a day later', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fetcher = stub(() => new Response('denied', { status: 403 }));
    expect(await carBadge('cup', '901')).toBeNull();
    vi.setSystemTime(Date.now() + 3600_000);
    expect(await carBadge('cup', '901')).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 24 * 3600_000);
    await carBadge('cup', '901');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('tries a badge again soon after a network failure', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fetcher = stub(() => { throw new Error('offline'); });
    await carBadge('cup', '902');
    await carBadge('cup', '902');
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 3 * 60_000);
    await carBadge('cup', '902');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('puts a time limit on every request', async () => {
    const fetcher = stub(() => new Response('{}'));
    await cachedJson('t.json', 'https://example.test/t.json');
    await carBadge('cup', '903');
    for (const [url, init] of fetcher.mock.calls) expect(init?.signal, url).toBeInstanceOf(AbortSignal);
  });
});

describe('finished races', () => {
  it("run to the winner's laps, not the lap file's, in the official order", async () => {
    const race = { race_id: 990001, series_id: 1, race_season: 2026, race_name: 'Test 400', race_date: '2026-10-11T15:00:00', scheduled_laps: 3, actual_laps: 3, stage_1_laps: 1, stage_2_laps: 2 };
    const Laps = [1, 2, 3, 4].map((Lap) => ({ Lap, LapTime: 30, RunningPos: 1 })); // lap 4: back to the pits
    const result = (car_number: string, finishing_position: number, laps_completed: number, finishing_status: string) => ({ driver_id: finishing_position, car_number, finishing_position, laps_completed, finishing_status, diff_time: 0 });
    const files: Record<string, unknown> = {
      'race_list_basic.json': { series_1: [race] },
      'lap-times.json': { flags: [], laps: [{ Number: '5', FullName: 'Second', Laps }, { Number: '7', FullName: 'Winner', Laps }, { Number: '9', FullName: 'Out', Laps: Laps.slice(0, 1) }] },
      'live-pit-data.json': [],
      'weekend-feed.json': { weekend_race: [{ margin_of_victory: '.1', results: [result('7', 1, 3, 'Running'), result('5', 2, 3, 'Running'), result('9', 3, 1, 'Engine')] }] },
    };
    vi.stubGlobal('fetch', async (url: string) => {
      const body = files[url.split('/').at(-1)!];
      return body ? Response.json(body) : new Response('denied', { status: 403 });
    });
    const b = (await finishedRaceBundle('cup', () => true, Date.parse('2026-10-11T23:30:00Z')))!;
    expect([b.atLap, b.race.actual_laps]).toEqual([3, 3]);
    expect(orderOf(b).map((r) => [r.carNumber, r.lapsDown, r.out])).toEqual([['7', 0, false], ['5', 0, false], ['9', 2, true]]);
    // The Chase pays a car that's out for its finish too.
    expect(runningOrder(b).get('9')).toBe(3);
  });
});
