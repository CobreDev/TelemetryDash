// Pit stops, stints and time in car, built from the leaderboard one update at a time. The feed
// only says who is in each car, how many stops it has made (PS) and whether it's on pit road
// (P), and any of those can be wrong for a while. So:
//   - a time is only certain when the pit flag was seen going on or off;
//   - what the count, flag and name disagree about is marked unknown, not guessed;
//   - a stint is only dropped when nothing but a since-corrected count or name ever said it began.
import { isRaceSession, value, type FeedResults, type FeedSession } from './live';
import type { ImsaPitInfo, ImsaStint, ImsaTimeInfo } from './types';

/** Updates of a car further apart than this mean a pit entry or exit could have been missed. */
export const STINT_GAP = 60_000;
/** The pit flag coming back this soon is a flicker. */
const FLICKER = 30_000;
/** This soon it's still the same pit visit, as no lap is that short, but its times are unclear. */
const SAME_VISIT = 60_000;
/** A name has to hold this long before it counts. */
const NAME_HOLD = 15_000;
/** After leaving the pits, wait this long for the stop count before believing a new name. */
const COUNT_LAG = 60_000;
/** A stop counted just before the pit flag came on belongs to that visit. */
const COUNT_LEAD = 90_000;
/**
 * How late a count or name can still belong to the last stop, and how long an unlikely one (a
 * lower count, or a new driver without a pit visit) must hold before it's believed.
 */
const SETTLE = 180_000;
/** A longer pit visit that is never counted may still have been a stop. */
const DRIVE_THROUGH = 60_000;
/** Shorter stints (penalties, repairs) say nothing about when the next stop is due. */
const TYPICAL_STINT = 10 * 60_000;
/** No car runs longer than this on its first tank, so "no stops" on joining later isn't believed. */
const FIRST_STINT = 60 * 60_000;

interface Stint {
  number: number;
  startAt: number | null;
  endAt: number | null;
  /** When it was first seen, for "at least" times. */
  seenFrom: number;
  driver: string | null;
  /** The car's first stint: it began when the race did. */
  opening: boolean;
  /** The car is still in the pits, so it hasn't started. */
  pending: boolean;
  /** When it was recorded, or left the pits. */
  openedAt: number;
  /** The last time since then that the car could have changed drivers: a pit visit or a gap. */
  touchedAt: number | null;
  /** The pit visit it began with; null when that wasn't seen. */
  visit: Visit | null;
  /** The stop count before the stop that began it. */
  base: number;
  /** Only a driver change says it began. */
  uncounted: boolean;
  /** Only the stop count says it began, though the car was being watched. */
  countOnly: boolean;
  /** It may hide a stop, so its start is unknown. */
  doubted: boolean;
  /** The count that began it may have been for an earlier stop. */
  ambiguous: boolean;
}
/** What one leaderboard update says about one car. */
interface Row { stops: number; inPit: boolean; name: string | null; laps: number | null; at: number; contiguous: boolean }
interface Visit {
  in: number | null;
  out: number | null;
  laps: number | null;
  /** It has begun a stint, or been judged. */
  used: boolean;
  /** The pit flag misbehaved (say, the car kept lapping), so it says nothing about times. */
  unsure: boolean;
}
interface Car {
  /** The last stop count two updates agreed on, and the one believed: a drop is doubted at first. */
  feedStops: number;
  stops: number;
  lowSince: number | null;
  stints: Stint[];
  inPit: boolean;
  visit: Visit | null;
  candidate: { name: string; at: number } | null;
  /** An update whose stop count differs, held until the next one agrees. */
  held: Row | null;
  /**
   * A counted stop waiting to see if a pit visit follows; `visit` is an earlier one it may be, and
   * `late` means it may be for the stop that began this stint.
   */
  owed: { at: number; base: number; watched: boolean; visit: Visit | null; late: boolean } | null;
  gapAt: number | null;
  /** Its last update. */
  at: number;
  /** Seen in one update only. */
  isNew: boolean;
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
  let clock: { at: number; start: number } | null = null;
  let race = false;
  /** The race session is up but its clock hasn't started. */
  let onGrid = false;

  const startOf = (stint: Stint) => stint.startAt
    ?? (stint.opening && raceStart !== null && stint.seenFrom - raceStart <= FIRST_STINT ? raceStart : null);

