import { NO_TIME, type FeedDriverLaps, type FeedLapTimes, type FeedPitStop, type FeedRaceResult, type FeedWeekendRace } from './feed';
import { fuelLeft, fuelModel, type FuelModel } from './fuel';

export { CAUTION_BURN } from './fuel';

export interface OverviewEntry {
  carNumber: string;
  fullName: string;
  position: number;
  lapsCompleted: number;
  lapsDown: number;
  out: boolean;
  lastLapTime: number | null;
  /** Seconds behind the leader at the line; null when laps down, out or unknown. */
  gapToLeader: number | null;
  /** Seconds behind the car ahead when both are on the same lap; null otherwise, or when unknown. */
  interval: number | null;
  /** Laps down relative to the car ahead (0 when on the same lap). */
  lapsBehindAhead: number;
  lapsSincePit: number | null;
  /** 0..1 of a full tank; null until the burn rate can be estimated. */
  fuelEstimate: number | null;
  /** Mean lap time in seconds over the car's last 10 laps (or fewer, early on). */
  avgLap10: number | null;
}

const AVG_LAPS = 10;
/** Laps without crossing the line (at the car's normal pace) before it counts as out. */
const OUT_LAPS = 4;

/** A car's last lap, pit and fuel figures once it has completed `done` laps. */
function carFigures(car: FeedDriverLaps, done: number, pits: FeedPitStop[], fuel: FuelModel) {
  const recent = car.Laps.filter((l) => l.Lap >= 1 && l.Lap > done - AVG_LAPS && l.Lap <= done && l.LapTime && l.LapTime < NO_TIME).map((l) => ({ lap: l.Lap, time: l.LapTime! }));
  const lastStop = Math.max(0, ...pits.filter((p) => p.vehicle_number === car.Number && p.lap_count > 0 && p.lap_count <= done).map((p) => p.lap_count));
  return {
    recent,
    lastLapTime: recent.find((l) => l.lap === done)?.time ?? null,
    lapsSincePit: done > 0 ? done - lastStop : null,
    fuelEstimate: fuelLeft(fuel, lastStop, done),
    avgLap10: recent.length ? recent.reduce((a, l) => a + l.time, 0) / recent.length : null,
  };
}

/**
 * Live running order and per-car timing. "Now" is the latest line crossing recorded: a snapshot
 * comes in after the cars behind the leader have crossed too.
 *
 * Without NASCAR's positions, order is by laps completed, then line-crossing time. Laps down use
 * progress (laps plus the fraction of the current lap, estimated from the car's last lap time).
 * Gaps are taken at the last start/finish line both cars have crossed. A car that hasn't crossed
 * the line for several laps is out.
 */
