import type { ImsaLive } from './imsa/types';
// A finished race, lap by lap: the order as each lap was completed. NASCAR's comes from its lap
// files, IMSA's from this server's recordings. Every figure is one the source gave; no gaps are
// worked out from lap times (they drift), and a lap nobody recorded has no frame.
import { lapTime } from '../format/format';
import { isRaceSession, imsaFlag, toLive, type FeedResults, type FeedSession, finishKeeper } from './imsa/live';
import { stintTracker } from './imsa/stints';
import type { ImsaEntry } from './imsa/types';
import { flagFromFeed, NO_TIME, type FeedLapTimes, type FeedPitStop, type FeedRaceResult, lapsIn } from './nascar/feed';
import { parseDriverName } from './nascar/names';
import type { TrackFlag } from './types';

export interface ReplayListing {
  id: string;
  name: string;
  venue: string | null;
  date: string;
}

export interface ReplayCar {
  number: string;
  /** NASCAR: the driver. IMSA: the team, or the car's make. */
  name: string;
  classId: string | null;
  badge: string | null;
}

export interface ReplayRow {
  /** Index into `cars`. */
  car: number;
  /** Null for a NASCAR car that didn't complete this lap. */
  pos: number | null;
  classPos?: number;
  /** Laps completed. */
  laps: number;
  /** That lap's time. */
  time?: string;
  /** IMSA: the feed's gap to the class leader, and who was in the car. */
  gap?: string;
  driver?: string;
  /** On pit road (NASCAR: pitted on this lap). */
  pit?: true;
  /** Pit stops so far. */
  stops?: number;
  /** NASCAR's finishing status, on the last lap, for a car not running. */
  status?: string;
}

export interface ReplayFrame {
  lap: number;
  flag: TrackFlag;
  /** IMSA: the race clock. */
  elapsed?: string;
  /** In running order. */
  rows: ReplayRow[];
}

export interface Replay {
  seriesId: string;
  id: string;
  name: string;
  venue: string | null;
  date: string;
  source: 'nascar-laps' | 'imsa-recording';
  /** NASCAR's official results are posted, and are the last frame. */
  official: boolean;
  cars: ReplayCar[];
  frames: ReplayFrame[];
  notes: string[];
}

type Head = Pick<Replay, 'seriesId' | 'id' | 'name' | 'venue' | 'date'>;

export function nascarReplay(head: Head, lapTimes: FeedLapTimes, pits: FeedPitStop[], results?: FeedRaceResult[]): Replay {
  const recorded = lapsIn(lapTimes);
  // The file can run on to the lap back to the pits; the winner's laps are the race's.
  const total = results?.find((r) => r.finishing_position === 1)?.laps_completed ?? recorded;
  const cars = lapTimes.laps.map((c) => {
    const { firstName, lastName } = parseDriverName(c.FullName);
    return { number: c.Number, name: `${firstName} ${lastName}`.trim(), classId: null, badge: `/api/v1/series/${head.seriesId}/car-badges/${c.Number}.png` };
  });
  const laps = lapTimes.laps.map((c) => new Map(c.Laps.map((l) => [l.Lap, l])));
  // Pit road after the finish isn't a stop.
  const stops = cars.map(({ number }) => pits.filter((p) => p.vehicle_number === number && p.lap_count > 0 && (p.leader_lap ?? p.lap_count) < total).map((p) => p.lap_count));
  const flags = new Map(lapTimes.flags.map((f) => [f.LapsCompleted, f.FlagState]));
  /** Each car's last lap on file so far. */
  const last: ({ Lap: number; RunningPos: number } | undefined)[] = [];

  const frames: ReplayFrame[] = [];
  for (let lap = 0; lap <= total; lap++) {
    const rows = cars.map((_, car): ReplayRow => {
      const own = laps[car]!.get(lap);
      if (own) last[car] = own;
      const made = stops[car]!.filter((n) => n <= lap).length;
      return {
        car,
        pos: own?.RunningPos || null,
        laps: last[car]?.Lap ?? 0,
        ...(own?.LapTime && own.LapTime < NO_TIME && { time: lapTime(own.LapTime) }),
        ...(stops[car]!.includes(lap) && { pit: true as const }),
        // Without the pit file nobody's stops are known.
        ...(pits.length && { stops: made }),
      };
    });
    if (!rows.some((r) => r.pos !== null)) continue;
    rows.sort((a, b) => (a.pos ?? Infinity) - (b.pos ?? Infinity) || b.laps - a.laps || (last[a.car]?.RunningPos ?? Infinity) - (last[b.car]?.RunningPos ?? Infinity));
    frames.push({ lap, flag: flagFromFeed(flags.get(lap)), rows });
  }

  const end = frames.at(-1);
  if (results && end) {
    // NASCAR's lap file can stop short: the result then gets its own frame, and the last recorded one stays.
    const distance = Math.max(0, ...results.map((r) => r.laps_completed));
    const final = distance > end.lap ? { ...end, lap: distance, flag: flagFromFeed(flags.get(distance)) } : end;
    if (final !== end) frames.push(final);
    const official = new Map(results.filter((r) => r.finishing_position > 0).map((r) => [r.car_number, r]));
    // A finisher the lap file has nothing on still belongs in the result.
    const filed = new Set(cars.map((car) => car.number));
    const unfiled = [...official.values()].filter((r) => !filed.has(r.car_number)).map((r): ReplayRow => {
      cars.push({ number: r.car_number, name: r.driver_fullname, classId: null, badge: `/api/v1/series/${head.seriesId}/car-badges/${r.car_number}.png` });
      return { car: cars.length - 1, pos: null, laps: r.laps_completed };
    });
    final.rows = [...end.rows, ...unfiled]
      .map((row) => {
        const r = official.get(cars[row.car]!.number);
        if (!r) return { ...row, pos: null };
        return { ...row, pos: r.finishing_position, laps: r.laps_completed, ...(r.finishing_status !== 'Running' && { status: r.finishing_status }) };
      })
      .sort((a, b) => (a.pos ?? Infinity) - (b.pos ?? Infinity));
  }

  return {
    ...head,
    source: 'nascar-laps',
    official: !!results,
    cars,
    frames,
    notes: [
      'Positions are NASCAR’s as each car completed that lap. A car without one (laps down, or out) is listed below.',
      results ? 'The last lap is the official result.' : 'NASCAR hasn’t posted official results.',
    ],
  };
}