  function newStint(number: number, at: number, more: Partial<Stint> = {}): Stint {
    return {
      number, startAt: null, endAt: null, seenFrom: at, driver: null, opening: false, pending: false, openedAt: at,
      touchedAt: null, visit: null, base: 0, uncounted: false, countOnly: false, doubted: false, ambiguous: false, ...more,
    };
  }

  /** A new count or name still belongs to the stop that began this stint. */
  const justBegun = (stint: Stint, at: number) => stint.touchedAt === null && (stint.pending || at - stint.openedAt <= SETTLE);
  const freshVisit = (car: Car, at: number) => {
    const visit = car.visit;
    return visit && !visit.used && (visit.out === null || at - visit.out <= SETTLE) ? visit : null;
  };

  /** Begins a stint at a pit visit, or with its start (and the last one's end) unseen. */
  function begin(car: Car, visit: Visit | null, at: number, more: Partial<Stint>) {
    const last = car.stints.at(-1)!;
    const number = Math.max(car.stops + 1, last.number + 1);
    const seen = visit && !visit.unsure ? visit : null;
    last.endAt = seen && number === last.number + 1 ? seen.in : null;
    last.pending = false;
    const out = seen?.out ?? null;
    car.stints.push(newStint(number, out ?? at, { startAt: out, pending: !!visit && visit.out === null, visit, ...more }));
    if (visit) visit.used = true;
    car.candidate = null;
    car.owed = null;
    checkVisit(car);
  }

  /** `begin` for a counted stop. */
  function stopped(car: Car, visit: Visit | null, at: number, base: number, countOnly = false) {
    const last = car.stints.at(-1)!;
    begin(car, visit, at, { base, countOnly, ambiguous: last.doubted || car.stops + 1 <= last.number });
  }

  /** A visit as short as a drive-through doesn't settle which stop an ambiguous count was for. */
  function checkVisit(car: Car) {
    const last = car.stints.at(-1)!;
    const visit = last.visit;
    if (!last.ambiguous || !visit || visit.out === null || (visit.in !== null && visit.out - visit.in >= DRIVE_THROUGH)) return;
    doubt(last, visit.out);
    car.stints.at(-2)!.endAt = null;
  }

  /** A stop may have gone unseen during this stint: all that's certain is it ran from `at`. */
  function doubt(stint: Stint, at: number) {
    if (!stint.pending) Object.assign(stint, { startAt: null, opening: false, doubted: true, seenFrom: at });
  }

  /**
   * The feed can glitch, so a new stop count only counts once the next update agrees. It's then
   * applied as of when it was first seen.
   */
  function follow(car: Car, row: Row) {
    const held = car.held;
    car.held = null;
    if (held) {
      const agreed = held.stops > car.feedStops ? row.stops >= held.stops : row.stops <= held.stops;
      update(car, agreed ? held : { ...held, stops: car.feedStops });
    }
    if (row.stops === car.feedStops) update(car, row);
    else car.held = row;
  }

  function followFlag(car: Car, { inPit, laps, at, contiguous }: Row) {
    const last = car.stints.at(-1)!;
    // Across a gap, an earlier pit visit says nothing about the stop that may have happened.
    if (!contiguous) {
      car.visit = null;
      car.gapAt = at;
      last.touchedAt = at;
    }
    if (inPit) {
      if (!car.visit || (car.visit.out !== null && at - car.visit.out > SAME_VISIT)) {
        car.visit = { in: contiguous && !car.inPit ? at : null, out: null, laps, used: last.pending, unsure: false };
        if (last.pending) Object.assign(last, { visit: car.visit, touchedAt: null });
        else last.touchedAt = at;
      } else {
        if (car.visit.out !== null && at - car.visit.out > FLICKER) car.visit.unsure = true;
        car.visit.out = null;
        if (last.visit === car.visit) last.pending = true;
      }
      // Crossing the line on pit road adds one lap.
      if (laps !== null && car.visit.laps !== null && laps - car.visit.laps > 1) car.visit.unsure = true;
    } else {
      const visit = car.visit;
      if (visit && visit.out === null) {
        visit.out = at;
        if (last.visit !== visit) last.touchedAt = at;
      }
      if (last.pending) {
        const seen = !!visit && last.visit === visit && !visit.unsure;
        Object.assign(last, { startAt: seen ? at : null, seenFrom: at, openedAt: at, pending: false });
        checkVisit(car);
      }
    }
    car.inPit = inPit;
  }

