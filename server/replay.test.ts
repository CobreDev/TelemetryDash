// The replay routes against a made-up NASCAR race and a made-up IMSA recording.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FeedRaceResult } from '../src/data/nascar/feed';
import { nascarReplay, type Replay } from '../src/data/replay';
import { app } from './app';
import { config } from './config';

vi.mock('./sources/nascarLive', () => ({ liveBundle: async () => null, liveStatus: () => null, raceFinishedLive: () => undefined }));

const race = (race_id: number) => ({
  race_id, race_name: 'Made-up 400', race_date: '2026-11-08T15:00:00', series_id: 1, track_name: 'Track', race_season: 2026, scheduled_laps: 1, actual_laps: 1,
});

const dataDir = config.dataDir;
beforeAll(async () => {
  config.dataDir = await mkdtemp(join(tmpdir(), 'replay-'));
  const put = async (path: string, value: unknown) => {
    const file = join(config.dataDir, 'nascar', path);
    await mkdir(join(file, '..'), { recursive: true });
    await writeFile(file, JSON.stringify(value));
  };
  await put('2026/race_list_basic.json', { series_1: [race(1), race(2)] });
  await put('2025/race_list_basic.json', {});
  await put('2026/1/1/lap-times.json', { laps: [{ Number: '5', FullName: 'Kyle Larson', Laps: [{ Lap: 0, RunningPos: 1 }, { Lap: 1, RunningPos: 1, LapTime: 30 }] }], flags: [] });
  await put('2026/1/1/live-pit-data.json', []);

  const update = (at: number, L: number, F: string) => ({
    at, results: { R: 7, S: 'WeatherTech Championship - Race', E: 'Test Track', B: [{ A: 1, N: '10', C: 'GTP', PIC: 1, L }] }, session: { R: 7, F },
  });
  const start = Date.parse('2026-10-10T17:00:00Z');
  await mkdir(join(config.dataDir, 'imsa'), { recursive: true });
  await writeFile(join(config.dataDir, 'imsa', '7-test-track-weathertech-championship-race-20261010170000.jsonl.gz'),
    Buffer.concat([update(start, 1, 'Green'), update(start + 100_000, 2, 'Green'), update(start + 200_000, 3, 'Checkered'), update(start + 300_000, 3, '')].map((u) => gzipSync(`${JSON.stringify(u)}\n`))));
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-25T17:00:00Z') });
  vi.stubGlobal('fetch', async () => new Response('', { status: 403 }));
});
afterAll(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await rm(config.dataDir, { recursive: true, force: true });
  config.dataDir = dataDir;
});

const request = (path: string, headers?: Record<string, string>) => app.request(`/api/v1/series/${path}`, { headers });
const get = async (path: string) => (await request(path)).json();

describe('race replay', () => {
  it('serves a NASCAR race from its lap file, gzipped for a client that takes it', async () => {
    expect((await get('cup/replays')).races.map((r: { id: string }) => r.id)).toEqual(['1', '2']);
    const res = await request('cup/replays/1', { 'Accept-Encoding': 'gzip' });
    expect(res.headers.get('Content-Encoding')).toBe('gzip');
    const replay = JSON.parse(gunzipSync(Buffer.from(await res.arrayBuffer())).toString()) as Replay;
    expect(replay.frames.map((f) => f.lap)).toEqual([0, 1]);
    expect(await get('cup/replays/1')).toEqual(replay);
  });

  it('says when there is no race or no lap file', async () => {
    expect((await request('cup/replays/99')).status).toBe(404);
    expect((await request('cup/replays/2')).status).toBe(503);
  });

  it('serves an IMSA race from the recording', async () => {
    const [listed] = (await get('weathertech/replays')).races;
    expect(listed).toMatchObject({ date: '2026-10-10' });
    const replay = (await get(`weathertech/replays/${listed.id}`)) as Replay;
    expect(replay.frames.map((f) => [f.lap, f.flag])).toEqual([[1, 'green'], [2, 'green'], [3, 'checkered']]);
    expect((await request('weathertech/replays/nope')).status).toBe(404);
  });
});

describe('a finisher missing from the lap file', () => {
  it('is still in the result', () => {
    const finisher = (car_number: string, finishing_position: number) =>
      ({ car_number, finishing_position, driver_fullname: `Driver ${car_number}`, laps_completed: 1, finishing_status: 'Running' }) as FeedRaceResult;
    const lapTimes = { laps: [{ Number: '5', FullName: 'Kyle Larson', Laps: [{ Lap: 1, RunningPos: 1, LapTime: 30 }] }], flags: [] };
    const replay = nascarReplay({ seriesId: 'cup', id: '1', name: 'Made-up 400', venue: 'Track', date: '2026-11-08' }, lapTimes, [], [finisher('9', 1), finisher('5', 2)]);
    expect(replay.frames.at(-1)!.rows.map((row) => replay.cars[row.car]!.number)).toEqual(['9', '5']);
  });
});
