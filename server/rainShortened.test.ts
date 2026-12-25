import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const race = { race_id: 1, series_id: 1, race_season: 2026, race_name: 'R', track_name: 'T', race_date: '2026-10-11T15:00:00', scheduled_laps: 200, actual_laps: 200, stage_1_laps: 60, stage_2_laps: 60, stage_3_laps: 80 };
const green = Date.parse('2026-10-11T20:00:00Z');
const saved = {
  key: '1-1-1', seriesId: 1, raceId: 1, runId: 1, runName: 'R', runType: 3, lapsInRace: 200,
  trackName: 'T', lap: 140, flag: 2, flags: {}, cars: {}, updatedAt: green,
};
const snapshot = (flag_state: number) => ({
  series_id: 1, race_id: 1, run_id: 1, run_name: 'R', run_type: 3, laps_in_race: 200, lap_number: 140,
  laps_to_go: 60, flag_state, track_name: 'T', vehicles: [],
});

describe('a race that never reaches its distance', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'rain-'));
    await mkdir(join(dir, 'live'), { recursive: true });
    await writeFile(join(dir, 'live', 'current.json'), JSON.stringify({ state: saved }));
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(green + 3600_000);
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    await rm(dir, { recursive: true, force: true });
  });

  /** Starts the collector over the saved race, with these answers from NASCAR. */
  async function collect(live: () => Response, weekend: unknown) {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('live-feed.json')) return live();
      if (url.endsWith('race_list_basic.json')) return Response.json({ series_1: [race] });
      if (url.endsWith('weekend-feed.json') && weekend) return Response.json(weekend);
      return new Response('denied', { status: 403 });
    });
    (await import('./config')).config.dataDir = dir;
    const nascar = await import('./sources/nascarLive');
    await nascar.startLiveCollector();
    await vi.waitFor(() => expect(nascar.liveStatus()?.polledAt).toBeGreaterThan(0));
    return nascar;
  }

  it('is over at the checkered flag, at the laps it ran', async () => {
    const nascar = await collect(() => Response.json(snapshot(9)), null);
    await vi.waitFor(() => expect(nascar.raceFinishedLive(1)).toBe(true));
    const bundle = (await nascar.liveBundle('cup'))!;
    expect([bundle.over, bundle.race.actual_laps, bundle.race.stage_3_laps]).toEqual([true, 140, 20]);
    const { sessionLabel } = await import('./bundle');
    expect(sessionLabel(bundle).state).toBe('final');
  });

  it('is over once results are posted, without a checkered flag', async () => {
    const results = [{ car_number: '5', finishing_position: 1, laps_completed: 140 }];
    const nascar = await collect(() => new Response(null, { status: 304 }), { weekend_race: [{ race_id: 1, margin_of_victory: '.1', results }] });
    await vi.waitFor(() => expect(nascar.raceFinishedLive(1)).toBe(true));
  });

  it('is not over while it is only stopped', async () => {
    const nascar = await collect(() => new Response(null, { status: 304 }), { weekend_race: [{ race_id: 1, results: [] }] });
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(nascar.raceFinishedLive(1)).toBe(false);
  });
});

describe('the session a data view was built from', () => {
  const now = green + 3600_000;
  const bundle = (more: object) => ({ race: { race_name: 'R' }, live: true, isRace: true, over: false, runName: 'Practice 1', updatedAt: now - 3600_000, ...more }) as never;
  const status = (more: object) => ({ active: true, polledAt: now - 5_000, dataAt: now - 40 * 60_000, ...more }) as never;

  it('dates a moving session by the last answer and a stopped one by the last change', async () => {
    const { sessionLabel } = await import('./bundle');
    expect(sessionLabel(bundle({}), status({}), now)).toEqual({ race: 'R', run: null, state: 'live', age: 5 });
    expect(sessionLabel(bundle({}), status({ active: false }), now)).toEqual({ race: 'R', run: null, state: 'stopped', age: 2400 });
    expect(sessionLabel(bundle({ isRace: false }), status({ active: false }), now)).toEqual({ race: 'R', run: 'Practice 1', state: 'ended', age: 2400 });
    expect(sessionLabel({ race: { race_name: 'R' } } as never, null, now)).toEqual({ race: 'R', run: null, state: 'final', age: 0 });
  });
});
