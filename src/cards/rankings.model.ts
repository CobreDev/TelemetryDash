// Restart rankings and pit crew rankings for one race. Both are built from what NASCAR
// publishes; see DESIGN.md for what each number means.
import { restarts } from '../data/nascar/restarts';
import { normalStops, stopsUpTo, type Stop } from '../data/nascar/stops';
import { type Direction, direction, EN_DASH, pitTime, positionChange } from '../format/format';
import { who, type Inputs, type Who } from './tabs.model';

export interface RestartRow extends Who {
  /** Null when the car made too few restarts to be ranked. */
  rank: number | null;
  restarts: string;
  /** Mean positions gained per restart, "+1.5". */
  average: string;
  averageDir: Direction;
  total: string;
  /** Mean position it lined up in. */
  spot: string;
}

export interface CrewRow extends Who {
  rank: number | null;
  average: string;
  best: string;
  stops: string;
  /** Net positions on pit road across those stops made under caution; a dash with none. */
  gained: string;
  gainedDir: Direction;
}

export interface RankingsView {
  restarts: { laps: number[]; minimum: number; rows: RestartRow[]; notes: string[] };
  crews: { minimum: number; rows: CrewRow[]; notes: string[] };
}

const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / xs.length;

/** Ranked rows first, best first; equal scores share a rank and order by car number. */
function rankBy<T extends { carNumber: string; count: number; score: number }>(rows: T[], minimum: number, lowerIsBetter: boolean) {
  const better = (a: T, b: T) => (lowerIsBetter ? a.score - b.score : b.score - a.score);
  const byNumber = (a: T, b: T) => Number(a.carNumber) - Number(b.carNumber) || a.carNumber.localeCompare(b.carNumber);
  const ranked = rows.filter((r) => r.count >= minimum).sort((a, b) => better(a, b) || byNumber(a, b));
  const rest = rows.filter((r) => r.count < minimum).sort((a, b) => better(a, b) || byNumber(a, b));
  return [
    ...ranked.map((row) => ({ row, rank: ranked.findIndex((r) => r.score === row.score) + 1 })),
    ...rest.map((row) => ({ row, rank: null })),
  ];
}

const signed = (n: number) => {
  const rounded = Math.round(n * 10) / 10;
  return rounded ? `${rounded > 0 ? '+' : '−'}${Math.abs(rounded).toFixed(1)}` : EN_DASH;
};

function restartRankings({ profile, lapTimes, pits, atLap }: Inputs): RankingsView['restarts'] {
  const { laps, results } = restarts(lapTimes, pits, atLap);
  const minimum = Math.max(1, Math.ceil(laps.length / 2));
  const cars = [...Map.groupBy(results, (r) => r.carNumber).values()].map((list) => ({
    carNumber: list[0]!.carNumber,
    fullName: list[0]!.fullName,
    count: list.length,
    score: mean(list.map((r) => r.from - r.to)),
    total: list.reduce((a, r) => a + r.from - r.to, 0),
    spot: mean(list.map((r) => r.from)),
  }));
  return {
    laps,
    minimum,
    rows: rankBy(cars, minimum, false).map(({ row, rank }) => ({
      ...who(profile, row.carNumber, row.fullName),
      rank,
      restarts: String(row.count),
      average: signed(row.score),
      averageDir: direction(Math.round(row.score * 10)),
      total: positionChange(row.total),
      spot: row.spot.toFixed(1),
    })),
    notes: [
      'Positions gained or lost in the first green-flag lap after each caution. Lead-lap cars that didn’t pit on that lap and completed it.',
      `Ranked with ${minimum} or more restarts. A car lining up near the front has less to gain.`,
    ],
  };
}

function crewRankings({ profile, lapTimes, pits, atLap }: Inputs): RankingsView['crews'] {
  const stops: Stop[] = normalStops(stopsUpTo(lapTimes, pits, atLap), 'four');
  const cars = [...Map.groupBy(stops, (s) => s.carNumber).values()].map((list) => {
    const caution = list.filter((s) => !s.underGreen);
    return {
      carNumber: list[0]!.carNumber,
      // The latest stop's driver, in case of a swap.
      fullName: [...list].sort((a, b) => a.raceTime - b.raceTime).at(-1)!.driverName,
      count: list.length,
      score: mean(list.map((s) => s.boxTime!)),
      best: Math.min(...list.map((s) => s.boxTime!)),
      gained: caution.length ? caution.reduce((a, s) => a + s.positionsGained, 0) : null,
    };
  });
  const minimum = Math.min(2, Math.max(0, ...cars.map((c) => c.count))) || 1;
  return {
    minimum,
    rows: rankBy(cars, minimum, true).map(({ row, rank }) => ({
      ...who(profile, row.carNumber, row.fullName),
      rank,
      average: pitTime(row.score),
      best: pitTime(row.best),
      stops: String(row.count),
      gained: row.gained === null ? EN_DASH : positionChange(row.gained),
      gainedDir: direction(row.gained ?? 0),
    })),
    notes: [
      `Average time stopped in the box on four-tire stops, fuel included. Stops over 1.5× the field median are left out. Ranked with ${minimum} or more.`,
      '± is positions gained or lost on pit road on those stops made under caution; strategy and pit stall affect it too.',
    ],
  };
}

export const buildRankingsView = (inputs: Inputs): RankingsView => ({ restarts: restartRankings(inputs), crews: crewRankings(inputs) });
