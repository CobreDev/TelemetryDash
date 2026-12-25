// Made-up leaderboard updates: how pit flags, stop counts and names might misbehave.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { toLive, type FeedResults } from '../src/data/imsa/live';
import { stintTracker } from '../src/data/imsa/stints';
import { config } from './config';
import { imsaCollector } from './sources/imsaLive';
import { recordedRaces } from './sources/imsaRecordings';

const START = Date.UTC(2027, 0, 30, 19);
const MIN = 60_000;
const elapsed = (ms: number) => new Date(ms).toISOString().slice(11, 19);
const board = (PS: number, P: number, F: string): FeedResults =>
  ({ R: 1, S: 'WeatherTech Championship - Race', E: 'Test Track', B: [{ A: 1, N: '10', C: 'GTP', PIC: 1, F, PS, P, L: 5 }] });

/** A tracker fed `[minutes, stops, inPit, driver]` updates, filling in one every 30 s. */
function run(updates: [number, number, number, string][], tracker = stintTracker(), gaps: [number, number][] = []) {
  for (let i = 0; i < updates.length; i++) {
    const [from, PS, P, F] = updates[i]!;
    const to = updates[i + 1]?.[0] ?? from + 0.01;
    for (let m = from; m < to; m += 0.5) {
      if (gaps.some(([a, b]) => m >= a && m < b)) continue;
      tracker.observe(board(PS, P, F), { R: 1, TT: elapsed(m * MIN) }, START + m * MIN);
    }
  }
  return tracker.info('10')!;
}
const drivers = (info: ReturnType<typeof run>) => info.history.map((s) => [s.number, s.driver, s.text]);

const race: [number, number, number, string][] = [
  [0, 0, 0, 'Ann'], [40, 0, 1, 'Ann'], [41, 1, 0, 'Ann'], // same driver
  [80, 1, 1, 'Ann'], [81, 1, 1, 'Bo'], [82, 2, 0, 'Bo'], // swap, counted on exit
  [100, 2, 0, 'Bo'],
];

