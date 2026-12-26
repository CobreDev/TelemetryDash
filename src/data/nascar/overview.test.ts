import { describe, expect, it } from 'vitest';
import type { FeedLapTimes, FeedPitStop, FeedRaceResult, FeedWeekendRace } from './feed';
import { buildFinish, postedResults } from './overview';

/** Each car's lap times from lap 1 (null: the lap isn't in the file) and running position on its last lap. */
const file = (cars: Record<string, { times: (number | null)[]; pos: number }>): FeedLapTimes => ({
  flags: [],
  laps: Object.entries(cars).map(([Number, { times, pos }]) => ({
    Number, FullName: `Driver ${Number}`,
    Laps: [{ Lap: 0, LapTime: null, RunningPos: 1 }, ...times.flatMap((LapTime, i) => (LapTime === null ? [] : [{ Lap: i + 1, LapTime, RunningPos: pos }]))],
  })),
});
const result = (car_number: string, finishing_position: number, laps_completed: number, more: Partial<FeedRaceResult> = {}) =>
  ({ car_number, finishing_position, laps_completed, finishing_status: 'Running', diff_time: 0, ...more }) as FeedRaceResult;
const laps = (n: number, time = 30) => Array.from({ length: n }, () => time);
const table = (rows: ReturnType<typeof buildFinish>) => rows.map((r) => [r.position, r.carNumber, r.lapsDown, r.out, r.gapToLeader]);

// Car 2's laps add up to less time than the winner's: the drift that used to put it first.
const cars = {
  '2': { times: laps(20, 29.9), pos: 2 },
  '1': { times: laps(20), pos: 1 },
  '4': { times: laps(19, 31), pos: 3 },
  '3': { times: laps(8), pos: 1 }, // led, then crashed
};

describe('finished race order', () => {
  it("is NASCAR's results, whatever the lap times say", () => {
    const rows = buildFinish(file(cars), [], 20, [
      result('1', 1, 20), result('2', 2, 20, { diff_time: 1250 }), result('3', 3, 8, { finishing_status: 'Accident' }), result('4', 4, 19),
      result('9', 0, 0), // didn't qualify
    ]);
    expect(table(rows)).toEqual([[1, '1', 0, false, 0], [2, '2', 0, false, 1.25], [3, '3', 12, true, null], [4, '4', 1, false, null]]);
    expect(rows[1]!.interval).toBe(1.25);
  });

  it('lists every classified car, also one the lap file lacks', () => {
    const { '1': _winner, ...partial } = cars;
    const rows = buildFinish(file(partial), [], 20, [result('1', 1, 20, { driver_fullname: 'Driver 1' }), result('2', 2, 20, { diff_time: 1250 })]);
    expect(rows.slice(0, 2).map((r) => [r.position, r.carNumber, r.fullName, r.lapsDown, r.gapToLeader])).toEqual([[1, '1', 'Driver 1', 0, 0], [2, '2', 'Driver 2', 0, 1.25]]);
  });

  it('before the results, never puts a car that stopped on the last lap ahead of the winner', () => {
    const wreck = { '1': { times: laps(19), pos: 1 }, '7': { times: laps(20), pos: 1 } };
    expect(buildFinish(file(wreck), [], 20).map((r) => r.carNumber)).toEqual(['7', '1']);
  });

  it('gives no gap to a car disqualified or without a time', () => {
    const rows = buildFinish(file(cars), [], 20, [result('1', 1, 20), result('4', 2, 20), result('2', 4, 20, { diff_time: 100, disqualified: true }), result('3', 3, 8)]);
    expect(rows.map((r) => [r.carNumber, r.gapToLeader, r.interval])).toEqual([['1', 0, null], ['4', null, null], ['3', null, null], ['2', null, null]]);
  });

  it('before the results, is laps then running position, without gaps', () => {
    expect(table(buildFinish(file(cars), [], 20))).toEqual([[1, '1', 0, false, 0], [2, '2', 0, false, null], [3, '4', 1, false, null], [4, '3', 12, true, null]]);
  });

  it('copes with laps missing from the file', () => {
    const holes = Object.fromEntries(Object.entries(cars).map(([n, c]) => [n, { ...c, times: c.times.map((t, i) => (i >= 10 && i < 14 ? null : t)) }]));
    expect(table(buildFinish(file(holes), [], 20)).map((r) => r.slice(1, 4))).toEqual([['1', 0, false], ['2', 0, false], ['4', 1, false], ['3', 12, true]]);
    // The file stops at lap 20 of 25: the last lap isn't known, the order is.
    const short = buildFinish(file(cars), [], 25, [result('2', 1, 25), result('1', 2, 25, { diff_time: 500 }), result('4', 3, 24), result('3', 4, 8)]);
    expect(short.map((r) => [r.carNumber, r.lapsCompleted, r.lapsDown, r.lastLapTime])).toEqual([['2', 25, 0, null], ['1', 25, 0, null], ['4', 24, 1, null], ['3', 8, 17, 30]]);
  });

  it("doesn't count the trip down pit road after the flag as a stop", () => {
    const stop = (lap: number) => ({ vehicle_number: '1', lap_count: lap, leader_lap: lap }) as FeedPitStop;
    expect(buildFinish(file(cars), [stop(12), stop(20)], 20)[0]!.lapsSincePit).toBe(8);
  });
});

describe('posted results', () => {
  const race = (laps_completed: number, margin_of_victory = '1.250') => ({ margin_of_victory, results: [result('1', 1, laps_completed)] }) as FeedWeekendRace;
  it('are used only once they cover the whole race', () => {
    expect(postedResults(race(20), 20)).toHaveLength(1);
    expect(postedResults(race(20), 21)).toHaveLength(1); // the file has the lap back to the pits
    expect(postedResults(race(25), 20)).toHaveLength(1); // the file stops short
    expect(postedResults(race(12), 20)).toBeUndefined(); // a copy from mid-race
    expect(postedResults(race(20, ''), 20)).toBeUndefined();
    expect(postedResults({ results: [result('1', 0, 0)] } as unknown as FeedWeekendRace, 20)).toBeUndefined();
    expect(postedResults(undefined, 20)).toBeUndefined();
  });
});
