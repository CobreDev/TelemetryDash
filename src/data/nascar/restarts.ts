// What each car did on restarts, from NASCAR's lap times: the running position at the line
// ending the last caution lap against the position one green-flag lap later.
import type { FeedDriverLaps, FeedLap, FeedLapTimes, FeedPitStop } from './feed';

const GREEN = new Set([1, 4, 9]); // green, white, checkered
const CAUTION = new Set([2, 3]); // yellow, red
/** A "green" lap this much slower than a normal one was still behind the pace car. */
const PACE_LAP = 1.25;
/** Behind the leader by more than this share of a pace lap means a lap down. */
const LAPPED = 0.75;

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

export interface RestartResult {
  carNumber: string;
  fullName: string;
  /** The first racing lap after the caution. */
  lap: number;
  /** Position lining up, and after one green-flag lap. */
  from: number;
  to: number;
}

/**
 * Lead-lap cars on every restart through `upTo`. A restart the caution cut short within its
 * first lap isn't one. Left out car by car: laps down, pitted on either lap, didn't complete
 * the lap, or a lap the server had to estimate.
 */
export function restarts(lapTimes: FeedLapTimes, pits: FeedPitStop[], upTo: number): { laps: number[]; results: RestartResult[] } {
  const flag = new Map(lapTimes.flags.map((f) => [f.LapsCompleted, f.FlagState]));
  const cars = lapTimes.laps.map((car: FeedDriverLaps) => {
    const byLap = new Map<number, FeedLap>(car.Laps.map((l) => [l.Lap, l]));
    // Time from the green flag to the end of each lap; a missing lap time ends what's known.
    const elapsed = new Map<number, number>([[0, 0]]);
    for (let lap = 1, total = 0; byLap.get(lap)?.LapTime; lap++) elapsed.set(lap, (total += byLap.get(lap)!.LapTime!));
    return { car, byLap, elapsed };
  });
  const leaderAt = (lap: number) => cars.find((c) => c.byLap.get(lap)?.RunningPos === 1);
  const leaderTime = (lap: number) => leaderAt(lap)?.byLap.get(lap)?.LapTime ?? undefined;
  const normal = median(
    Array.from({ length: upTo }, (_, i) => i + 1)
      .filter((lap) => GREEN.has(flag.get(lap)!) && GREEN.has(flag.get(lap - 1)!))
      .flatMap((lap) => leaderTime(lap) ?? []),
  );

  const laps: number[] = [];
  const results: RestartResult[] = [];
  for (let green = 2; green <= upTo; green++) {
    if (!GREEN.has(flag.get(green)!) || !CAUTION.has(flag.get(green - 1)!)) continue;
    // NASCAR's files flag the last pace lap green (it ends at the green flag); the server's own
    // recording flags it yellow. The lap time tells the two apart.
    const lap = normal !== undefined && (leaderTime(green) ?? 0) > normal * PACE_LAP ? green + 1 : green;
    if (lap > upTo || !GREEN.has(flag.get(lap)!)) continue;
    const leader = leaderAt(lap - 1);
    const pace = leaderTime(lap - 1);
    const leaderElapsed = leader?.elapsed.get(lap - 1);
    if (pace === undefined || leaderElapsed === undefined) continue;
    laps.push(lap);
    for (const { car, byLap, elapsed } of cars) {
      const before = byLap.get(lap - 1);
      const after = byLap.get(lap);
      const at = elapsed.get(lap - 1);
      if (!before || !after || before.Estimated || after.Estimated || at === undefined) continue;
      if (at - leaderElapsed > pace * LAPPED) continue;
      if (pits.some((p) => p.vehicle_number === car.Number && (p.lap_count === lap - 1 || p.lap_count === lap))) continue;
      results.push({ carNumber: car.Number, fullName: car.FullName, lap, from: before.RunningPos, to: after.RunningPos });
    }
  }
  return { laps, results };
}