export function buildOverview(
  lapTimes: FeedLapTimes,
  pits: FeedPitStop[],
  atLap: number,
  /** Cars NASCAR reports as out (live feed status), whatever their line crossings say. */
  outCars: ReadonlySet<string> = new Set(),
  /**
   * NASCAR's running position and gap to the leader (seconds, or minus the laps down), used as
   * given.
   */
  feed: ReadonlyMap<string, { position: number; gap?: number }> = new Map(),
): OverviewEntry[] {
  // Cumulative race time at the end of each lap, per car (index = lap).
  const cars = lapTimes.laps.map((car) => {
    const elapsed: number[] = [0];
    const laps = [...car.Laps].filter((l) => l.Lap >= 1).sort((a, b) => a.Lap - b.Lap);
    for (const l of laps) elapsed[l.Lap] = (elapsed[l.Lap - 1] ?? NaN) + (l.LapTime ?? NaN);
    return { car, laps, elapsed, total: laps.length };
  });

  const leader = cars
    .filter((c) => Number.isFinite(c.elapsed[atLap]))
    .sort((a, b) => a.elapsed[atLap]! - b.elapsed[atLap]!)[0];
  if (!leader) return [];
  const tNow = Math.max(...cars.flatMap((c) => c.elapsed.filter((t) => Number.isFinite(t))));

  const fuel = fuelModel(lapTimes, pits, atLap);

  const rows = cars.map(({ car, laps, elapsed }) => {
    // Laps completed by now, and how far into the next one (from its last lap time).
    let m = 0;
    while (Number.isFinite(elapsed[m + 1]) && elapsed[m + 1]! <= tNow) m++;
    const sinceLine = tNow - elapsed[m]!;
    const { recent, ...figures } = carFigures(car, m, pits, fuel);
    const typical = recent.length ? Math.min(...recent.map((l) => l.time)) : leader.laps[atLap - 1]?.LapTime ?? 30;
    const progress = m + Math.min(0.999, sinceLine / (laps[m - 1]?.LapTime ?? typical));
    // No crossing for OUT_LAPS of its normal laps: parked in the garage or out of the race.
    const out = outCars.has(car.Number) || (m < atLap && sinceLine > OUT_LAPS * typical);
    const lapsDown = m >= atLap ? 0 : Math.max(0, Math.floor(atLap - progress));

    return {
      elapsed,
      progress,
      // Lap 0's running position is the starting spot: orders the field before the green.
      start: car.Laps.find((l) => l.Lap === 0)?.RunningPos || Infinity,
      carNumber: car.Number,
      fullName: car.FullName,
      lapsCompleted: m,
      lapsDown,
      out,
      ...figures,
      gapToLeader: null as number | null, // filled in below, once the leader's row exists
    };
  });

  // Order as timing screens do at the line: more laps completed first, then who crossed the
  // line earlier. (Progress into the current lap only decides laps down; ordering by it could
  // put a car ahead of one that crossed the line before it, giving negative gaps.)
  const feedPos = (n: string) => feed.get(n)?.position || Infinity;
  rows.sort(
    (a, b) =>
      Number(a.out) - Number(b.out) ||
      (feed.size ? feedPos(a.carNumber) - feedPos(b.carNumber) : 0) ||
      b.lapsCompleted - a.lapsCompleted ||
      a.elapsed[a.lapsCompleted]! - b.elapsed[b.lapsCompleted]! ||
      a.start - b.start,
  );

  /**
   * Time `car` trails `other`: at the last line both crossed, as live timing shows it. If
   * `other` only got ahead after that line (a pass mid-lap), that difference is negative, so
   * fall back to the progress difference at the car's current pace.
   */
  const trail = (car: (typeof rows)[number], other: (typeof rows)[number]) => {
    const L = car.lapsCompleted;
    const atLine = car.elapsed[L]! - (other.elapsed[L] ?? NaN);
    if (Number.isFinite(atLine) && atLine >= 0) return atLine;
    return Math.max(0, (other.progress - car.progress) * (car.lastLapTime ?? 0));
  };
  const first = rows[0];

  // NASCAR's gaps, when the feed has one for every running car.
  const gapOf = (n: string) => feed.get(n)?.gap;
  const feedGaps = feed.size > 0 && rows.every((r) => r.out || gapOf(r.carNumber) !== undefined);
  if (feedGaps) for (const r of rows) if (!r.out) r.lapsDown = Math.max(0, Math.round(-gapOf(r.carNumber)!));

  return rows.map((row, i) => {
    const { elapsed: _e, progress: _p, start: _s, ...r } = row;
    const ahead = rows[i - 1];
    const lapsBehindAhead = ahead ? r.lapsDown - ahead.lapsDown : 0;
    if (feedGaps) {
      const leadLap = !r.out && r.lapsDown === 0;
      const gap = Math.max(0, gapOf(r.carNumber)!);
      return {
        ...r,
        position: i + 1,
        gapToLeader: leadLap ? (i === 0 ? 0 : gap) : null,
        // The one derived figure: the difference between two of NASCAR's gaps.
        interval: ahead && leadLap && lapsBehindAhead === 0 ? Math.max(0, gap - Math.max(0, gapOf(ahead.carNumber) ?? 0)) : null,
        lapsBehindAhead,
      };
    }
    return {
      ...r,
      position: i + 1,
      gapToLeader: !first || r.out || r.lapsDown > 0 ? null : i === 0 ? 0 : trail(row, first),
      interval: ahead && lapsBehindAhead === 0 && !r.out ? trail(row, ahead) : null,
      lapsBehindAhead,
    };
  });
}

/**
 * A finished race's official results, or undefined until NASCAR has posted them. The copy at
 * hand can be from during the race, when it holds the order at the time, so the winner must
 * have run the laps in the lap file. That file can hold one more: the lap back to the pits.
 */
export function postedResults(race: FeedWeekendRace | undefined, fileLaps: number): FeedRaceResult[] | undefined {
  const winner = race?.results?.find((r) => r.finishing_position === 1);
  return winner && race!.margin_of_victory && winner.laps_completed >= fileLaps - 1 ? race!.results : undefined;
}

