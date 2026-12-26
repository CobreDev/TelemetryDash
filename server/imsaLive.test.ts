// Made-up session data: the real feed only changes while cars are on track.
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { alertDetector } from '../src/data/alerts';
import { GONE_AFTER, imsaFlag, liveState, toLive } from '../src/data/imsa/live';
import { config } from './config';
import { app } from './app';
import { imsaCollector, imsaLive, parseJsonp } from './sources/imsaLive';
import { recordedRaces } from './sources/imsaRecordings';

const START = Date.UTC(2027, 0, 30, 19);
const car = (A: number, N: string, extra = {}) =>
  ({ A, N, C: 'GTP', PIC: A, F: 'Ann Example', FD: 'Bo Example', L: 10, PS: 1, P: 0, DIC: A === 1 ? '--.---' : '1.200', GIC: '--.---', ...extra });
const board = (cars: object[], R = 1) => ({ R, S: 'WeatherTech Championship - Race', E: 'Test Track', B: cars });

/** A stand-in for IMSA that honours ETags. */
function fakeFeed() {
  const feed = { results: board([car(1, '023')]), session: { R: 1, F: 'Green', TR: '01:00:00' }, modified: START, down: false };
  const fetcher = (async (url: string, init: { headers: Record<string, string> }) => {
    if (feed.down) throw new Error('offline');
    const body = url.includes('RaceResults') ? feed.results : feed.session;
    const etag = JSON.stringify(body);
    if (init.headers['If-None-Match'] === etag) return new Response(null, { status: 304 });
    return new Response(`cb(${etag});`, { headers: { etag, 'last-modified': new Date(feed.modified).toUTCString() } });
  }) as unknown as typeof fetch;
  return { feed, fetcher };
}

let dir: string;
const realDir = config.dataDir;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'td-imsa-')); config.dataDir = dir; });
afterEach(async () => { config.dataDir = realDir; await rm(dir, { recursive: true, force: true }); });

const recorded = async () => {
  const [file] = await readdir(join(dir, 'imsa'));
  return gunzipSync(await readFile(join(dir, 'imsa', file!))).toString().trim().split('\n').map((line) => JSON.parse(line));
};

/** The recording as the version before `flagDated` and `heardAt` wrote it. */
async function recordedByOldVersion() {
  const lines = (await recorded()).map(({ flagDated: _, heardAt: __, ...frame }) => JSON.stringify(frame));
  const [file] = await readdir(join(dir, 'imsa'));
  await writeFile(join(dir, 'imsa', file!), gzipSync(`${lines.join('\n')}\n`));
}

