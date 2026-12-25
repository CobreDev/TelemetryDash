// Projected finish, as shown: each running car's estimated place, the span it's likely to
// finish in, and how far off the estimate usually is.
import type { FeedRace } from '../data/nascar/feed';
import { finishRange, noProjection, projectFinish, PROJECT_FROM, type NoProjection } from '../data/nascar/projection';
import { type Direction, direction, EN_DASH, positionChange } from '../format/format';
import { who, type Inputs, type Who } from './tabs.model';

export type ProjectionRow = Who & {
  position: number;
  projected: number;
  /** Places the estimate has it gaining (+) or losing from here. */
  change: string;
  changeDir: Direction;
  /** Best and worst likely finish. */
  low: number;
  high: number;
  range: string;
};

export interface ProjectionView {
  seriesId: string;
  atLap: number;
  totalLaps: number;
  /** Always true: nothing here is NASCAR's. */
  estimate: true;
  /** Why there are no rows; null when there are. */
  unavailable: NoProjection;
  /** `unavailable` in words. */
  reason: string | null;
  /** Average places off at this point of the race, in the races it wasn't set on. */
  averageMiss: number | null;
  rows: ProjectionRow[];
  notes: string[];
}

/** Average miss from this share of the race on: the 2025 races, by scripts/check-projection.mts. */
const MISS: [from: number, places: number][] = [[0.95, 2.6], [0.9, 3.5], [0.85, 4.3], [0.8, 4.7], [PROJECT_FROM, 5.1]];

const REASON: Record<Exclude<NoProjection, null>, string> = {
  'too-early': `Shown once ${PROJECT_FROM * 100}% of the race is run. Before that it’s too often wrong.`,
  'restrictor-plate': 'Not shown for restrictor-plate races. Their finishes can’t be estimated well.',
  exhibition: 'Only shown for points races.',
  'not-enough-data': 'Too few cars have enough green-flag laps to estimate from.',
  finished: 'The race is over.',
};

export function buildProjectionView({ profile, race, lapTimes, pits, atLap, totalLaps, order }: Pick<Inputs, 'profile' | 'lapTimes' | 'pits' | 'atLap' | 'totalLaps' | 'order'> & { race: FeedRace }): ProjectionView {
  const why = noProjection(race, atLap, totalLaps);
  const projected = why ? null : projectFinish(order, lapTimes, pits, atLap, totalLaps);
  const unavailable = why ?? (projected ? null : 'not-enough-data');
  const base = { seriesId: profile.id, atLap, totalLaps, estimate: true as const, unavailable };
  if (!projected || unavailable) return { ...base, reason: unavailable && REASON[unavailable], averageMiss: null, rows: [], notes: [] };
  const names = new Map(order.map((e) => [e.carNumber, e.fullName]));
  const averageMiss = MISS.find(([from]) => atLap / totalLaps >= from)![1];
  return {
    ...base,
    reason: null,
    averageMiss,
    rows: projected.map((p) => {
      const [low, high] = finishRange(p.projected, atLap, totalLaps, order.length);
      return {
        ...who(profile, p.carNumber, names.get(p.carNumber)!),
        position: p.position,
        projected: p.projected,
        change: positionChange(p.position - p.projected),
        changeDir: direction(p.position - p.projected),
        low,
        high,
        range: low === high ? String(low) : `${low}${EN_DASH}${high}`,
      };
    }),
    notes: [`Estimate from running order, recent positions and pace. At this point it’s off by about ${Math.round(averageMiss)} places on average. About 4 in 5 cars finish in their likely range.`],
  };
}
