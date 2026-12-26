// A live race that is over, before NASCAR posts its results.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { app } from './app';
import { config } from './config';
import { isFinished, liveBundle, raceFinishedLive, startLiveCollector } from './sources/nascarLive';

const RACE = 990100;
const race = { race_id: RACE, series_id: 1, race_season: 2026, race_name: 'Test 400', race_date: '2026-10-11T15:00:00', scheduled_laps: 10, track_id: 1 };
const laps = Array.from({ length: 6 }, (_, i) => ({ lap: i + 1, time: 30, pos: 1, at: 30 * (i + 1) }));
const start = Date.parse('2026-10-11T20:00:00Z');

let dir: string;
const realDir = config.dataDir;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'td-finish-'));
  config.dataDir = dir;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(start);
  await mkdir(join(dir, 'live'), { recursive: true });
  // Rain ended it at lap 6 of 10, under the checkered flag.
  const state = { key: `1-${RACE}-1`, seriesId: 1, raceId: RACE, runId: 1, runName: 'Race', runType: 3, lapsInRace: 10, lapsToGo: 4, trackName: 'Test', lap: 6, flag: 9, flags: {}, cars: { '5': { fullName: 'Test Driver', laps, pos: 1, delta: 0, status: 1 } }, updatedAt: start };
  await writeFile(join(dir, 'live', 'current.json'), JSON.stringify({ state, pits: [] }));
  vi.stubGlobal('fetch', async (url: string) => (url.endsWith('race_list_basic.json') ? Response.json({ series_1: [race] }) : url.endsWith('live-feed.json') ? new Response(null, { status: 304 }) : new Response('', { status: 403 })));
  await startLiveCollector();
});
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  config.dataDir = realDir;
  await rm(dir, { recursive: true, force: true });
});

const card = async (on = app) => (await on.request('/api/v1/series/cup/cards/pace-rankings')).json() as Promise<{ final: boolean; session: { state: string } }>;

describe('a race shortened under the checkered flag', () => {
  it('is not final while the feed may still be moving', async () => {
    expect(raceFinishedLive(RACE)).toBe(false);
    expect((await card()).final).toBe(false);
  });

  it('is final after ten quiet minutes', async () => {
    vi.setSystemTime(start + 11 * 60_000);
    expect(raceFinishedLive(RACE)).toBe(true);
    expect((await liveBundle('cup'))!.over).toBe(true);
    expect(await card()).toMatchObject({ final: true, session: { state: 'final' }, flag: 'checkered', progress: { lap: 6, totalLaps: 6, lapsToGo: 0 } });
  });
});

describe('the checkered code before the start', () => {
  it('is not a finish', () => {
    // NASCAR's feed also sends 9 with nothing on track.
    expect(isFinished({ runType: 3, lap: 0, lapsInRace: 10, flag: 9, updatedAt: start }, start + 11 * 60_000)).toBe(false);
  });
});

describe('a race that has run its distance, before the official results', () => {
  it('is final, not live', async () => {
    const file = join(dir, 'live', 'current.json');
    const saved = JSON.parse(await readFile(file, 'utf8'));
    await writeFile(file, JSON.stringify({ ...saved, state: { ...saved.state, lap: 10, lapsInRace: 10, lapsToGo: 0, flag: 4 } }));
    vi.resetModules();
    // A fresh server, reading that saved session.
    const fresh = await import('./app');
    (await import('./config')).config.dataDir = dir;
    await (await import('./sources/nascarLive')).startLiveCollector();
    expect(await card(fresh.app)).toMatchObject({ final: true, session: { state: 'final' } });
  });
});

/** A fresh server on an empty or given data folder; NASCAR's answers come from `answer`. */
async function freshServer(data: string, answer: (url: string) => Response) {
  vi.resetModules();
  (await import('./config')).config.dataDir = data;
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => (asked.push(url), answer(url)));
  const live = await import('./sources/nascarLive');
  await live.startLiveCollector();
  return { live, asked };
}

describe('a damaged record of finishes', () => {
  it('does not stop the collector', async () => {
    const data = join(dir, 'damaged');
    await mkdir(join(data, 'live'), { recursive: true });
    await writeFile(join(data, 'live', 'finals.json'), '');
    const { live } = await freshServer(data, () => new Response('', { status: 403 }));
    expect(live.seenFinish(1)).toBeFalsy();
  });
});