/**
 * The order a race finished in, at its last lap `atLap`: NASCAR's official results, or until
 * they're posted, each car's running position on its last lap. Summed lap times never decide
 * it: they drift by seconds, and the file can lack laps.
 */
export function buildFinish(lapTimes: FeedLapTimes, pits: FeedPitStop[], atLap: number, results?: FeedRaceResult[]): OverviewEntry[] {
  // At the checkered flag everyone comes down pit road; those aren't stops.
  const stops = pits.filter((p) => (p.leader_lap ?? p.lap_count) < atLap);
  const fuel = fuelModel(lapTimes, stops, atLap);
  const official = new Map(results?.filter((r) => r.finishing_position > 0).map((r) => [r.car_number, r]));
  const stopped = official.size ? undefined : stoppedEarly(lapTimes);

  // A classified car the lap file lacks still finished where NASCAR says.
  const filed = new Set(lapTimes.laps.map((car) => car.Number));
  const unfiled = [...official.values()].filter((r) => !filed.has(r.car_number)).map((r) => ({ Number: r.car_number, FullName: r.driver_fullname, Laps: [] }));

  const rows = [...lapTimes.laps, ...unfiled].map((car) => {
    const r = official.get(car.Number);
    const last = car.Laps.at(-1);
    const done = r?.laps_completed ?? Math.min(atLap, last?.Lap ?? 0);
    const { recent: _r, ...figures } = carFigures(car, done, stops, fuel);
    return {
      place: r?.finishing_position ?? Infinity,
      running: last?.RunningPos || Infinity,
      // A disqualified car keeps its laps and time but not its place.
      gap: r && !r.disqualified && r.diff_time ? r.diff_time / 1000 : null,
      entry: {
        carNumber: car.Number,
        fullName: car.FullName,
        lapsCompleted: done,
        lapsDown: Math.max(0, atLap - done),
        out: r ? r.finishing_status !== 'Running' : !stopped || stopped.has(car.Number),
        ...figures,
      },
    };
  });
  // Equal places (Infinity - Infinity is NaN) fall through to the next test.
  // Before the results, a car one lap short may only be missing that lap from the file.
  const laps = ({ entry }: (typeof rows)[number]) => (entry.lapsCompleted >= atLap - 1 ? atLap : entry.lapsCompleted);
  rows.sort((a, b) => a.place - b.place || laps(b) - laps(a) || a.running - b.running);

  const gaps = rows.map(({ gap, entry }, i) => (i === 0 ? 0 : entry.out || entry.lapsDown > 0 ? null : gap));
  return rows.map(({ entry }, i) => ({
    ...entry,
    position: i + 1,
    gapToLeader: gaps[i]!,
    interval: i > 0 && gaps[i] != null && gaps[i - 1] != null ? gaps[i]! - gaps[i - 1]! : null,
    lapsBehindAhead: i > 0 ? entry.lapsDown - rows[i - 1]!.entry.lapsDown : 0,
  }));
}

/** Cars whose last lap ended several laps before the race did, by summed lap times. */
function stoppedEarly(lapTimes: FeedLapTimes): Set<string> {
  const median = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
  const byLap = Map.groupBy(lapTimes.laps.flatMap((c) => c.Laps).filter((l) => l.Lap >= 1 && l.LapTime), (l) => l.Lap);
  const usual = new Map([...byLap].map(([lap, laps]) => [lap, median(laps.map((l) => l.LapTime!))]));
  const typical = median([...usual.values()]);
  const ended = lapTimes.laps.map((car) => {
    const own = new Map(car.Laps.map((l) => [l.Lap, l.LapTime]));
    let total = 0;
    // A lap missing from the car's file took about as long as it did the others.
    for (let lap = 1; lap <= (car.Laps.at(-1)?.Lap ?? 0); lap++) total += own.get(lap) || usual.get(lap) || typical;
    return { number: car.Number, total, last: car.Laps.at(-1)?.Lap ?? 0 };
  });
  const end = Math.max(0, ...ended.map((c) => c.total));
  // Red-flag time is recorded unevenly, so a car that reached the closing laps is never called out.
  const distance = Math.max(0, ...ended.map((c) => c.last));
  return new Set(ended.filter((c) => c.last < distance - OUT_LAPS && end - c.total > OUT_LAPS * typical).map((c) => c.number));
}