describe('IMSA stints', () => {
  it('counts stops, stints, driver changes and time in car', () => {
    const info = run(race);
    expect(info).toMatchObject({ stops: 2, driverChanges: 1, driverChangesComplete: true, missedStints: 0 });
    expect(info.stint).toMatchObject({ driver: 'Bo', since: START + 82 * MIN, text: '18m', startSeen: true });
    expect(info.inCar).toMatchObject({ driver: 'Bo', since: START + 82 * MIN });
    expect(drivers(info)).toEqual([[1, 'Ann', '40m'], [2, 'Ann', '39m'], [3, 'Bo', '18m']]);
    // Median of 40 and 39 minutes after the last exit, 18 minutes in.
    expect(info.nextStop).toMatchObject({ basedOnStints: 2, minutes: 22, estimatedAt: START + 121.5 * MIN });
  });

  it('treats a flickering pit flag as one visit', () => {
    const info = run([[0, 0, 0, 'Ann'], [40, 0, 1, 'Ann'], [40.5, 1, 0, 'Ann'], [41, 1, 1, 'Ann'], [41.5, 1, 0, 'Bo'], [50, 1, 0, 'Bo']]);
    expect(info.history).toHaveLength(2);
    expect(info.stint.since).toBe(START + 41.5 * MIN);
    expect(info.driverChanges).toBe(1);
  });

  it('counts no stop for a drive-through, or a flag that blinks on track', () => {
    const info = run([[0, 0, 0, 'Ann'], [20, 0, 1, 'Ann'], [20.5, 0, 0, 'Ann'], [30, 0, 0, 'Ann']]);
    expect(info).toMatchObject({ stops: 0, stint: { since: START, text: '30m' } });
  });

  it('puts a stint start at the pit exit whether the stop is counted on the way in or before it', () => {
    const counted = run([[0, 0, 0, 'Ann'], [40, 1, 1, 'Ann'], [42, 1, 0, 'Bo'], [50, 1, 0, 'Bo']]);
    expect(counted.stint.since).toBe(START + 42 * MIN);
    expect(counted.history[0]!.text).toBe('40m');
    const early = run([[0, 0, 0, 'Ann'], [40, 1, 0, 'Ann'], [40.5, 1, 1, 'Ann'], [42, 1, 0, 'Bo'], [50, 1, 0, 'Bo']]);
    expect(early.stint.since).toBe(START + 42 * MIN);
  });

  it('keeps the driver through a blank name, and ignores a name that does not hold', () => {
    const info = run([[0, 0, 0, 'Ann'], [10, 0, 0, ''], [12, 0, 0, 'Ann'], [20, 0, 0, 'Zed'], [20.1, 0, 0, 'Ann'], [30, 0, 0, '']]);
    expect(info).toMatchObject({ driverChanges: 0, stint: { driver: 'Ann', since: START }, inCar: { driver: 'Ann', since: START } });
  });

  it('keeps known times across a feed gap with no stop', () => {
    const info = run(race, stintTracker(), [[90, 98]]);
    expect(info.stint).toMatchObject({ since: START + 82 * MIN, startSeen: true });
  });

  it('says when a stop happened during a gap instead of guessing its time', () => {
    const info = run([[0, 0, 0, 'Ann'], [30, 0, 0, 'Ann'], [50, 1, 0, 'Bo'], [60, 1, 0, 'Bo']], stintTracker(), [[30.5, 50]]);
    expect(info.stint).toMatchObject({ since: null, startSeen: false, text: '10m+' });
    expect(info.history.map((s) => s.text)).toEqual(['Not seen', 'Not seen']);
    expect(info.nextStop).toBeNull();
  });

  it('flags missed stints and an incomplete driver count after two stops in a gap', () => {
    const info = run([[0, 0, 0, 'Ann'], [30, 0, 0, 'Ann'], [90, 2, 0, 'Ann'], [95, 2, 0, 'Ann']], stintTracker(), [[30.5, 90]]);
    expect(info).toMatchObject({ stops: 2, missedStints: 1, driverChangesComplete: false });
    expect(info.inCar).toMatchObject({ startSeen: false, text: '5m+' });
  });

  it('does not invent a start when first seen mid-race, until the car next stops', () => {
    const late = run([[120, 3, 0, 'Ann'], [130, 3, 0, 'Ann']]);
    expect(late.stint).toMatchObject({ since: null, text: '10m+' });
    expect(late.inCar).toMatchObject({ since: null, text: '10m+' });
    expect(late.driverChangesComplete).toBe(false);
    const after = run([[120, 3, 0, 'Ann'], [140, 3, 1, 'Ann'], [141, 4, 0, 'Bo'], [150, 4, 0, 'Bo']]);
    expect(after.inCar).toMatchObject({ since: START + 141 * MIN, text: '9m' });
  });

  it('ignores a stop count that only one update reports', () => {
    const info = run([[0, 0, 0, 'Ann'], [20, 9, 0, 'Ann'], [20.5, 0, 0, 'Ann'], [30, 0, 0, 'Ann']]);
    expect(info).toMatchObject({ stops: 0, missedStints: 0, driverChangesComplete: true, stint: { since: START, text: '30m' } });
    expect(drivers(info)).toEqual([[1, 'Ann', '30m']]);
  });

  it('rolls back when a lower stop count holds', () => {
    const info = run([[0, 0, 0, 'Ann'], [20, 9, 0, 'Ann'], [22, 0, 0, 'Ann'], [30, 0, 0, 'Ann']]);
    expect(info).toMatchObject({ stops: 0, missedStints: 0, stint: { since: START, text: '30m' } });
    expect(drivers(info)).toEqual([[1, 'Ann', '30m']]);
  });

  it('records an uncounted driver swap from the last pit exit', () => {
    const info = run([[0, 0, 0, 'Ann'], [40, 0, 1, 'Ann'], [41, 0, 0, 'Bo'], [50, 0, 0, 'Bo']]);
    expect(drivers(info)).toEqual([[1, 'Ann', '40m'], [2, 'Bo', '9m']]);
    expect(info).toMatchObject({ stops: 0, driverChanges: 1, missedStints: 0, inCar: { driver: 'Bo', since: START + 41 * MIN } });
  });

  it('does not credit the old driver\'s time to the new one when the count is late', () => {
    const info = run([[0, 0, 0, 'Ann'], [40, 0, 1, 'Ann'], [41, 0, 0, 'Bo'], [43, 1, 0, 'Bo'], [50, 1, 0, 'Bo']]);
    expect(drivers(info)).toEqual([[1, 'Ann', '40m'], [2, 'Bo', '9m']]);
    expect(info).toMatchObject({ stops: 1, driverChanges: 1, missedStints: 0, stint: { since: START + 41 * MIN } });
  });

  it('marks the start unseen when the driver changes with no pit visit', () => {
    const info = run([[0, 0, 0, 'Ann'], [30, 0, 0, 'Bo'], [40, 0, 0, 'Bo']]);
    expect(info.history.map((s) => [s.driver, s.text])).toEqual([['Ann', 'Not seen'], ['Bo', 'Not seen']]);
    expect(info).toMatchObject({ driverChanges: 1, inCar: { driver: 'Bo', startSeen: false } });
  });

  it('compares same-lap cars by time and lapped cars by laps', () => {
    const car = (PIC: number, L: number, GIC: string) => ({ A: PIC, N: `${PIC}`, C: 'GTD', PIC, L, GIC, F: `D${PIC}` });
    const results = { S: 'WeatherTech Championship - Race', E: 'T', B: [car(1, 100, '--.---'), car(2, 99, '1.200'), car(3, 96, '4.000'), car(4, 95, '1 LAPS')] };
    const [one, two, three, four] = toLive(results, null, START).cars;
    expect(one!.battle).toMatchObject({ ahead: null, behind: { number: '2', gap: '1.200s' } });
    expect(two!.battle).toMatchObject({ ahead: { gap: '1.200s' }, behind: { gap: '3 laps' } });
    expect(three!.battle!.ahead!.gap).toBe('3 laps');
    expect(four!.battle).toMatchObject({ ahead: { gap: '1 lap' }, behind: null });
    expect(toLive({ ...results, S: 'WeatherTech Championship - Practice' }, null, START).cars[1]!.battle).toBeUndefined();
  });
});

