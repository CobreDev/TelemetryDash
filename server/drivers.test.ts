// The drivers routes against made-up NASCAR files and the real IMSA lists.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { app } from './app';
import { config } from './config';

vi.mock('./sources/nascarLive', () => ({ liveBundle: async () => null, liveStatus: () => null, raceFinishedLive: () => undefined }));

const race = (race_id: number, race_name: string, race_date: string) => ({
  race_id, race_name, race_date, series_id: 1, track_name: 'Track', race_season: Number(race_date.slice(0, 4)), scheduled_laps: 100, actual_laps: 100,
});

const dataDir = config.dataDir;
beforeAll(async () => {
  config.dataDir = await mkdtemp(join(tmpdir(), 'drivers-'));
  const put = async (path: string, value: unknown) => {
    const file = join(config.dataDir, 'nascar', path);
    await mkdir(join(file, '..'), { recursive: true });
    await writeFile(file, JSON.stringify(value));
  };
  await put('2026/race_list_basic.json', { series_1: [race(1, 'Finale', '2026-11-08T15:00:00')] });
  await put('2027/race_list_basic.json', { series_1: [race(2, 'Opener', '2027-02-21T14:30:00')] });
  await put('2026/1/1/weekend-feed.json', { weekend_race: [{ race_id: 1, margin_of_victory: '.2', results: [
    { driver_id: 1, finishing_position: 1, car_number: '5', driver_fullname: 'Kyle Larson', laps_completed: 100, finishing_status: 'Running' },
  ] }] });
  await put('2026/1/1/live_points.json', [{ first_name: 'Kyle', last_name: 'Larson', car_number: '5', points: 2300, points_position: 2, is_points_eligible: true }]);
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-25T17:00:00Z') });
  vi.stubGlobal('fetch', async () => new Response('', { status: 403 }));
});
afterAll(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await rm(config.dataDir, { recursive: true, force: true });
  config.dataDir = dataDir;
});

const get = async (path: string) => (await app.request(`/api/v1/${path}`)).json();

describe('drivers', () => {
  it('lists who can be followed and names the series it couldn’t read', async () => {
    const { drivers, unavailable } = await get('drivers');
    expect(drivers).toContainEqual({ id: 'kyle-larson', name: 'Kyle Larson', series: [{ seriesId: 'cup', number: '5' }] });
    expect(unavailable.sort()).toEqual(['craftsman', 'oreilly']);
  });

  it('gives a followed driver’s standing, last finish and next race', async () => {
    const { drivers, unknown } = await get('drivers/follow?ids=kyle-larson,nobody');
    expect(unknown).toEqual(['nobody']);
    expect(drivers[0].series[0]).toMatchObject({
      standing: { position: 2, points: 2300, after: 'Finale', date: '2026-11-08' },
      last: { race: 'Finale', position: 1, official: true },
      next: { name: 'Opener', date: '2027-02-21', entered: null },
    });
  });
});
