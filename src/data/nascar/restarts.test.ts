import { describe, expect, it } from 'vitest';
import type { FeedLapTimes, FeedPitStop } from './feed';
import { restarts } from './restarts';

// Laps 1-3 green, 4-5 caution, lap 6 is flagged green but is the last pace lap (NASCAR's files),
// lap 7 is the restart.
const FLAGS = [8, 1, 1, 1, 2, 2, 1, 1, 1];
const times = (lap: number) => (lap >= 4 && lap <= 6 ? 90 : 30);
function race(flags = FLAGS, lapTime = times): FeedLapTimes {
  // Position by lap: car 1 leads and drops to third on the restart; car 3 goes from third to first.
  const car = (Number: string, before: number, after: number, behind = 0) => ({
    Number,
    FullName: `Driver ${Number}`,
    Laps: flags.map((_, Lap) => ({
      Lap,
      LapTime: Lap ? lapTime(Lap) + (Lap === 1 ? behind : 0) : null,
      RunningPos: Lap >= 7 ? after : before,
    })),
  });
  return {
    flags: flags.map((FlagState, LapsCompleted) => ({ LapsCompleted, FlagState })),
    laps: [car('1', 1, 3), car('2', 2, 2, 0.2), car('3', 3, 1, 0.4), car('4', 4, 4, 95)],
  };
}
const gains = (lapTimes: FeedLapTimes, pits: FeedPitStop[] = [], upTo = 8) =>
  restarts(lapTimes, pits, upTo).results.map((r) => [r.carNumber, r.from - r.to]);
const stop = (vehicle_number: string, lap_count: number) => ({ vehicle_number, lap_count }) as FeedPitStop;

describe('restarts', () => {
  it('measures the first racing lap, past the pace lap flagged green, lead lap only', () => {
    expect(restarts(race(), [], 8).laps).toEqual([7]);
    expect(gains(race())).toEqual([['1', -2], ['2', 0], ['3', 2]]); // car 4 is a lap down
  });

  it('measures the first green lap where the pace lap is flagged caution (the live recording)', () => {
    const live = race([8, 1, 1, 1, 2, 2, 2, 1, 1]);
    expect(restarts(live, [], 8).laps).toEqual([7]);
  });

  it('waits for the racing lap, and skips one the caution cut short', () => {
    expect(restarts(race(), [], 6).laps).toEqual([]);
    expect(restarts(race([8, 1, 1, 1, 2, 2, 1, 2, 2]), [], 8).laps).toEqual([]);
  });

  it('leaves out a car that pitted, or whose lap was estimated', () => {
    expect(gains(race(), [stop('1', 6), stop('2', 4)])).toEqual([['2', 0], ['3', 2]]);
    const lapTimes = race();
    lapTimes.laps[2]!.Laps[7]!.Estimated = true;
    expect(gains(lapTimes).map(([n]) => n)).toEqual(['1', '2']);
  });
});
