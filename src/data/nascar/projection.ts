// Projected finish: an estimate of where each running car ends up, from where it runs, where it
// has been running and its pace. The weights were set on the 2026 races and tested on others
// with scripts/check-projection.mts; DESIGN.md has the errors. It's only offered where those
// were small enough to be worth reading.
import { isPointsRace } from './feed';
import type { FeedLapTimes, FeedPitStop, FeedRace } from './feed';
import type { OverviewEntry } from './overview';
import { computePace } from './pace';

/** Share of the race that must be run: before this the average miss on unseen races is over 5 places. */
export const PROJECT_FROM = 0.75;
/** How fast the running order takes over as the laps run out. */
const RUNNING_ORDER = 3;
/** "Lately" is this share of the race's length. */
const RECENT = 0.1;
/** Places a lap down is worth. */
const LAP_DOWN = 3;
/** Running cars that need a pace score. */
const MIN_PACED = 0.5;

export interface ProjectedCar {
  carNumber: string;
  position: number;
  projected: number;
}

/** Why there's no projection; `null` when there is one. */
export type NoProjection = 'too-early' | 'restrictor-plate' | 'exhibition' | 'not-enough-data' | 'finished' | null;

/**
 * The running cars in projected order. Early on, half the weight is pace and half the average
 * running position lately (which sees through a round of pit stops); the running order takes
 * over towards the end. A car that's out is left out: its place only depends on the others.
 */
export function projectFinish(order: OverviewEntry[], lapTimes: FeedLapTimes, pits: FeedPitStop[], atLap: number, totalLaps: number): ProjectedCar[] | null {
  const running = order.filter((e) => !e.out);
  const paced = computePace(lapTimes, pits, atLap).results.filter((r) => r.paceScore !== null).sort((a, b) => a.paceScore! - b.paceScore!);
  const inRace = new Set(running.map((e) => e.carNumber));
  const paceRank = new Map(paced.filter((r) => inRace.has(r.carNumber)).map((r, i) => [r.carNumber, i + 1]));
  if (!running.length || paceRank.size < running.length * MIN_PACED) return null;

  const laps = new Map(lapTimes.laps.map((c) => [c.Number, c.Laps]));
  const weight = Math.min(1, RUNNING_ORDER * (1 - atLap / totalLaps));
  const scored = running.map((e, i) => {
    const recent = (laps.get(e.carNumber) ?? []).filter((l) => l.Lap >= 1 && l.Lap <= atLap && l.RunningPos > 0).slice(-Math.round(totalLaps * RECENT));
    const lately = recent.length ? recent.reduce((a, l) => a + l.RunningPos, 0) / recent.length : i + 1;
    // Too few clean laps to rate usually means trouble.
    const pace = paceRank.get(e.carNumber) ?? running.length * 0.75;
    return { e, score: (1 - weight) * e.position + (weight * (pace + lately)) / 2 + LAP_DOWN * e.lapsDown };
  });
  return scored
    .sort((a, b) => a.score - b.score || a.e.position - b.e.position)
    .map(({ e }, i) => ({ carNumber: e.carNumber, position: e.position, projected: i + 1 }));
}

/** Whether this race can be projected now. */
export function noProjection(race: Pick<FeedRace, 'race_type_id' | 'restrictor_plate'>, atLap: number, totalLaps: number): NoProjection {
  if (atLap >= totalLaps) return 'finished';
  if (!isPointsRace(race)) return 'exhibition';
  if (race.restrictor_plate) return 'restrictor-plate';
  return atLap < totalLaps * PROJECT_FROM ? 'too-early' : null;
}

/** Finish less projection, 10th and 90th percentile over the 2026 races, by how much is left and projected place. */
const SPREAD: Record<string, [number, number]> = {
  'early-front': [-3, 13], 'early-middle': [-7, 8], 'early-back': [-7, 2],
  'late-front': [-2, 10], 'late-middle': [-6, 6], 'late-back': [-5, 2],
  'end-front': [-2, 4], 'end-middle': [-4, 3], 'end-back': [-2, 2],
};

/** Which row of `SPREAD` a projection uses. */
export function rangeBand(projected: number, atLap: number, totalLaps: number): string {
  const left = 1 - atLap / totalLaps;
  return `${left > 0.175 ? 'early' : left > 0.075 ? 'late' : 'end'}-${projected <= 10 ? 'front' : projected <= 25 ? 'middle' : 'back'}`;
}

/** The span about 4 in 5 cars with this projection finished in. */
export function finishRange(projected: number, atLap: number, totalLaps: number, field: number): [number, number] {
  const [low, high] = SPREAD[rangeBand(projected, atLap, totalLaps)] ?? [0, 0];
  return [Math.max(1, projected + low), Math.min(field, projected + high)];
}