  function followCount(car: Car, { stops, at, contiguous }: Row) {
    const before = car.feedStops;
    const last = car.stints.at(-1)!;
    car.feedStops = stops;
    if (car.owed && stops < car.stops) {
      // Taken back before any stint was recorded for it.
      car.stops = Math.max(stops, car.owed.base);
      if (stops <= car.owed.base) car.owed = null;
    }
    if (stops > car.stops) {
      const base = car.owed?.base ?? car.stops;
      const visit = freshVisit(car, at);
      car.stops = stops;
      // A blink of the flag, or a visit a while ago, may be followed by the real one.
      const clear = visit && (visit.out === null || (at - visit.out <= COUNT_LAG && (visit.in === null || visit.out - visit.in >= FLICKER)));
      if (clear) stopped(car, visit, at, base);
      else {
        const late = !visit && !car.owed && justBegun(last, at);
        // Renumbering has to wait: the car may be about to pit again.
        if (late && (last.pending || stops + 1 <= last.number)) recount(car, base);
        else car.owed ??= { at, base, watched: late || (contiguous && (car.gapAt === null || at - car.gapAt > SETTLE)), visit, late };
      }
    } else if (stops > before && stops < car.stops) {
      // The feed lost its count and is counting again from lower down.
      const visit = freshVisit(car, at);
      if (visit && stops === before + 1) {
        const base = car.stops++;
        stopped(car, visit, at, base);
      } else if (!justBegun(last, at)) doubt(last, at);
    }

    const owed = car.owed;
    if (owed) {
      const visit = freshVisit(car, at);
      if (visit && visit !== owed.visit) stopped(car, visit, at, owed.base);
      else if (!owed.watched || !contiguous || at - owed.at >= COUNT_LEAD) {
        // No pit visit followed. It's the one before, an unseen stop, or a stint already recorded.
        if (owed.visit && owed.visit === car.visit) stopped(car, owed.visit, at, owed.base);
        else if (owed.late && contiguous) recount(car, owed.base);
        else if (car.stops + 1 > car.stints.at(-1)!.number) stopped(car, null, at, owed.base, owed.watched && contiguous);
        else doubt(car.stints.at(-1)!, at);
        car.owed = null;
      }
    }

    if (car.feedStops >= car.stops) car.lowSince = null;
    else {
      car.lowSince ??= at;
      // IMSA may take back the latest stop, but a car can't lose the ones before it. The count first
      // seen may be one too high, or anything at all if it lasted only a moment.
      const last = car.stints.at(-1)!;
      const first = car.stints.length === 1;
      const moment = first && car.lowSince - last.openedAt < SETTLE;
      const floor = moment ? 0 : first ? last.base - 1 : last.base;
      if (at - car.lowSince >= SETTLE && car.feedStops >= floor) {
        if (moment) last.base = car.feedStops;
        takeBack(car);
      }
    }
  }

  /** The count moved again for the stop that began this stint: late, or by more than one. */
  function recount(car: Car, base: number) {
    const last = car.stints.at(-1)!;
    const before = car.stints.at(-2);
    if (last.uncounted) last.base = base;
    last.uncounted = false;
    if (car.stops + 1 <= last.number) return;
    last.number = car.stops + 1;
    if (before) before.endAt = null;
    else doubt(last, last.seenFrom);
  }

  /**
   * A lower count has held. A stint only the higher count vouched for goes; any other stays, but
   * its times are in doubt unless someone else got in.
   */
  function takeBack(car: Car) {
    const last = car.stints.at(-1)!;
    const before = car.stints.at(-2);
    const invented = last.countOnly && last.touchedAt === null && car.lowSince! - last.openedAt <= TYPICAL_STINT
      && (!last.driver || last.driver === before?.driver);
    car.stops = car.feedStops;
    car.lowSince = null;
    if (before && invented) {
      car.stints.pop();
      before.endAt = null;
      car.candidate = null;
    } else {
      last.number = Math.max(car.stops + 1, (before?.number ?? 0) + 1);
      if (!before || !last.driver || last.driver === before.driver) {
        if (before) before.endAt = null;
        doubt(last, last.seenFrom);
      }
    }
  }

