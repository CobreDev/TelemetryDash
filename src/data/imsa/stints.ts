// Pit stops, stints and time in car, built from the leaderboard one update at a time. The feed
// only says who is in each car, how many stops it has made (PS) and whether it's on pit road
// (P), so everything here is what was seen. A start we didn't see is reported as unknown.
import { isRaceSession, value, type FeedResults, type FeedSession } from './live';
import type { ImsaPitInfo, ImsaStint, ImsaTimeInfo } from './types';

/** Updates further apart than this mean a pit entry or exit could have been missed. */
export const STINT_GAP = 60_000;
/** The pit flag coming back this soon is the same pit visit. */
const FLICKER = 30_000;
/** A new name has to hold this long before it counts. */
const NAME_HOLD = 15_000;
/** After leaving the pits, wait this long for the stop count before believing a new name. */
const COUNT_LAG = 60_000;
/** A stop counted this long after the pit exit still belongs to that visit. */
const EXIT_LAG = 180_000;
/** A stop counted just before the pit flag came on belongs to that visit. */
const COUNT_LEAD = 90_000;
/** Shorter stints (penalties, repairs) say nothing about when the next stop is due. */
const TYPICAL_STINT = 10 * 60_000;

interface Stint {
  number: number;
  startAt: number | null;
  endAt: number | null;
  /** When it was first seen, for "at least" times. */
  seenFrom: number;
  driver: string | null;
  /** The car's first stint: it began when the race did. */
  opening: boolean;
  /** Counted while the car was still in the pits, so it hasn't started. */
  pending: boolean;
  rolledAt: number | null;
  /** Begun by a driver change before any stop count said so. */
  uncounted?: boolean;
  /** The car's pit visit when an uncounted stint was recorded. */
  visit?: Visit | null;
}
/** What one leaderboard update says about one car. */
interface Row { stops: number; inPit: boolean; name: string | null; at: number; contiguous: boolean }
interface Visit { in: number | null; out: number | null; counted: boolean }
interface Car {
  stops: number;
  stints: Stint[];
  inPit: boolean;
  visit: Visit | null;
  candidate: { name: string; at: number } | null;
  /** An update whose stop count differs, held until the next one agrees. */
  held: Row | null;
}

/** "1:02:03" or "02:03" on the race clock, in milliseconds. */
function clockMs(text: string | null): number | null {
  if (!text || !/^(\d+:){1,2}\d+(\.\d+)?$/.test(text)) return null;
  return Math.round(text.split(':').reduce((total, part) => total * 60 + Number(part), 0) * 1000);
}