describe('a finished race while the schedule can’t be read', () => {
  it('stays saved', async () => {
    const data = join(dir, 'no-schedule');
    await mkdir(join(data, 'live'), { recursive: true });
    const state = { key: `1-${RACE}-1`, seriesId: 1, raceId: RACE, runId: 1, runName: 'Race', runType: 3, lapsInRace: 10, trackName: 'Test', lap: 10, flag: 9, flags: {}, cars: {}, updatedAt: start };
    await writeFile(join(data, 'live', 'current.json'), JSON.stringify({ state, pits: [] }));
    const { live, asked } = await freshServer(data, (url) => new Response(url.endsWith('live-feed.json') ? null : '', { status: url.endsWith('live-feed.json') ? 304 : 403 }));
    await vi.waitFor(() => expect(asked.some((url) => url.endsWith('race_list_basic.json'))).toBe(true));
    await new Promise((done) => setTimeout(done, 100));
    expect(live.liveStatus()).toMatchObject({ raceId: RACE });
  });
});

describe('a red flag saved before a restart', () => {
  it('is not sent while the feed can’t be read', async () => {
    const data = join(dir, 'old-red');
    await mkdir(join(data, 'live'), { recursive: true });
    const state = { key: `1-${RACE}-1`, seriesId: 1, raceId: RACE, runId: 1, runName: 'Race', runType: 3, lapsInRace: 10, trackName: 'Test', lap: 6, flag: 3, flags: {}, cars: {}, updatedAt: start };
    await writeFile(join(data, 'live', 'current.json'), JSON.stringify({ state, pits: [] }));
    await writeFile(join(data, 'alerts-sent.json'), JSON.stringify({ cars: [], reds: { cup: { session: state.key, seenAt: start, done: false } } }));
    const { asked } = await freshServer(data, () => new Response('', { status: 503 }));
    const alerts = await import('./alerts');
    await alerts.saveAlertSettings({ enabled: true });
    const sent: string[] = [];
    await alerts.alertWatcher(undefined, (async (url: string) => (sent.push(url), new Response('{}'))) as unknown as typeof fetch)(start + 60_000);
    expect(asked.length).toBeGreaterThan(0);
    expect(sent).toEqual([]);
  });
});

describe('a shortened race whose saved session is gone', () => {
  it('is not recorded again as running', async () => {
    const snap = { series_id: 1, race_id: RACE, run_id: 1, run_name: 'Race', run_type: 3, lap_number: 6, laps_in_race: 10, flag_state: 9, track_name: 'Test', vehicles: [] };
    const { live, asked } = await freshServer(join(dir, 'empty'), (url) => (url.endsWith('live-feed.json') ? Response.json(snap) : new Response('', { status: 403 })));
    await vi.waitFor(() => expect(asked.length).toBeGreaterThan(0));
    await new Promise((done) => setTimeout(done, 50));
    expect(live.liveStatus()).toBeNull();
  });
});

describe("a shortened race's points", () => {
  it('are kept, though the finish is only known after they stop being asked for', async () => {
    const data = join(dir, 'points');
    await mkdir(join(data, 'live'), { recursive: true });
    const state = { key: `1-${RACE}-1`, seriesId: 1, raceId: RACE, runId: 1, runName: 'Race', runType: 3, lapsInRace: 10, trackName: 'Test', lap: 6, flag: 9, flags: {}, cars: {}, updatedAt: start };
    await writeFile(join(data, 'live', 'current.json'), JSON.stringify({ state, pits: [] }));
    vi.useRealTimers();
    const pause = setTimeout;
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.setSystemTime(start + 9 * 60_000);
    const points = [{ driver_id: 1, car_number: '5', points: 40 }];
    const { live, asked } = await freshServer(data, (url) =>
      url.endsWith('live_points.json') ? Response.json(points) : url.endsWith('race_list_basic.json') ? Response.json({ series_1: [race] }) : url.endsWith('live-feed.json') ? new Response(null, { status: 304 }) : new Response('', { status: 403 }),
    );
    // Each round lets one poll finish its file work, then moves on to the next.
    for (let i = 0; i < 10 && !live.seenFinish(1); i++) {
      await new Promise((done) => pause(done, 20));
      await vi.advanceTimersByTimeAsync(30_000);
    }
    expect(asked.some((url) => url.endsWith('live_points.json'))).toBe(true);
    expect(live.seenFinish(1)).toEqual({ raceId: RACE, at: start, points });
  });
});
