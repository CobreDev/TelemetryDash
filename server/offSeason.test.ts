// Between seasons, on Christmas Day 2026: every route names next season's first race.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { app } from './app';
import { config } from './config';

vi.mock('./sources/nascarLive', () => ({ liveBundle: async () => null, liveStatus: () => null, raceFinishedLive: () => undefined }));
vi.mock('./sources/weather', () => ({
  forecast: async () => ({
    fetchedAt: Date.now(),
    data: {
      timezone: 'America/New_York',
      current: { time: Date.now() / 1000, temperature_2m: 60, weather_code: 0, wind_speed_10m: 5, wind_direction_10m: 0, wind_gusts_10m: 9, precipitation: 0 },
      hourly: { time: [], temperature_2m: [], precipitation_probability: [], precipitation: [], weather_code: [], wind_speed_10m: [], wind_direction_10m: [] },
      daily: { sunrise: [], sunset: [] },
    },
  }),
}));

const race = (race_id: number, race_name: string, race_date: string) => ({
  race_id, race_name, race_date, series_id: 1, track_name: 'Daytona International Speedway',
  race_season: Number(race_date.slice(0, 4)), scheduled_laps: 70, actual_laps: null, television_broadcaster: 'FS1', schedule: [],
});

const dataDir = config.dataDir;
beforeAll(async () => {
  config.dataDir = await mkdtemp(join(tmpdir(), 'offseason-'));
  const finale = (id: number) => ({ ...race(id, 'Finale', '2026-11-08T15:00:00'), actual_laps: 70 });
  const seasons = { 2026: [finale(1)], 2027: [race(2, 'Clash', '2027-02-13T00:00:00')] };
  for (const [year, races] of Object.entries(seasons)) {
    await mkdir(join(config.dataDir, 'nascar', year), { recursive: true });
    await writeFile(join(config.dataDir, 'nascar', year, 'race_list_basic.json'), JSON.stringify({ series_1: races, ...(year === '2026' ? { series_2: [finale(3)] } : {}) }));
  }
  // Cup's finale has its official results; O'Reilly's has only a provisional order.
  for (const [series, id, margin] of [[1, 1, '.2'], [2, 3, undefined]] as const) {
    const dir = join(config.dataDir, 'nascar', '2026', String(series), String(id));
    await mkdir(dir, { recursive: true });
    const result = { driver_id: 1, finishing_position: 1, car_number: '5', driver_fullname: 'A Driver', laps_completed: 70 };
    await writeFile(join(dir, 'weekend-feed.json'), JSON.stringify({ weekend_race: [{ race_id: id, race_name: 'Finale', race_date: '2026-11-08T15:00:00', margin_of_victory: margin, results: [result] }] }));
    await writeFile(join(dir, 'live_points.json'), JSON.stringify([{ driver_id: 1, car_number: '5', first_name: 'A', last_name: 'Driver', points: 900, points_earned_this_race: 40, is_in_chase: true }]));
  }
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-25T17:00:00Z') });
  vi.stubGlobal('fetch', async () => new Response('', { status: 403 }));
});
afterAll(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await rm(config.dataDir, { recursive: true, force: true });
  config.dataDir = dataDir;
});

const get = async (path: string) => (await app.request(`/api/v1/series/cup/${path}`)).json();

describe('between seasons', () => {
  it('agrees on the next race across the year', async () => {
    expect(await get('upcoming')).toMatchObject({ raceName: 'Clash' });
    expect(await get('schedule')).toMatchObject({ raceName: 'Clash', sessions: [{ day: 'Sat, Feb 13, 2027' }] });
    expect(await get('weather')).toMatchObject({ eventName: 'Clash' });
    expect(await get('watch')).toMatchObject({ events: [{ eventId: '2', name: 'Clash' }] });
    expect(await get('overview')).toMatchObject({ next: { raceName: 'Clash' } });
    expect(await get('qualifying')).toEqual({ error: 'no-qualifying' });
  });

  it('names a champion only once the finale has official results', async () => {
    expect(await get('chase/standings')).toMatchObject({ title: '2026 final standings', final: true });
    const provisional = await (await app.request('/api/v1/series/oreilly/chase/standings')).json();
    expect(provisional.title).toBe('Chase standings');
    expect(provisional.final).toBeUndefined();
  });

  it('gives no start time for a race NASCAR has only dated', async () => {
    const [session] = (await get('watch')).events[0].sessions;
    expect(session).toMatchObject({ startsAt: null, date: '2027-02-13', watch: 'FS1' });
  });
});