  function followName(car: Car, { name, inPit, at }: Row) {
    const last = car.stints.at(-1)!;
    const latest = car.visit;
    // A blank name changes nothing. In the pits, or just out and not yet counted, the name may
    // already be the next driver's.
    if (!name || inPit || last.pending) return;
    if (latest && !latest.used && latest.out !== null && at - latest.out < COUNT_LAG) return;
    if (name === last.driver) {
      car.candidate = null;
      return;
    }
    if (car.candidate?.name !== name) car.candidate = { name, at };
    const since = car.candidate!.at;
    // Until a counted stop is settled, the name may be for either stint.
    if (car.owed || at - since < NAME_HOLD) return;

    const before = car.stints.at(-2);
    if (last.driver === null) {
      last.driver = name;
      // Someone else may have been in the car before the gap or pit visit.
      if (last.touchedAt !== null) doubt(last, since);
    } else if (justBegun(last, since)) {
      // The feed was late naming who got in, or the old name is back and nobody did.
      if (last.uncounted && before?.driver === name) {
        car.stints.pop();
        before.endAt = null;
      } else last.driver = name;
    } else {
      // Drivers only change in the pits, so a new name with no chance to has to hold for longer.
      const chance = last.touchedAt !== null && since - last.touchedAt <= SETTLE;
      if (!chance && at - since < SETTLE) return;
      const visit = freshVisit(car, since);
      const seen = visit?.in != null && visit.out! - visit.in >= DRIVE_THROUGH ? visit : null;
      begin(car, seen, since, { driver: name, base: car.stops, uncounted: true });
    }
    car.candidate = null;
  }

  function update(car: Car, row: Row) {
    followFlag(car, row);
    followCount(car, row);

    const last = car.stints.at(-1)!;
    const visit = car.visit;
    if (onGrid && last.opening) Object.assign(last, { openedAt: row.at, touchedAt: null });
    followName(car, row);

    if (visit && !visit.used && visit.out !== null && row.at - visit.out >= SETTLE) {
      visit.used = true;
      const long = visit.in === null || visit.out - visit.in >= DRIVE_THROUGH;
      const fromGrid = last.opening && raceStart !== null && visit.out - raceStart <= SETTLE;
      if (long && !visit.unsure && !fromGrid && !onGrid) doubt(car.stints.at(-1)!, visit.out);
    }
  }

  /** The race start by the race clock, once two readings of it agree. */
  function followClock(results: FeedResults, session: FeedSession | null, at: number) {
    if (!race || raceStart !== null || !session || session.R !== results.R || at === clock?.at) return;
    const elapsed = clockMs(value(session.TT));
    onGrid = elapsed === 0;
    if (!elapsed) return;
    const start = at - elapsed;
    if (clock && Math.abs(clock.start - start) <= NAME_HOLD) raceStart = clock.start;
    clock = { at, start };
  }