/** One recorded update of an IMSA race. */
export interface ReplayUpdate { at: number; boardAt?: number; results: FeedResults; session: FeedSession | null }

/** A 24-hour race runs about 800 laps; this only stops a broken feed filling memory. */
const MAX_LAPS = 2000;

/**
 * Builds an IMSA replay from a race's recorded updates, oldest first: the board as first seen on
 * each of the leader's laps, and as last seen for the final one. Only those are kept.
 */
export function imsaReplayBuilder() {
  const cars: ReplayCar[] = [];
  const index = new Map<string, number>();
  const byLap = new Map<number, ReplayFrame>();
  let last: { lap: number; live: ImsaLive } | undefined;
  /** Each car's last lap count, for updates that leave it out. */
  const counted = new Map<string, number>();
  const keep = finishKeeper();
  // For its checked stop counts: the feed's own can be wrong for a while.
  const stints = stintTracker();

  function frame(lap: number, live: ImsaLive): ReplayFrame {
    return {
      lap,
      flag: imsaFlag(live.flag) ?? 'none',
      ...(live.elapsed && { elapsed: live.elapsed }),
      rows: live.cars.map((c): ReplayRow => {
        let car = index.get(c.number);
        if (car === undefined) {
          index.set(c.number, (car = cars.push({ number: c.number, name: c.vehicle ?? `Car ${c.number}`, classId: c.classId, badge: null }) - 1));
        }
        const stops = stints.withPit(c).pitStops;
        return {
          car,
          pos: c.position,
          ...(c.classPosition !== null && { classPos: c.classPosition }),
          laps: counted.get(c.number) ?? 0,
          ...(c.lastLap && { time: c.lastLap }),
          ...(c.classGap && { gap: c.classGap }),
          ...(c.driver && { driver: c.driver }),
          ...(c.inPit && { pit: true as const }),
          // 0 is a real count; a car the feed gives none for is left unknown.
          ...(stops !== null && { stops }),
        };
      }),
    };
  }

  return {
    add(update: ReplayUpdate) {
      if (!isRaceSession(update.results.S ?? '')) return;
      stints.observe(update.results, update.session, update.boardAt ?? update.at, update.at);
      const classed = (update.results.B ?? []).filter((c) => c.N && c.C);
      if (!classed.length) return;
      const leader = classed.find((c) => c.A === 1);
      // Without the leader's count the race can't be said to be shorter than it was.
      const lap = leader?.L ?? Math.max(last?.lap ?? 0, ...classed.map((c) => c.L ?? 0));
      for (const c of classed) if (c.L !== undefined) counted.set(c.N!, c.L);
      const live = keep(toLive(update.results, update.session, update.at));
      last = { lap, live };
      if (!byLap.has(lap) && byLap.size < MAX_LAPS) byLap.set(lap, frame(lap, live));
    },
    build(head: Head, entries: ImsaEntry[] = []): Replay {
      if (last) {
        // A lap count above where the race ended was a feed fault.
        for (const lap of byLap.keys()) if (lap > last.lap) byLap.delete(lap);
        const end = frame(last.lap, last.live);
        // A part board at the end mustn't drop the cars that lap already had.
        const missing = byLap.get(last.lap)?.rows.filter((held) => !end.rows.some((row) => row.car === held.car)) ?? [];
        // One that has since been passed keeps its place in the list but not its old position.
        const taken = (held: ReplayRow) => end.rows.some((row) => (held.pos !== null && row.pos === held.pos)
          || (held.classPos !== undefined && row.classPos === held.classPos && cars[row.car]!.classId === cars[held.car]!.classId));
        const kept = missing.map((held) => (taken(held) ? { car: held.car, pos: null, laps: held.laps, ...(held.driver && { driver: held.driver }) } : held));
        byLap.set(last.lap, { ...end, rows: [...end.rows, ...kept].sort((a, b) => (a.pos ?? Infinity) - (b.pos ?? Infinity)) });
      }
      const frames = [...byLap.values()].sort((a, b) => a.lap - b.lap);
      const first = frames[0]?.lap ?? 0;
      const missed = frames.length ? frames.at(-1)!.lap - first + 1 - frames.length : 0;
      return {
        ...head,
        source: 'imsa-recording',
        official: false,
        cars: cars.map((car) => ({ ...car, name: entries.find((e) => e.number === car.number && e.classId === car.classId)?.team ?? car.name })),
        frames,
        notes: [
          'From this server’s own recording of IMSA’s live timing, as the leader began each lap. Unofficial.',
          ...(first > 1 ? [`The recording starts at lap ${first}.`] : []),
          ...(missed ? [`${missed} ${missed === 1 ? 'lap wasn’t' : 'laps weren’t'} recorded.`] : []),
        ],
      };
    },
  };
}

/** Where a replay opens: its first frame on lap 1 or later. */
export function firstLapIndex(frames: Pick<ReplayFrame, 'lap'>[]): number {
  return Math.max(0, frames.findIndex((f) => f.lap >= 1));
}