describe('IMSA stints across a restart', () => {
  let dir: string;
  const realDir = config.dataDir;
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'td-stints-')); config.dataDir = dir; });
  afterEach(async () => { config.dataDir = realDir; await rm(dir, { recursive: true, force: true }); });

  it('rebuilds the history from the recordings of earlier runs', async () => {
    let now = START;
    let row = board(0, 0, 'Ann');
    const fetcher = (async (url: string) => {
      const body = url.includes('RaceResults') ? row : { R: 1, F: 'Green', TT: elapsed(now - START) };
      return new Response(`cb(${JSON.stringify(body)});`, { headers: { 'last-modified': new Date(now).toUTCString() } });
    }) as unknown as typeof fetch;
    async function drive(collector: ReturnType<typeof imsaCollector>, from: number, to: number, next: FeedResults) {
      row = next;
      for (let m = from; m < to; m += 0.5) {
        now = START + m * MIN;
        await collector.poll();
      }
    }

    const first = imsaCollector(fetcher, () => now);
    await drive(first, 0, 40, board(0, 0, 'Ann'));
    await drive(first, 40, 41, board(0, 1, 'Ann'));
    await drive(first, 41, 50, board(1, 0, 'Bo'));

    now = START + 50 * MIN; // a new run, with its own recording file
    const second = imsaCollector(fetcher, () => now);
    await drive(second, 50, 60, board(1, 0, 'Bo'));
    const pit = second.current()!.cars[0]!.pit!;
    expect(pit).toMatchObject({ stops: 1, driverChanges: 1, inCar: { driver: 'Bo', since: START + 41 * MIN } });
    expect(pit.history.map((s) => s.text)).toEqual(['40m', '18m']);

    const [recorded] = await recordedRaces();
    expect(recorded!.board.cars[0]!.pit!.history.map((s) => s.driver)).toEqual(['Ann', 'Bo']);
  });

  it('does not treat a stalled leaderboard as continuous, live or replayed', async () => {
    let now = START;
    let boardAt = START;
    let row = board(0, 0, 'Ann');
    const fetcher = (async (url: string) => {
      const isBoard = url.includes('RaceResults');
      const body = isBoard ? row : { R: 1, F: 'Green', TT: elapsed(now - START) };
      return new Response(`cb(${JSON.stringify(body)});`, { headers: { 'last-modified': new Date(isBoard ? boardAt : now).toUTCString() } });
    }) as unknown as typeof fetch;
    async function drive(collector: ReturnType<typeof imsaCollector>, from: number, to: number, next?: FeedResults) {
      if (next) row = next;
      for (let m = from; m < to; m += 0.5) {
        now = START + m * MIN;
        if (next) boardAt = now;
        await collector.poll();
      }
    }

    const first = imsaCollector(fetcher, () => now);
    await drive(first, 0, 10, board(0, 0, 'Ann'));
    await drive(first, 10, 20); // only the clock moves
    await drive(first, 20, 30, board(1, 0, 'Bo'));
    expect(first.current()!.cars[0]!.pit!.stint).toMatchObject({ since: null, startSeen: false });

    const second = imsaCollector(fetcher, () => now);
    await drive(second, 30, 31, board(1, 0, 'Bo'));
    expect(second.current()!.cars[0]!.pit!.stint).toMatchObject({ since: null, startSeen: false });
  });
});