export function durationText(ms: number) {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

/** A time since `since`, or since `seenFrom` and marked "+" when the start wasn't seen. */
function timeInfo(driver: string | null, since: number | null, seenFrom: number, until: number): ImsaTimeInfo {
  const seconds = Math.max(0, Math.round((until - (since ?? seenFrom)) / 1000));
  return { driver, since, seconds, startSeen: since !== null, text: `${durationText(seconds * 1000)}${since === null ? '+' : ''}` };
}

export function stintTracker() {
  const cars = new Map<string, Car>();
  let lastAt: number | null = null;
  let raceStart: number | null = null;
  let race = false;

  const startOf = (stint: Stint) => stint.startAt ?? (stint.opening ? raceStart : null);

  /**
   * The feed can glitch, so a new stop count only counts once the next update agrees. It's then
   * applied as of when it was first seen.
   */
  function follow(car: Car, row: Row) {
    const held = car.held;
    car.held = null;
    if (held) {
      const agreed = held.stops > car.stops ? row.stops >= held.stops : row.stops <= held.stops;
      if (agreed && held.stops < car.stops) rollBack(car, held);
      update(car, agreed ? held : { ...held, stops: car.stops });
    }
    if (row.stops === car.stops) update(car, row);
    else car.held = row;
  }

  /** IMSA took stops back: drop the stints they started and reopen the one before. */
  function rollBack(car: Car, { stops, at }: Row) {
    car.stops = stops;
    car.stints = car.stints.filter((s) => s.number <= stops + 1);
    car.candidate = null;
    if (car.visit) car.visit.counted = false;
    const last = car.stints.at(-1);
    if (last?.number === stops + 1) Object.assign(last, { endAt: null, pending: false });
    else car.stints.push({ number: stops + 1, startAt: null, endAt: null, seenFrom: at, driver: null, opening: race && stops === 0, pending: false, rolledAt: null });
  }

  /**
   * A new driver has held on a stint that already had one. The earlier driver's stint is never
   * renamed: a new one starts at the last pit exit, or with its start unseen.
   */
  function swap(car: Car, name: string, since: number) {
    const current = car.stints.at(-1)!;
    const before = car.stints.at(-2);
    // Just after a counted stop, the feed may only now be naming who got in.
    if (!current.uncounted && before && current.startAt !== null && since - current.startAt <= COUNT_LAG) {
      current.driver = name;
      return;
    }
    // The old name is back without a pit visit: the feed was wrong.
    if (current.uncounted && current.startAt === null && current.visit === car.visit && before?.driver === name) {
      car.stints.pop();
      before.endAt = null;
      return;
    }
    const visit = car.visit;
    const exit = visit && !visit.counted && visit.out !== null && visit.out > current.seenFrom && since - visit.out <= EXIT_LAG ? visit : null;
    current.endAt = exit?.in ?? null;
    car.stints.push({
      number: current.number + 1, startAt: exit?.out ?? null, endAt: null, seenFrom: exit?.out ?? since,
      driver: name, opening: false, pending: false, rolledAt: null, uncounted: true, visit,
    });
  }

  function update(car: Car, { stops, inPit, name, at, contiguous }: Row) {
    // Across a gap, an earlier pit visit says nothing about the stop that may have happened.
    if (!contiguous) car.visit = null;
    let closed = false;
    if (inPit) {
      if (!car.visit || (car.visit.out !== null && at - car.visit.out > FLICKER)) {
        car.visit = { in: contiguous && !car.inPit ? at : null, out: null, counted: false };
      } else car.visit.out = null;
    } else if (car.visit && car.visit.out === null) {
      car.visit.out = at;
      closed = true;
    }
    car.inPit = inPit;
    const visit = car.visit;
    let current = car.stints.at(-1)!;

    if (stops > car.stops && current.uncounted && current.number === stops + 1 && current.visit === car.visit) {
      // The late count for a stint the driver change already started.
      car.stops = stops;
      current.uncounted = false;
      if (visit) visit.counted = true;
    } else if (stops > car.stops) {
      car.stops = stops;
      const recent = visit && (visit.out === null || at - visit.out <= EXIT_LAG) ? visit : null;
      current.endAt = recent ? recent.in : contiguous ? at : null;
      current.pending = false;
      current = { number: Math.max(stops + 1, current.number + 1), startAt: null, endAt: null, seenFrom: at, driver: null, opening: false, pending: true, rolledAt: at };
      car.stints.push(current);
      car.candidate = null;
      if (recent) recent.counted = true;
      if (!inPit) {
        current.startAt = recent?.out ?? (contiguous ? at : null);
        current.pending = false;
      }
    } else if (current.pending && !inPit) {
      current.startAt = closed ? at : null;
      current.pending = false;
    } else if (closed && visit) {
      // The pit flag flickered, or the stop was counted before the flag came on.
      const early = !visit.counted && current.rolledAt !== null && visit.in !== null && visit.in - current.rolledAt <= COUNT_LEAD;
      if (visit.counted || early) {
        current.startAt = at;
        visit.counted = true;
      }
    }

    // A blank name changes nothing. In the pits, or just out and not yet counted, the name may
    // already be the next driver's.
    if (!name || inPit || current.pending) return;
    if (car.visit && !car.visit.counted && car.visit.out !== null && at - car.visit.out < COUNT_LAG) return;
    if (current.driver === null || current.driver === name) {
      current.driver = name;
      car.candidate = null;
    } else if (car.candidate?.name !== name) car.candidate = { name, at };
    else if (at - car.candidate.at >= NAME_HOLD) {
      swap(car, name, car.candidate.at);
      car.candidate = null;
    }
  }

  return {
    /**
     * `at` is when the leaderboard changed and `sessionAt` when the clock did: a stalled
     * leaderboard is a gap, however recently the clock ticked.
     */
    observe(results: FeedResults, session: FeedSession | null, at: number, sessionAt = at) {
      if (lastAt !== null && at < lastAt) return;
      race = isRaceSession(results.S ?? '');
      if (race && raceStart === null && session && session.R === results.R) {
        const elapsed = clockMs(value(session.TT));
        if (elapsed) raceStart = sessionAt - elapsed;
      }
      // The same leaderboard again says nothing new.
      if (at === lastAt) return;
      const contiguous = lastAt !== null && at - lastAt <= STINT_GAP;
      lastAt = at;
      for (const row of results.B ?? []) {
        if (!row.N || !row.C || typeof row.PS !== 'number') continue;
        const car = cars.get(row.N);
        if (car) follow(car, { stops: row.PS, inPit: !!row.P, name: value(row.F), at, contiguous });
        else {
          cars.set(row.N, {
            stops: row.PS,
            inPit: !!row.P,
            visit: null,
            candidate: null,
            held: null,
            stints: [{ number: row.PS + 1, startAt: null, endAt: null, seenFrom: at, driver: row.P ? null : value(row.F), opening: race && row.PS === 0, pending: false, rolledAt: null }],
          });
        }
      }
    },

    /** Times run to the last update, so a quiet feed doesn't keep counting. */
    info(number: string, finished = false): ImsaPitInfo | undefined {
      const car = cars.get(number);
      if (!car || lastAt === null) return undefined;
      const current = car.stints.at(-1)!;
      const until = (car.inPit && !current.pending && car.visit?.in) || lastAt;

      // Driver changes: each time the known name differs from the last known one. The count is
      // complete only if every stint since the first was seen with a name.
      let changes = 0;
      let known: string | null = null;
      for (const s of car.stints) {
        if (!s.driver) continue;
        if (known && s.driver !== known) changes++;
        known = s.driver;
      }
      const complete = car.stints.every((s, i) => s.number === i + 1 && (s.driver !== null || s === current));

      // Time in car runs back over consecutive stints with the same driver.
      let first = car.stints.length - 1;
      const sameDriverBefore = (i: number) => i > 0 && car.stints[i - 1]!.number === car.stints[i]!.number - 1 && car.stints[i - 1]!.driver === current.driver;
      while (current.driver && sameDriverBefore(first)) first--;
      const head = car.stints[first]!;
      const before = car.stints[first - 1];
      // Certain only if the car's first stint, or the previous stint had someone else in it.
      const certain = head.number === 1 || (!!before && before.number === head.number - 1 && before.driver !== null);

      const inPitNow: ImsaTimeInfo = { driver: current.driver, since: null, seconds: null, startSeen: false, text: 'In pit' };
      const stint = current.pending ? inPitNow : timeInfo(current.driver, startOf(current), current.seenFrom, until);
      const inCar = current.pending ? inPitNow
        : current.driver ? timeInfo(current.driver, certain ? startOf(head) : null, startOf(head) ?? head.seenFrom, until)
          : null;

      const lengths = car.stints.slice(0, -1)
        .map((s) => (startOf(s) !== null && s.endAt !== null ? s.endAt - startOf(s)! : 0))
        .filter((ms) => ms >= TYPICAL_STINT)
        .slice(-5)
        .sort((a, b) => a - b);
      let nextStop: ImsaPitInfo['nextStop'] = null;
      if (race && !finished && !car.inPit && lengths.length >= 2 && startOf(current) !== null) {
        const mid = Math.floor(lengths.length / 2);
        const median = lengths.length % 2 ? lengths[mid]! : (lengths[mid - 1]! + lengths[mid]!) / 2;
        const estimatedAt = Math.round(startOf(current)! + median);
        const minutes = Math.max(0, Math.round((estimatedAt - lastAt) / 60_000));
        nextStop = { estimatedAt, minutes, text: minutes ? `in about ${minutes} min` : 'due now', basedOnStints: lengths.length };
      }

      const history: ImsaStint[] = car.stints.filter((s) => !s.pending).map((s) => {
        const startedAt = startOf(s);
        const endedAt = s === current ? null : s.endAt;
        const end = s === current ? until : s.endAt;
        const seconds = startedAt !== null && end !== null ? Math.max(0, Math.round((end - startedAt) / 1000)) : null;
        return { number: s.number, driver: s.driver, startedAt, endedAt, seconds, text: seconds === null ? 'Not seen' : durationText(seconds * 1000), current: s === current };
      });

      return {
        stops: car.stops,
        driverChanges: changes,
        driverChangesComplete: complete,
        stint,
        inCar,
        nextStop,
        history,
        missedStints: current.number - car.stints.length,
      };
    },
  };
}
export type StintTracker = ReturnType<typeof stintTracker>;