describe('IMSA live timing', () => {
  it('keeps car numbers as text, drops support vehicles and tolerates missing fields', () => {
    const live = toLive(board([car(2, '4'), car(1, '023'), { A: 3, N: 'SC1', C: '' }, { N: '9', C: 'GTD' }]), null, START);
    expect(live.cars.map((c) => c.number)).toEqual(['023', '4', '9']);
    expect(live.cars[0]).toMatchObject({ classGap: 'Leader', interval: null });
    expect(live.cars[1]).toMatchObject({ classGap: '1.200', interval: null });
    expect(live.cars[2]).toMatchObject({ driver: null, lastLap: null, laps: null, inPit: false });
    expect(live.flag).toBeNull();
  });

  it('ignores the flag and clock of a different session', () => {
    expect(toLive(board([], 2), { R: 1, F: 'Red' }, START).flag).toBeNull();
  });

  it('repairs double-encoded accents and leaves good text alone', () => {
    const mangled = Buffer.from('cb({"n":"Delétraz"});').toString('latin1');
    expect(parseJsonp(mangled)).toEqual({ n: 'Delétraz' });
    expect(parseJsonp('cb({"n":"Delétraz"});')).toEqual({ n: 'Delétraz' });
  });

  it('follows driver changes, records each change once, and survives an outage', async () => {
    const { feed, fetcher } = fakeFeed();
    let clock = START + 1_000;
    const collector = imsaCollector(fetcher, () => clock);

    expect(await collector.poll()).toBe(10_000);
    await collector.poll(); // unchanged: not recorded again
    expect(await recorded()).toHaveLength(1);

    feed.results = board([car(1, '023', { F: 'Bo Example' })]);
    feed.modified = clock = START + 20_000;
    await collector.poll();
    expect(collector.current()?.cars[0]?.driver).toBe('Bo Example');
    expect((await recorded()).map((r) => r.results.B[0].F)).toEqual(['Ann Example', 'Bo Example']);

    feed.down = true;
    clock += 90_000;
    await collector.poll();
    const last = collector.current()!;
    expect(last.cars).toHaveLength(1);
    expect(liveState(last.flag, clock - last.updatedAt)).toBe('stale');

    clock += GONE_AFTER;
    expect(await collector.poll()).toBe(60_000);
    expect(collector.current()).toBeNull();
  });

  it('shows a finish that comes after a very long stoppage, also after a restart', async () => {
    const { feed, fetcher } = fakeFeed();
    let clock = START + 1_000;
    const collector = imsaCollector(fetcher, () => clock);
    await collector.poll();
    // The leaderboard hasn't moved for four hours when the race is called.
    clock = START + 4 * 3600_000;
    feed.session = { R: 1, F: 'Checker', TR: '00:00:00' };
    feed.modified = clock;
    feed.results = board([car(1, '023')]);
    const stood = fetcher;
    const oldBoard = (async (url: string, init: { headers: Record<string, string> }) => {
      const res = await stood(url, init);
      if (url.includes('RaceResults') && res.status === 200) res.headers.set('last-modified', new Date(START).toUTCString());
      return res;
    }) as unknown as typeof fetch;
    const late = imsaCollector(oldBoard, () => clock);
    await late.poll();
    expect(late.current()?.flag).toBe('Checker');
    const restarted = imsaCollector(oldBoard, () => clock);
    await restarted.poll();
    expect(restarted.current()?.flag).toBe('Checker');
    clock += GONE_AFTER;
    expect(restarted.current()).toBeNull();
  });

  it('ages a feed without cache headers until its answers really change, also after a restart', async () => {
    let results = board([car(1, '023')]);
    const fetcher = (async (url: string) =>
      new Response(`cb(${JSON.stringify(url.includes('RaceResults') ? results : { R: 1, F: 'Green', TR: '01:00:00' })});`)) as unknown as typeof fetch;
    let clock = START;
    const collector = imsaCollector(fetcher, () => clock);
    await collector.poll();
    clock += 5 * 60_000;
    await collector.poll();
    expect(collector.current()).toMatchObject({ updatedAt: START, feedChangedAt: START });
    expect(await recorded()).toHaveLength(1);

    const restarted = imsaCollector(fetcher, () => clock);
    await restarted.poll();
    expect(restarted.current()).toMatchObject({ updatedAt: START });

    results = board([car(1, '023', { L: 11 })]);
    clock += 10_000;
    await restarted.poll();
    expect(restarted.current()).toMatchObject({ updatedAt: clock });
  });

  it('ignores support series and keeps the last WeatherTech table', async () => {
    const { feed, fetcher } = fakeFeed();
    const collector = imsaCollector(fetcher, () => START + 1_000);
    await collector.poll();
    feed.results = { ...board([car(1, '99')]), S: 'Michelin Pilot Challenge - Race' };
    expect(await collector.poll()).toBe(10_000);
    expect(collector.current()?.cars[0]?.number).toBe('023');
    expect(await recorded()).toHaveLength(1);
  });

  it('keeps the flag when its request fails, and ages the table by the leaderboard alone', async () => {
    const { feed, fetcher } = fakeFeed();
    let failClock = false;
    const flaky = ((url: string, init: RequestInit) =>
      failClock && url.includes('SessionInfo') ? Promise.reject(new Error('timeout')) : fetcher(url, init)) as typeof fetch;
    const collector = imsaCollector(flaky, () => START + 1_000);
    await collector.poll();
    failClock = true;
    await collector.poll();
    expect(collector.current()?.flag).toBe('Green');

    failClock = false;
    feed.session = { R: 1, F: 'Yellow', TR: '00:59:00' };
    feed.modified = START + 500_000;
    feed.results = board([car(1, '023')]); // unchanged, so IMSA answers 304
    await collector.poll();
    expect(collector.current()).toMatchObject({ flag: 'Yellow', updatedAt: START });
  });

  it('drops the flag and clock once their request has failed for a minute, but keeps a chequered flag', async () => {
    const { feed, fetcher } = fakeFeed();
    let failClock = false;
    const flaky = ((url: string, init: RequestInit) =>
      failClock && url.includes('SessionInfo') ? Promise.reject(new Error('timeout')) : fetcher(url, init)) as typeof fetch;
    let clock = START + 1_000;
    const collector = imsaCollector(flaky, () => clock);
    const update = async (laps: number) => {
      feed.results = board([car(1, '023', { L: laps })]);
      feed.modified = clock;
      await collector.poll();
    };
    await collector.poll();
    failClock = true;
    clock += 30_000;
    await update(11);
    expect(collector.current()).toMatchObject({ flag: 'Green', remaining: '01:00:00' });
    clock += 40_000;
    await update(12);
    expect(collector.current()).toMatchObject({ flag: null, remaining: null, elapsed: null, updatedAt: clock });
    expect((await recorded()).at(-1).session).toBeNull();

    failClock = false;
    feed.session = { R: 1, F: 'Checker', TR: '00:00:00' };
    await update(13);
    failClock = true;
    clock += 120_000;
    await update(13);
    expect(collector.current()?.flag).toBe('Checker');
  });

  it('says when the flag was last heard, which stops when IMSA stops answering', async () => {
    const { feed, fetcher } = fakeFeed();
    let clock = START + 1_000;
    const collector = imsaCollector(fetcher, () => clock);
    await collector.poll();
    expect(collector.current()?.flagHeardAt).toBe(clock);
    // Unchanged files are still an answer.
    clock += 900_000;
    await collector.poll();
    expect(collector.current()).toMatchObject({ updatedAt: START, flagHeardAt: clock });
    const heard = clock;
    feed.down = true;
    clock += 60_000;
    await collector.poll();
    expect(collector.current()?.flagHeardAt).toBe(heard);
  });

  it('shows the recording after a restart while the feed is down, at its real age, and retries quickly', async () => {
    const { feed, fetcher } = fakeFeed();
    await imsaCollector(fetcher, () => START + 1_000).poll();
    feed.down = true;

    let clock = START + 30 * 60_000;
    const restarted = imsaCollector(fetcher, () => clock);
    // What the live route waits for, before any poll.
    await restarted.ready();
    expect(restarted.current()).toMatchObject({ updatedAt: START });
    expect(await restarted.poll()).toBe(10_000);
    expect(restarted.current()).toMatchObject({ updatedAt: START, flag: 'Green' });
    expect(restarted.current()?.cars[0]).toMatchObject({ number: '023', pit: { stops: 1 } });

    clock = START + GONE_AFTER + 1;
    const muchLater = imsaCollector(fetcher, () => clock);
    expect(await muchLater.poll()).toBe(60_000);
    expect(muchLater.current()).toBeNull();
  });

  it('with nothing recorded, answers only after its first look at IMSA', async () => {
    const { fetcher } = fakeFeed();
    const collector = imsaCollector(fetcher, () => START + 1_000);
    const first = collector.poll();
    await collector.ready();
    expect(collector.current()).toMatchObject({ flag: 'Green' });
    await first;
  });

  it('keeps a running session\'s cars when the leaderboard comes back empty', async () => {
    const { feed, fetcher } = fakeFeed();
    let clock = START + 1_000;
    const collector = imsaCollector(fetcher, () => clock);
    await collector.poll();
    feed.results = board([]);
    feed.session = { R: 1, F: 'Red', TR: '00:59:00' };
    feed.modified = clock = START + 20_000;
    await collector.poll();
    await collector.poll();
    expect(collector.current()).toMatchObject({ flag: 'Red', updatedAt: START });
    expect(collector.current()?.cars.map((c) => c.number)).toEqual(['023']);
    expect((await recorded()).every((r) => r.results.B.length)).toBe(true);

    // The next session's empty table is not this one's.
    feed.results = board([], 2);
    await collector.poll();
    expect(collector.current()?.cars).toEqual([]);
  });

  it('rejects an older answer for either file before it is shown or recorded, also after a restart', async () => {
    const { feed, fetcher } = fakeFeed();
    let clock = START + 1_000;
    const collector = imsaCollector(fetcher, () => clock);
    const answer = async (to: typeof collector, at: number, flag: string, laps: number) => {
      feed.results = board([car(1, '023', { L: laps })]);
      feed.session = { R: 1, F: flag, TR: '00:30:00' };
      feed.modified = START + at;
      clock = Math.max(clock, START + at) + 1_000;
      await to.poll();
    };
    await answer(collector, 20_000, 'Red', 301);
    await answer(collector, 10_000, 'Green', 300);
    expect(collector.current()).toMatchObject({ flag: 'Red', updatedAt: START + 20_000 });
    expect(collector.current()?.cars[0]?.laps).toBe(301);
    expect(collector.flags().map((p) => p.flag)).toEqual(['red']);
    expect(await recorded()).toHaveLength(1);

    const restarted = imsaCollector(fetcher, () => clock);
    await answer(restarted, 10_000, 'Green', 300);
    expect(restarted.current()).toMatchObject({ flag: 'Red', updatedAt: START + 20_000 });
    expect(restarted.flags().map((p) => p.flag)).toEqual(['red']);
  });

  it.each(['this', 'an older'])('refuses an older flag after a restart, %s version having lost the flag file', async (version) => {
    const { feed, fetcher } = fakeFeed();
    let failFlag = false;
    const flaky = ((url: string, init: RequestInit) =>
      failFlag && url.includes('SessionInfo') ? Promise.reject(new Error('timeout')) : fetcher(url, init)) as typeof fetch;
    let clock = START + 1_000;
    const collector = imsaCollector(flaky, () => clock);
    feed.session = { R: 1, F: 'Red', TR: '00:30:00' };
    feed.modified = START + 20_000;
    clock = START + 25_000;
    await collector.poll();
    // The leaderboard carries on for longer than a flag is trusted.
    failFlag = true;
    feed.results = board([car(1, '023', { L: 302 })]);
    feed.modified = clock = START + 120_000;
    await collector.poll();
    expect((await recorded()).at(-1).session).toBeNull();
    if (version === 'an older') await recordedByOldVersion();

    failFlag = false;
    feed.session = { R: 1, F: 'Green', TR: '00:31:00' };
    feed.modified = START + 10_000;
    const restarted = imsaCollector(flaky, () => clock);
    await restarted.poll();
    expect(restarted.current()?.flag).not.toBe('Green');
    expect(restarted.flags()).toMatchObject([{ flag: 'red' }]);
  });

  it('follows the flag while only the leaderboard fails, keeping the last board', async () => {
    const { feed, fetcher } = fakeFeed();
    let failBoard = false;
    const flaky = ((url: string, init: RequestInit) =>
      failBoard && url.includes('RaceResults') ? Promise.reject(new Error('timeout')) : fetcher(url, init)) as typeof fetch;
    let clock = START + 1_000;
    const collector = imsaCollector(flaky, () => clock);
    await collector.poll();
    failBoard = true;
    feed.session = { R: 1, F: 'Red', TR: '00:59:00' };
    feed.modified = clock = START + 20_000;
    await collector.poll();
    expect(collector.current()).toMatchObject({ flag: 'Red', updatedAt: START, flagHeardAt: clock });
    expect(collector.current()?.cars.map((c) => c.number)).toEqual(['023']);
    expect(collector.flags().map((p) => p.flag)).toEqual(['green', 'red']);
    expect((await recorded()).at(-1).session.F).toBe('Red');

    // The same after a restart, from the recorded board.
    feed.session = { R: 1, F: 'Green', TR: '00:58:00' };
    feed.modified = clock = START + 40_000;
    const restarted = imsaCollector(flaky, () => clock);
    await restarted.poll();
    expect(restarted.current()).toMatchObject({ flag: 'Green', updatedAt: START });
    expect(restarted.flags().map((p) => p.flag)).toEqual(['green', 'red', 'green']);

    // Another session's flag says nothing about this board.
    feed.session = { R: 2, F: 'Red', TR: '02:00:00' };
    feed.modified = clock = START + 60_000;
    await restarted.poll();
    expect(restarted.current()?.flag).toBe('Green');

    // A board that has stood for hours doesn't take a flag that is still moving off the screen.
    feed.session = { R: 1, F: 'Red', TR: '00:57:00' };
    feed.modified = clock = START + GONE_AFTER + 60_000;
    await restarted.poll();
    expect(restarted.current()?.flag).toBe('Red');
  });

  it('lets go of a finish when a flag comes back with the clock still running, also after a restart', async () => {
    const { feed, fetcher } = fakeFeed();
    let clock = START + 1_000;
    const collector = imsaCollector(fetcher, () => clock);
    const look = alertDetector();
    const alerts: string[] = [];
    const update = async (to: typeof collector, at: number, F: string, TR: string, L: number) => {
      feed.results = board([car(1, '023', { L })]);
      feed.session = { R: 1, F, TR };
      feed.modified = clock = START + at;
      await to.poll();
      const flag = imsaFlag(to.current()!.flag) as 'green';
      alerts.push(...look({ seriesId: 'weathertech', session: 'Race', isRace: true, flag, asOf: clock, cars: [] }, new Set(), clock).map((a) => a.text));
    };
    await update(collector, 0, 'Green', '20:00:00', 10);
    await update(collector, 10_000, 'Checkered', '19:59:50', 10);
    await update(collector, 20_000, '', '19:59:40', 11);
    expect(collector.current()?.flag).toBe('Checkered');
    await update(collector, 30_000, 'Green', '19:59:30', 12);
    expect(collector.current()).toMatchObject({ flag: 'Green', remaining: '19:59:30' });
    await update(collector, 130_000, 'Red', '19:57:50', 13);
    expect(collector.current()?.flag).toBe('Red');
    expect(alerts).toEqual(['Red flag']);
    // A mistaken chequered flag that is taken back doesn't stop the history.
    expect(collector.flags().map((period) => period.flag)).toEqual(['green', 'checkered', 'green', 'red']);

    const restarted = imsaCollector(fetcher, () => clock);
    await restarted.poll();
    expect(restarted.current()?.flag).toBe('Red');
    await update(restarted, 230_000, 'Green', '19:56:10', 14);
    expect(restarted.current()?.flag).toBe('Green');
    expect(alerts).toEqual(['Red flag', 'Green flag']);
    expect((await recordedRaces())[0]?.board.flag).toBe('Green');
  });

  it.each([['00:00:00', '00:00:00'], ['00:12:00', '00:12:00'], ['00:00:03', '00:00:00']])(
    'stays finished with a flag left flying and the clock stopped at %s then %s', async (atFinish, after) => {
      const { feed, fetcher } = fakeFeed();
      let clock = START + 1_000;
      const collector = imsaCollector(fetcher, () => clock);
      for (const [at, F, TR] of [[0, 'Green', '00:20:00'], [10_000, 'Checkered', atFinish], [20_000, 'Green', after]] as const) {
        feed.session = { R: 1, F, TR };
        feed.modified = clock = START + at;
        await collector.poll();
      }
      expect(collector.current()?.flag).toBe('Checkered');
      expect(collector.flags().map((period) => period.flag)).toEqual(['green', 'checkered']);
      // Nor after a restart, long enough later to count as a gap.
      clock = START + 20 * 60_000;
      const restarted = imsaCollector(fetcher, () => clock);
      await restarted.poll();
      expect(restarted.flags().map((period) => period.flag)).toEqual(['green', 'checkered']);
    });

  it('keeps asking quickly while an unfinished session\'s files stand still', async () => {
    const { fetcher } = fakeFeed();
    let clock = START + 1_000;
    const collector = imsaCollector(fetcher, () => clock);
    await collector.poll();
    clock += 15 * 60_000;
    expect(await collector.poll()).toBe(10_000);
  });

  it('records a flag over an empty board again if writing it failed', async () => {
    const { feed, fetcher } = fakeFeed();
    let clock = START + 1_000;
    const collector = imsaCollector(fetcher, () => clock);
    await collector.poll();
    const kept = await readdir(join(dir, 'imsa'));
    const path = join(dir, 'imsa', kept[0]!);
    const before = await readFile(path);
    await rm(path);
    await mkdir(path);
    feed.results = board([]);
    feed.session = { R: 1, F: 'Red', TR: '00:59:00' };
    feed.modified = clock = START + 20_000;
    await collector.poll();
    await rm(path, { recursive: true });
    await writeFile(path, before);
    await collector.poll();
    expect((await recorded()).at(-1).session.F).toBe('Red');
  });

  it.each(['on a full board', 'on an empty board'])('keeps a finish seen %s through a blank flag and a restart', async (kind) => {
    const { feed, fetcher } = fakeFeed();
    let clock = START + 1_000;
    const collector = imsaCollector(fetcher, () => clock);
    const update = async (at: number, F: string, cars = [car(1, '023')]) => {
      feed.results = board(cars);
      feed.session = { R: 1, F, TR: '00:00:00' };
      feed.modified = clock = START + at;
      await collector.poll();
    };
    await update(0, 'Green');
    const atFinish = kind === 'on a full board' ? undefined : [];
    await update(20_000, 'Checkered', atFinish);
    await update(40_000, '', atFinish);
    expect(collector.current()).toMatchObject({ flag: 'Checkered', cars: [{ number: '023' }] });
    expect((await recordedRaces())[0]?.board.flag).toBe('Checkered');

    feed.down = true;
    const restarted = imsaCollector(fetcher, () => clock + 60_000);
    await restarted.poll();
    expect(restarted.current()).toMatchObject({ flag: 'Checkered', cars: [{ number: '023' }] });
    expect(restarted.flags().map((p) => p.flag)).toEqual(['green', 'checkered']);

    // The next session starts clean.
    feed.down = false;
    feed.results = board([car(1, '023')], 2);
    feed.session = { R: 2, F: '', TR: '01:00:00' };
    feed.modified = clock = START + 120_000;
    await restarted.poll();
    expect(restarted.current()?.flag).toBeNull();
  });

  it('calls a session with the chequered flag finished, not stale', () => {
    expect(liveState('Checker', 3_600_000)).toBe('finished');
    expect(liveState('Green', 5_000)).toBe('live');
  });
});

