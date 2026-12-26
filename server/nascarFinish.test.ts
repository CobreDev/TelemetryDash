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
  vi.stubGlobal('fetch', async (url: string) => (url.endsWith('race_list_basic.json') ? Response.json({ series_1: [race] }) : new Response('', { status: url.endsWith('live-feed.json') ? 304 : 403 })));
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
