import { describe, expect, it } from 'vitest';
import { buildOverview } from './overview';
import { applySnapshot, backfillFromLapTimes, needsBackfill, toLapTimes, type FeedLiveSnapshot } from './live';

const snap = (lap: number, flag: number, cars: [string, number, number, number][]): FeedLiveSnapshot => ({
  series_id: 3, race_id: 5688, run_id: 1, run_name: 'Race', run_type: 3, lap_number: lap, laps_in_race: 134,
  flag_state: flag, track_name: 'Charlotte Motor Speedway',
  vehicles: cars.map(([num, laps, elapsed, last]) => ({
    vehicle_number: num,
    driver: { driver_id: 1, full_name: `Driver ${num}`, first_name: 'D', last_name: num },
    running_position: 1, laps_completed: laps, last_lap_time: last, last_lap_speed: 175, vehicle_elapsed_time: elapsed, status: 1,
  })),
});

describe('live collector', () => {
  it('swaps estimated laps and unseen flags for the official lap times', () => {
    let s = applySnapshot(null, snap(0, 1, [['1', 0, 0, 0]]), 1);
    s = applySnapshot(s, snap(1, 1, [['1', 1, 31, 31]]), 2);
    s = applySnapshot(s, snap(4, 2, [['1', 4, 130, 34]]), 3); // laps 2-4 missed (restart)
    expect(needsBackfill(s)).toBe(true);
    const official = {
      flags: [{ LapsCompleted: 0, FlagState: 8 }, { LapsCompleted: 1, FlagState: 1 }, { LapsCompleted: 2, FlagState: 1 }, { LapsCompleted: 3, FlagState: 2 }, { LapsCompleted: 4, FlagState: 2 }],
      laps: [{ Number: '1', FullName: 'Driver 1', Laps: [{ Lap: 0, LapTime: null, RunningPos: 1 }, { Lap: 1, LapTime: 31.2, RunningPos: 1 }, { Lap: 2, LapTime: 31.5, LapSpeed: '171.4', RunningPos: 1 }, { Lap: 3, LapTime: 33, RunningPos: 2 }, { Lap: 4, LapTime: 34.5, RunningPos: 2 }] }],
    };
    const filled = backfillFromLapTimes(s, official);
    const laps = toLapTimes(filled).laps[0]!.Laps.slice(1);
    // Lap 1 was recorded exactly, so it stays; 2-4 become official and exact.
    expect(laps.map((l) => [l.Lap, l.LapTime, l.Estimated ?? false])).toEqual([[1, 31, false], [2, 31.5, false], [3, 33, false], [4, 34.5, false]]);
    expect(toLapTimes(filled).flags.slice(1).map((f) => f.FlagState)).toEqual([1, 1, 2, 2]);
    expect(needsBackfill(filled)).toBe(false);
  });

  it.each([['no time', 9999.999, [31, 33, 33, 34.5]], ['the wait in it', 1000, [31, 31.5, 1000, 34.5]]])(
    'keeps recording after filling in a red-flag lap that has %s', (_name, red, times) => {
      let s = applySnapshot(null, snap(1, 1, [['1', 1, 31, 31]]), 1);
      s = applySnapshot(s, snap(4, 1, [['1', 4, 130, 34.5]]), 2); // laps 2-4 missed, the feed's clock stopped for the red
      const lap = (Lap: number, LapTime: number) => ({ Lap, LapTime, RunningPos: 1 });
      s = backfillFromLapTimes(s, { flags: [], laps: [{ Number: '1', FullName: 'Driver 1', Laps: [lap(1, 31), lap(2, red > 9000 ? 33 : 31.5), lap(3, red), lap(4, 34.5)] }] });
      expect(s.cars['1']!.laps.map((l) => l.time)).toEqual(times);
      s = applySnapshot(s, snap(5, 1, [['1', 5, 161, 31]]), 3);
      expect(s.cars['1']!.laps.at(-1)).toMatchObject({ lap: 5, time: 31, estimated: false });
    });

  it('orders the field by starting position before the green', () => {
    const pre = snap(0, 2, [['1', 0, 0, 0], ['9', 0, 0, 0], ['24', 0, 0, 0]]);
    pre.vehicles.forEach((v, i) => (v.running_position = [3, 1, 2][i]!));
    const s = applySnapshot(null, pre, 1);
    expect(buildOverview(toLapTimes(s), [], 0).map((r) => r.carNumber)).toEqual(['9', '24', '1']);
  });

  it('takes the starting spot from the feed, even when joining after the green', () => {
    const mid = snap(5, 1, [['1', 5, 150, 30], ['9', 5, 151, 30]]);
    mid.vehicles[0]!.starting_position = 2;
    mid.vehicles[1]!.starting_position = 1;
    expect(toLapTimes(applySnapshot(null, mid, 1)).laps.map((c) => c.Laps[0]!.RunningPos)).toEqual([2, 1]);
  });

  it("uses NASCAR's best lap for a lap it only estimated", () => {
    let s = applySnapshot(null, snap(1, 1, [['1', 1, 31, 31]]), 1);
    const back = snap(4, 1, [['1', 4, 124, 31]]); // laps 2-4 run while down
    Object.assign(back.vehicles[0]!, { best_lap: 3, best_lap_time: 30.2, best_lap_speed: 179.1 });
    s = applySnapshot(s, back, 2);
    const laps = toLapTimes(s).laps[0]!.Laps.slice(1);
    expect(laps.map((l) => [l.Lap, l.Estimated ?? false])).toEqual([[1, false], [2, true], [3, false], [4, true]]);
    expect(laps[2]).toMatchObject({ LapTime: 30.2, LapSpeed: '179.1' });
  });

  it('counts laps the cars behind completed after the leader crossed (live)', () => {
    let s = applySnapshot(null, snap(0, 1, [['5', 0, 0, 0], ['45', 0, 0, 0]]), 1);
    s = applySnapshot(s, snap(1, 1, [['5', 1, 30, 30], ['45', 1, 30.8, 30.8]]), 2);
    const lt = toLapTimes(s);
    expect(buildOverview(lt, [], 1).map((r) => [r.lapsCompleted, r.gapToLeader])).toEqual([[1, 0], [1, expect.closeTo(0.8)]]);
  });

  it("live order and gaps are NASCAR's, even when summed lap times disagree", () => {
    // Car 98's recorded laps sum to less time than 77's, but NASCAR has 77 leading.
    const s = applySnapshot(null, snap(2, 1, [['77', 2, 61, 31], ['98', 2, 60, 30], ['4', 1, 40, 40]]), 1);
    const feed = new Map([
      ['77', { position: 1, gap: 0 }],
      ['98', { position: 2, gap: 0.88 }],
      ['4', { position: 3, gap: -1 }],
    ]);
    const order = buildOverview(toLapTimes(s), [], 2, new Set(), feed);
    expect(order.map((r) => [r.carNumber, r.gapToLeader, r.lapsDown])).toEqual([['77', 0, 0], ['98', 0.88, 0], ['4', null, 1]]);
    expect(order[1]!.interval).toBeCloseTo(0.88);
  });

  it('keeps a red flag on its lap when the caution resumes', () => {
    let s = applySnapshot(null, snap(10, 2, [['1', 10, 400, 60]]), 1);
    s = applySnapshot(s, snap(10, 3, [['1', 10, 400, 60]]), 2); // red during lap 11
    s = applySnapshot(s, snap(10, 2, [['1', 10, 400, 60]]), 3); // lifted, still lap 11
    expect(s.flags[11]).toBe(3);
  });

  it('marks flags unknown across a recording gap when the flag changed during it', () => {
    let s = applySnapshot(null, snap(0, 2, [['1', 0, 0, 0]]), 1); // lap 1 seen yellow
    s = applySnapshot(s, snap(5, 1, [['1', 5, 160, 31]]), 2); // back at lap 6, green: laps 2-5 unseen
    expect(toLapTimes(s).flags.slice(1).map((f) => f.FlagState)).toEqual([2, 8, 8, 8, 8]);
    s = applySnapshot(null, snap(0, 1, [['1', 0, 0, 0]]), 1);
    s = applySnapshot(s, snap(3, 1, [['1', 3, 93, 31]]), 2); // same flag both sides: carried
    expect(toLapTimes(s).flags.slice(1).map((f) => f.FlagState)).toEqual([1, 1, 1]);
  });

  it('records exact laps as they complete and splits missed laps evenly', () => {
    let s = applySnapshot(null, snap(0, 1, [['1', 0, 0, 0]]), 1000);
    s = applySnapshot(s, snap(1, 1, [['1', 1, 31, 31]]), 2000);
    s = applySnapshot(s, snap(1, 1, [['1', 1, 31, 31]]), 3000); // no change
    expect(s.updatedAt).toBe(2000);
    s = applySnapshot(s, snap(4, 2, [['1', 4, 130, 34]]), 4000); // missed laps 2-3
    const laps = toLapTimes(s).laps[0]!.Laps.slice(1);
    expect(laps.map((l) => [l.Lap, l.LapTime, l.Estimated ?? false])).toEqual([
      [1, 31, false], [2, 33, true], [3, 33, true], [4, 33, true],
    ]);
    // Cumulative time stays exact even when laps are estimated.
    expect(laps.reduce((a, l) => a + l.LapTime!, 0)).toBe(130);
  });

  it('carries flags forward and starts over when the session changes', () => {
    let s = applySnapshot(null, snap(0, 1, [['1', 0, 0, 0]]), 1);
    s = applySnapshot(s, snap(1, 1, [['1', 1, 31, 31]]), 2);
    s = applySnapshot(s, snap(2, 2, [['1', 2, 70, 39]]), 3);
    expect(toLapTimes(s).flags.slice(1).map((f) => f.FlagState)).toEqual([1, 1]);
    expect(s.flags[3]).toBe(2);
    const next = applySnapshot(s, { ...snap(0, 1, [['1', 0, 0, 0]]), run_id: 2 }, 4);
    expect(Object.keys(next.cars['1']!.laps)).toHaveLength(0);
  });
});

import { easternToEpoch, withRaceLength, type FeedRace } from './feed';
describe('withRaceLength', () => {
  const race = { scheduled_laps: 167, stage_1_laps: 30, stage_2_laps: 30, stage_3_laps: 107, stage_4_laps: null } as FeedRace;
  it('uses the live length and fits the final stage to it', () => {
    expect(withRaceLength(race, 134)).toMatchObject({ scheduled_laps: 134, stage_1_laps: 30, stage_2_laps: 30, stage_3_laps: 74 });
    expect(withRaceLength(race, 170)).toMatchObject({ scheduled_laps: 170, stage_3_laps: 110 }); // overtime
    expect(withRaceLength(race, 167)).toBe(race);
  });
});

describe('easternToEpoch', () => {
  it('reads schedule times as US Eastern, with daylight saving', () => {
    expect(new Date(easternToEpoch('2026-10-11T15:00:00')).toISOString()).toBe('2026-10-11T19:00:00.000Z'); // EDT
    expect(new Date(easternToEpoch('2026-02-15T14:30:00')).toISOString()).toBe('2026-02-15T19:30:00.000Z'); // EST
  });
});