describe('IMSA live API', () => {
  afterEach(() => vi.restoreAllMocks());

  it('leaves stint history out of /live, serves it per car and compresses replies', async () => {
    const { feed, fetcher } = fakeFeed();
    feed.results = board(Array.from({ length: 40 }, (_, i) => car(i + 1, `${i + 1}`)));
    const collector = imsaCollector(fetcher, () => START + 1_000);
    await collector.poll();
    vi.spyOn(imsaLive, 'current').mockImplementation(collector.current);
    const get = (path: string, headers?: Record<string, string>) => app.request(`/api/v1/series/weathertech${path}`, { headers });

    const { live } = await (await get('/live')).json();
    // An empty list, not a missing one: the iPhone app requires the field.
    expect(live.cars[0].pit).toMatchObject({ stops: 1, history: [] });
    const one = await (await get('/live/cars/1')).json();
    expect(one).toMatchObject({ event: 'Test Track', session: 'WeatherTech Championship - Race', updatedAt: START, number: '1' });
    expect(one.history).toHaveLength(1);
    expect((await get('/live/cars/999')).status).toBe(404);
    expect((await get('/live', { 'Accept-Encoding': 'gzip' })).headers.get('content-encoding')).toBe('gzip');
  });
});

describe('routes right after a restart', () => {
  it.each([
    ['/series/weathertech/flags', { live: { periods: [{ flag: 'green' }] } }],
    ['/series/weathertech/live/cars/023', { number: '023' }],
    ['/battles', { imsa: { battles: [{ classId: 'GTP' }] } }],
  ])('%s answers from the recording', async (path, expected) => {
    const { feed, fetcher } = fakeFeed();
    feed.results = board([car(1, '023'), car(2, '4', { DIC: '0.500', GIC: '0.500' })]);
    feed.modified = Date.now();
    await imsaCollector(fetcher).poll();
    // A server with nothing read yet, as after a restart.
    vi.resetModules();
    (await import('./config')).config.dataDir = dir;
    const fresh = await import('./app');
    const res = await fresh.app.request(`/api/v1${path}`);
    expect(await res.json()).toMatchObject(expected);
  });
});
