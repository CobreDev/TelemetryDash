// Made-up leaderboard updates: how pit flags, stop counts and names might misbehave.
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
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

  it('does not let a reset to zero erase the stops made before it was first seen', () => {
    const info = run([[120, 7, 0, 'Ann'], [130, 0, 0, 'Ann'], [140, 0, 0, 'Ann']]);
    expect(info.stops).toBe(7);
  });

  it('takes back one stop from the first count seen, then counts the next real one', () => {
    const corrected: Parameters<typeof run>[0] = [[120, 7, 0, 'Ann'], [130, 6, 0, 'Ann'], [140, 6, 0, 'Ann']];
    expect(run(corrected).stops).toBe(6);
    expect(run([...corrected, [150, 7, 1, 'Ann'], [151, 7, 0, 'Bo'], [152, 7, 0, 'Bo']]).stops).toBe(7);
  });

  it('corrects a first count that was wrong for only a moment', () => {
    const info = run([[120, 8, 0, 'Ann'], [120.2, 8, 0, 'Ann'], [120.5, 3, 0, 'Ann'], [125, 3, 0, 'Ann']]);
    expect(info.stops).toBe(3);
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

  // Ann, Bo and Cy ran full stints; Dee has been in since 121.
  const long: [number, number, number, string][] = [
    [0, 0, 0, 'Ann'], [40, 0, 1, 'Ann'], [41, 1, 0, 'Bo'], [80, 1, 1, 'Bo'], [81, 2, 0, 'Cy'], [120, 2, 1, 'Cy'], [121, 3, 0, 'Dee'],
  ];
  const seen = [[1, 'Ann', '40m'], [2, 'Bo', '39m'], [3, 'Cy', '39m']];

  it.each([[0, 1], [2, 1], [0, 20], [1, 20]])('keeps every stint when the stop count drops to %i for %i min', (low, minutes) => {
    const dip: typeof long = [...long, [130, low, 0, 'Dee']];
    for (const updates of [[...dip, [130 + minutes - 0.5, low, 0, 'Dee']] as typeof long, [...dip, [130 + minutes, 3, 0, 'Dee'], [155, 3, 0, 'Dee']] as typeof long]) {
      const info = run(updates);
      expect(info).toMatchObject({ stops: 3, driverChanges: 3, driverChangesComplete: true, missedStints: 0, inCar: { driver: 'Dee', since: START + 121 * MIN } });
      expect(drivers(info).slice(0, 3)).toEqual(seen);
    }
  });

  it('follows a stop IMSA takes back for good, but keeps the stint seen from the pit exit', () => {
    const lower = run([...long, [130, 2, 0, 'Dee'], [140, 2, 0, 'Dee']]);
    expect(lower).toMatchObject({ stops: 2, inCar: { driver: 'Dee', since: START + 121 * MIN } });
    expect(drivers(lower)).toEqual([...seen, [4, 'Dee', '19m']]);
    const next = run([...long, [130, 2, 0, 'Dee'], [160, 2, 1, 'Dee'], [161, 3, 0, 'Eve'], [170, 3, 0, 'Eve']]);
    expect(drivers(next)).toEqual([...seen, [4, 'Dee', '39m'], [5, 'Eve', '9m']]);
    // The count coming back that late could be a stop with no pit flag.
    const back = run([...long, [130, 2, 0, 'Dee'], [140, 3, 0, 'Dee'], [150, 3, 0, 'Dee']]);
    expect(back).toMatchObject({ stops: 3, inCar: { driver: 'Dee', startSeen: false } });
    expect(back.history).toHaveLength(4);
  });

  it('goes on recording stops when the feed starts counting again from zero', () => {
    const info = run([...long, [130, 0, 0, 'Dee'], [160, 0, 1, 'Dee'], [161, 1, 0, 'Dee'], [200, 1, 1, 'Dee'], [201, 2, 0, 'Eve'], [210, 2, 0, 'Eve']]);
    expect(drivers(info)).toEqual([...seen, [4, 'Dee', '39m'], [5, 'Dee', '39m'], [6, 'Eve', '9m']]);
    expect(info.stops).toBe(5);
  });

  it('does not take a later stop for the late count of an uncounted driver swap', () => {
    const info = run([[0, 0, 0, 'Ann'], [40, 0, 1, 'Ann'], [41, 0, 0, 'Bo'], [80, 1, 0, 'Bo'], [80.5, 1, 1, 'Bo'], [81.5, 1, 0, 'Bo'], [90, 1, 0, 'Bo']]);
    expect(info.stint).toMatchObject({ since: START + 81.5 * MIN, text: '8m' });
    expect(drivers(info)).toEqual([[1, 'Ann', '40m'], [2, 'Bo', '39m'], [3, 'Bo', '8m']]);
  });

  it('takes a name that comes late as the driver who got in at the stop', () => {
    const late: typeof long = [[0, 0, 0, 'Ann'], [40, 0, 1, 'Ann'], [41, 1, 0, 'Ann'], [42.5, 1, 0, 'Bo']];
    const info = run([...late, [60, 1, 0, 'Bo']]);
    expect(drivers(info)).toEqual([[1, 'Ann', '40m'], [2, 'Bo', '19m']]);
    expect(info).toMatchObject({ driverChanges: 1, driverChangesComplete: true, inCar: { since: START + 41 * MIN } });
    const after = run([...late, [80, 2, 0, 'Bo'], [80.5, 2, 1, 'Bo'], [81.5, 2, 0, 'Bo'], [90, 2, 0, 'Bo']]);
    expect(drivers(after)).toEqual([[1, 'Ann', '40m'], [2, 'Bo', '39m'], [3, 'Bo', '8m']]);
  });

  it('keeps the driver between two feed gaps when the first driver is back', () => {
    const info = run([[0, 0, 0, 'Ann'], [45, 0, 0, 'Bo'], [85, 0, 0, 'Ann'], [90, 0, 0, 'Ann']], stintTracker(), [[35, 45], [75, 85]]);
    expect(info.history.map((s) => [s.driver, s.text])).toEqual([['Ann', 'Not seen'], ['Bo', 'Not seen'], ['Ann', 'Not seen']]);
    expect(info).toMatchObject({ driverChanges: 2, driverChangesComplete: false, inCar: { driver: 'Ann', startSeen: false, text: '5m+' } });
  });

  it('does not stretch a stint over a stop counted in a gap', () => {
    const info = run([[0, 0, 0, 'Ann'], [45, 0, 0, 'Bo'], [85, 1, 0, 'Bo'], [90, 1, 0, 'Bo']], stintTracker(), [[35, 45], [75, 85]]);
    expect(info.stint).toMatchObject({ startSeen: false, text: '5m+' });
  });

  it('keeps a stint that has just begun when the next stop is counted before the pit flag', () => {
    const lapOne = run([[0, 0, 0, 'Ann'], [2, 1, 0, 'Ann'], [2.25, 1, 1, 'Ann'], [3.25, 1, 0, 'Ann'], [20, 1, 0, 'Ann']]);
    expect(drivers(lapOne)).toEqual([[1, 'Ann', '2m'], [2, 'Ann', '16m']]);
    expect(lapOne).toMatchObject({ stops: 1, missedStints: 0, stint: { since: START + 3.25 * MIN } });
    const again = run([[0, 0, 0, 'Ann'], [40, 0, 1, 'Ann'], [41, 1, 0, 'Bo'], [42.75, 2, 0, 'Bo'], [43, 2, 1, 'Bo'], [43.75, 2, 0, 'Bo'], [55, 2, 0, 'Bo']]);
    expect(drivers(again)).toEqual([[1, 'Ann', '40m'], [2, 'Bo', '2m'], [3, 'Bo', '11m']]);
    expect(again).toMatchObject({ stops: 2, driverChanges: 1, driverChangesComplete: true, missedStints: 0 });
  });

  it('renumbers a stint that has just begun when no pit visit follows the count', () => {
    // The driver's name also comes late, while the count is waiting.
    const info = run([[0, 0, 0, 'Ann'], [40, 0, 1, 'Ann'], [41, 1, 0, 'Ann'], [42.5, 2, 0, 'Ann'], [43, 2, 0, 'Bo'], [55, 2, 0, 'Bo']]);
    expect(drivers(info)).toEqual([[1, 'Ann', 'Not seen'], [3, 'Bo', '14m']]);
    expect(info).toMatchObject({ stops: 2, missedStints: 1, driverChangesComplete: false });
  });

  it('gives no time for a stop counted without a pit flag', () => {
    const info = run([[0, 0, 0, 'Ann'], [40, 1, 0, 'Ann'], [50, 1, 0, 'Ann']]);
    expect(info).toMatchObject({ stops: 1, stint: { startSeen: false, text: '8m+' }, nextStop: null });
    expect(drivers(info)).toEqual([[1, 'Ann', 'Not seen'], [2, 'Ann', 'Not seen']]);
  });

  it('doubts a stint with a long pit visit that is never counted', () => {
    const info = run([[0, 0, 0, 'Ann'], [40, 0, 1, 'Ann'], [42, 0, 0, 'Ann'], [60, 0, 0, 'Ann']]);
    expect(info).toMatchObject({ stops: 0, driverChangesComplete: false, stint: { startSeen: false, text: '18m+' }, inCar: { startSeen: false } });
  });

  it('does not time a stop from a drive-through when the count could be for an earlier stop', () => {
    const info = run([[0, 0, 0, 'Ann'], [40, 0, 1, 'Ann'], [41, 0, 0, 'Bo'], [70, 1, 0, 'Bo'], [70.5, 1, 1, 'Bo'], [71, 1, 0, 'Bo'], [80, 1, 0, 'Bo']]);
    expect(info).toMatchObject({ stint: { startSeen: false }, inCar: { driver: 'Bo', startSeen: false } });
    expect(info.history[1]!.text).toBe('Not seen');
  });

  it('holds back a driver who changes with no pit visit', () => {
    const during = run([[0, 0, 0, 'Ann'], [30, 0, 0, 'Bo'], [32, 0, 0, 'Bo']]);
    expect(during).toMatchObject({ driverChangesComplete: false, inCar: null });
    const back = run([[0, 0, 0, 'Ann'], [30, 0, 0, 'Bo'], [32, 0, 0, 'Ann'], [40, 0, 0, 'Ann']]);
    expect(back).toMatchObject({ driverChanges: 0, driverChangesComplete: true, inCar: { driver: 'Ann', since: START } });
    // The next driver named shortly before the car comes in.
    const early = run([[0, 0, 0, 'Ann'], [39, 0, 0, 'Bo'], [40, 0, 1, 'Bo'], [41, 1, 0, 'Bo'], [50, 1, 0, 'Bo']]);
    expect(drivers(early)).toEqual([[1, 'Ann', '40m'], [2, 'Bo', '9m']]);
  });

  it('does not time a stint from a pit flag that stuck on while the car kept lapping', () => {
    const tracker = stintTracker();
    for (let m = 0; m <= 90; m += 0.5) {
      const PS = m < 41 ? 0 : 1;
      const results = board(PS, m >= 40 && m < 80 ? 1 : 0, 'Ann');
      results.B![0]!.L = Math.floor(m / 2);
      tracker.observe(results, { R: 1, TT: elapsed(m * MIN) }, START + m * MIN);
    }
    expect(tracker.info('10')!.stint).toMatchObject({ startSeen: false, text: '10m+' });
  });

  it('treats a car missing from the leaderboard as a gap for that car', () => {
    const tracker = stintTracker();
    for (let m = 0; m <= 60; m += 0.5) {
      const results = board(m < 45 ? 0 : 1, 0, m < 45 ? 'Ann' : 'Bo');
      if (m > 30 && m < 45) results.B = [];
      tracker.observe(results, { R: 1, TT: elapsed(m * MIN) }, START + m * MIN);
    }
    expect(tracker.info('10')!.history.map((s) => s.text)).toEqual(['Not seen', 'Not seen']);
  });

  it('does not believe the first stop count or clock reading alone', () => {
    const first = run([[300, 0, 0, 'Ann'], [300.5, 7, 0, 'Ann'], [310, 7, 0, 'Ann']]);
    expect(first).toMatchObject({ stops: 7, driverChangesComplete: false, stint: { startSeen: false } });
    expect(run([[300, 0, 0, 'Ann'], [310, 0, 0, 'Ann']]).stint).toMatchObject({ startSeen: false, text: '10m+' });
    const tracker = stintTracker();
    tracker.observe(board(0, 0, 'Ann'), { R: 1, TT: '05:00:00' }, START);
    expect(run([[0.5, 0, 0, 'Ann'], [20, 0, 0, 'Ann']], tracker).stint).toMatchObject({ since: START, text: '20m' });
  });

  it('starts the first stint at the green flag for a car that waited in the pits', () => {
    const tracker = stintTracker();
    for (let m = -20; m < 0; m += 0.5) tracker.observe(board(0, 1, m < -5 ? 'Zed' : 'Ann'), { R: 1, TT: '00:00:00' }, START + m * MIN);
    expect(run([[0, 0, 0, 'Ann'], [30, 0, 0, 'Ann']], tracker)).toMatchObject({ driverChanges: 0, inCar: { driver: 'Ann', since: START } });
  });

  it('never calls a time certain that is not, whatever glitches come', () => {
    // A real race with random faults: any start called certain must be a real pit exit.
    let seed = 1;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const names = ['Ann', 'Bo', 'Cy', 'Dee'];
    let certain = 0;
    const wrong: string[] = [];
    for (let round = 0; round < 200; round++) {
      const tracker = stintTracker();
      const polled = stintTracker(); // sent every update twice, as polling an unchanged file does
      const from = random() * 200;
      const until = from + (random() < 0.5 ? 0.4 : random() * 15);
      const fault = Math.floor(random() * 5);
      const bad = Math.floor(random() * 6);
      for (let m = 0; m <= 220; m += 1 / 6) {
        const lap = Math.floor(m / 41);
        const pit = m - lap * 41 >= 40; // in the pits for the last minute of each 41
        let PS = lap;
        let P = pit ? 1 : 0;
        let F = names[lap % 4]!;
        if (m >= from && m < until) {
          if (fault === 0) PS = bad;
          if (fault === 1) P = 0;
          if (fault === 2) F = names[bad % 4]!;
          if (fault === 3) continue;
          if (fault === 4) F = '';
        }
        const at = START + Math.round(m * 60) * 1000;
        const update = [board(PS, P, F), { R: 1, TT: elapsed(at - START) }, at] as const;
        for (const each of [tracker, polled, polled]) each.observe(...update);
        if (Math.round(m * 6) % 6 || pit || m - lap * 41 < 5 || (m >= from && m < until + 5)) continue;
        const info = tracker.info('10')!;
        const what = `round ${round}: fault ${fault} (${bad}) ${from}-${until}, at ${m}`;
        for (const time of [info.stint, info.inCar]) {
          if (!time?.startSeen) continue;
          certain++;
          if (Math.abs(time.since! - START - lap * 41 * MIN) >= MIN) wrong.push(`${what}: start`);
        }
        for (const s of info.history) {
          if (s.current || s.seconds === null) continue;
          const real = Math.round((s.startedAt! - START) / MIN / 41);
          if (Math.abs(s.startedAt! - START - real * 41 * MIN) >= MIN || Math.abs(s.seconds - 40 * 60) >= 60) wrong.push(`${what}: stint ${s.number}`);
          if (s.driver && s.driver !== names[real % 4]) wrong.push(`${what}: driver of ${s.number}`);
        }
      }
      expect(polled.info('10')).toEqual(tracker.info('10'));
    }
    expect(wrong).toEqual([]);
    expect(certain).toBeGreaterThan(50_000);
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

  it('shows the checked stop count on the board and in the recording, not one bad update', async () => {
    let now = START;
    let row = board(1, 0, 'Ann');
    const fetcher = (async (url: string) => {
      const body = url.includes('RaceResults') ? row : { R: 1, F: 'Green', TT: elapsed(now - START) };
      return new Response(`cb(${JSON.stringify(body)});`, { headers: { 'last-modified': new Date(now).toUTCString() } });
    }) as unknown as typeof fetch;
    const collector = imsaCollector(fetcher, () => now);
    for (const stops of [1, 1, 8]) {
      row = board(stops, 0, 'Ann');
      now += MIN / 2;
      await collector.poll();
    }
    expect(collector.current()!.cars[0]).toMatchObject({ pitStops: 1, pit: { stops: 1 } });
    expect((await recordedRaces())[0]!.board.cars[0]!.pitStops).toBe(1);
  });

  it('restores from the earlier run when the newest file holds no complete line', async () => {
    let now = START;
    const fetcher = (async (url: string) => {
      const body = url.includes('RaceResults') ? board(0, 0, 'Ann') : { R: 1, F: 'Green', TT: elapsed(now - START) };
      return new Response(`cb(${JSON.stringify(body)});`, { headers: { 'last-modified': new Date(now).toUTCString() } });
    }) as unknown as typeof fetch;
    const first = imsaCollector(fetcher, () => now);
    await first.poll();
    now = START + MIN;
    await first.poll();
    const [file] = await readdir(join(dir, 'imsa'));
    await writeFile(join(dir, 'imsa', file!.replace(/\d{14}(?=\.jsonl)/, '29991231235959')), 'cut off');

    const second = imsaCollector((async () => { throw new Error('offline'); }) as typeof fetch, () => now);
    await second.poll();
    expect(second.current()).toMatchObject({ updatedAt: START + MIN, cars: [{ pit: { inCar: { driver: 'Ann' } } }] });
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

describe('IMSA partial boards', () => {
  const car = (PIC: number, extra = {}) => ({ A: PIC, N: `${PIC}`, C: 'GTP', PIC, F: `D${PIC}`, L: 325, ...extra });
  const live = (...B: object[]) => toLive({ S: 'WeatherTech Championship - Race', E: 'T', B }, null, START).cars;

  it('pairs only neighbouring class positions', () => {
    const [second, fourth] = live(car(2), car(4, { GIC: '1.200' }));
    expect(second!.battle).toMatchObject({ ahead: null, behind: null, behindUnknown: true });
    expect(fourth!.battle).toMatchObject({ ahead: null, behind: null });
  });

  it('leaves a missing lap count unknown, with no gap worked out from it', () => {
    const [one, two] = live(car(1), car(2, { L: undefined, GIC: '1.200' }));
    expect(two!.laps).toBeNull();
    expect(one!.battle!.behind!.gap).toBe('1.200s');
    expect(live(car(1), car(2, { L: undefined }))[1]!.battle!.ahead!.gap).toBeNull();
  });
});