  return {
    /** The car with its stops and stints, its stop count the checked one rather than the feed's latest. */
    withPit<T extends { number: string; pitStops: number | null }>(car: T, finished = false): T & { pit?: ImsaPitInfo } {
      const pit = this.info(car.number, finished);
      return { ...car, ...(pit && { pitStops: pit.stops }), pit };
    },

    /**
     * `at` is when the leaderboard changed and `sessionAt` when the clock did: a stalled
     * leaderboard is a gap, however recently the clock ticked.
     */
    observe(results: FeedResults, session: FeedSession | null, at: number, sessionAt = at) {
      if (lastAt !== null && at < lastAt) return;
      race = isRaceSession(results.S ?? '');
      followClock(results, session, sessionAt);
      // The same leaderboard again says nothing new.
      if (at === lastAt) return;
      lastAt = at;
      for (const entry of results.B ?? []) {
        if (!entry.N || !entry.C || typeof entry.PS !== 'number') continue;
        const car = cars.get(entry.N);
        if (car?.at === at) continue;
        const row: Row = {
          stops: entry.PS, inPit: !!entry.P, name: value(entry.F), laps: typeof entry.L === 'number' ? entry.L : null,
          at, contiguous: !!car && at - car.at <= STINT_GAP,
        };
        // A first stop count that the second update doesn't agree with is forgotten.
        if (car && (!car.isNew || car.stops === row.stops)) {
          car.at = at;
          car.isNew = false;
          follow(car, row);
        } else {
          const added: Car = {
            feedStops: row.stops, stops: row.stops, lowSince: null, inPit: row.inPit, visit: null, candidate: null,
            held: null, owed: null, gapAt: null, at, isNew: true,
            // Stops made before the car was first seen can't be taken back.
            stints: [newStint(row.stops + 1, at, { opening: race && row.stops === 0, driver: row.inPit ? null : row.name, base: row.stops })],
          };
          cars.set(entry.N, added);
          update(added, { ...row, contiguous: true });
        }
      }
    },

    /** Times run to the car's last update, so a quiet feed doesn't keep counting. */
    info(number: string, finished = false): ImsaPitInfo | undefined {
      const car = cars.get(number);
      if (!car) return undefined;
      const current = car.stints.at(-1)!;
      const until = (car.inPit && !current.pending && !car.visit?.unsure && car.visit?.in) || car.at;
      // A stop counted with no pit visit yet: the stint may already be over.
      const owed = car.owed;
      const currentStart = owed ? null : startOf(current);
      // Another name has been up for a while, but the car hasn't been in to change drivers.
      const disputed = !!current.driver && !!car.candidate && car.at - car.candidate.at >= NAME_HOLD;

      // Driver changes: each time the known name differs from the last known one. The count is
      // complete only if every stint since the first was seen with a name, and none is in doubt.
      let changes = 0;
      let known: string | null = null;
      for (const s of car.stints) {
        if (!s.driver) continue;
        if (known && s.driver !== known) changes++;
        known = s.driver;
      }
      const nameOnly = (s: Stint) => s.uncounted && s.startAt === null;
      const complete = car.stints.every((s, i) => s.number === i + 1 && (s.driver !== null || s === current)
        && !s.doubted && !nameOnly(s)) && !owed && !disputed;

      // Time in car runs back over consecutive stints with the same driver.
      let first = car.stints.length - 1;
      const sameDriverBefore = (i: number) => i > 0 && !car.stints[i]!.doubted && !nameOnly(car.stints[i - 1]!) && car.stints[i - 1]!.number === car.stints[i]!.number - 1 && car.stints[i - 1]!.driver === current.driver;
      while (current.driver && sameDriverBefore(first)) first--;
      const head = car.stints[first]!;
      const before = car.stints[first - 1];
      // Certain only if the car's first stint, or the previous stint had someone else in it.
      const certain = head.number === 1 || (!!before && before.number === head.number - 1 && before.driver !== null && !nameOnly(before));

      const inPitNow: ImsaTimeInfo = { driver: current.driver, since: null, seconds: null, startSeen: false, text: 'In pit' };
      const stint = current.pending ? inPitNow : timeInfo(disputed ? null : current.driver, currentStart, owed ? car.at : current.seenFrom, until);
      const inCar = current.pending ? inPitNow
        : current.driver && !owed && !disputed ? timeInfo(current.driver, certain ? startOf(head) : null, startOf(head) ?? head.seenFrom, until)
          : null;

      const lengths = car.stints.slice(0, -1)
        .map((s) => (startOf(s) !== null && s.endAt !== null ? s.endAt - startOf(s)! : 0))
        .filter((ms) => ms >= TYPICAL_STINT)
        .slice(-5)
        .sort((a, b) => a - b);
      let nextStop: ImsaPitInfo['nextStop'] = null;
      if (race && !finished && !car.inPit && lengths.length >= 2 && currentStart !== null) {
        const mid = Math.floor(lengths.length / 2);
        const median = lengths.length % 2 ? lengths[mid]! : (lengths[mid - 1]! + lengths[mid]!) / 2;
        const estimatedAt = Math.round(currentStart + median);
        const minutes = Math.max(0, Math.round((estimatedAt - car.at) / 60_000));
        nextStop = { estimatedAt, minutes, text: minutes ? `in about ${minutes} min` : 'due now', basedOnStints: lengths.length };
      }

      const history: ImsaStint[] = car.stints.filter((s) => !s.pending).map((s) => {
        const startedAt = s === current ? currentStart : startOf(s);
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
