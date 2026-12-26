// IMSA's leaderboard data, as imsa.com's live timing page loads it. Unofficial and
// undocumented: every field is treated as optional.
import type { ImsaBattle, ImsaLive, ImsaLiveCar } from './types';

export interface FeedCar {
  A?: number; C?: string; N?: string; F?: string; V?: string; L?: number; LL?: string; BL?: string;
  PIC?: number; PS?: number; P?: number; D?: string; DIC?: string; GIC?: string;
}
export interface FeedResults { R?: number; S?: string; E?: string; B?: FeedCar[] }
export const isWeatherTechSession = (name: string) => /weathertech/i.test(name);

export const isRaceSession = (name: string) =>
  /\brace\b/i.test(name) && !/\b(?:practice|qualifying|warmup|warm-up)\b/i.test(name);

export interface FeedSession { R?: number; F?: string; TT?: string; TR?: string }

/** Updates older than this mark the table out of date. */
export const STALE_AFTER = 60_000;
/** A session updated this recently is still running: poll quickly and record it. */
export const ACTIVE_FOR = 10 * 60_000;
/** After this long without an update there's no current session to show. */
export const GONE_AFTER = 3 * 3600_000;

export type ImsaFlag = 'checkered' | 'red' | 'yellow' | 'white' | 'green';

/**
 * IMSA's flag words, read one way everywhere (the phone's TowerFlag follows the same rules).
 * "Checkered" contains "red", so it is tested first.
 */
export function imsaFlag(flag: string | null | undefined): ImsaFlag | null {
  const text = flag?.toLowerCase() ?? '';
  if (text.includes('check')) return 'checkered';
  if (text.includes('red')) return 'red';
  if (/yellow|caution|fcy/.test(text)) return 'yellow';
  if (text.includes('white')) return 'white';
  return text.includes('green') ? 'green' : null;
}

type FlagAndClock = { flag: string | null; elapsed?: string | null; remaining?: string | null };

/**
 * One per session, given each look at it in turn. A blank flag, or one left flying, after the
 * chequered flag reads as the finish still. A racing flag with time left and a clock that has
 * moved since means the chequered was the feed's mistake.
 */
export function finishKeeper() {
  let finish: FlagAndClock | undefined;
  return <T extends FlagAndClock>(live: T): T => {
    const flag = imsaFlag(live.flag);
    if (flag === 'checkered') finish = { flag: live.flag, elapsed: live.elapsed, remaining: live.remaining };
    else if (finish) {
      const timeLeft = /^[^-]*[1-9]/.test(live.remaining ?? '');
      if (flag && timeLeft && finish.remaining && live.remaining !== finish.remaining) finish = undefined;
      else {
        // A chequered flag that came without a clock is measured from the first one after it.
        finish.remaining ??= live.remaining;
        return { ...live, flag: finish.flag, elapsed: live.elapsed ?? finish.elapsed, remaining: live.remaining ?? finish.remaining };
      }
    }
    return live;
  };
}

/** The flag and clock of an update, without building its board. */
export function flagAndClock(results: FeedResults, session: FeedSession | null) {
  // A clock or flag from another session would be wrong, so drop it.
  const info = session && session.R === results.R ? session : null;
  return { flag: value(info?.F), elapsed: value(info?.TT), remaining: value(info?.TR) };
}

export type LiveState = 'live' | 'stale' | 'finished';

export function liveState(flag: string | null, age: number): LiveState {
  if (imsaFlag(flag) === 'checkered') return 'finished';
  return age > STALE_AFTER ? 'stale' : 'live';
}

/** The feed writes "--.---", "--:---" or blanks for "no value". */
export const value = (v: string | undefined) => (v && v.trim() && !v.startsWith('--') ? v.trim() : null);

/**
 * The gap between two cars in a class, `behind` following `ahead`. The feed's time is used
 * while they're on the same lap; with a lap or more between them it's laps, never a time.
 */
function gapBetween(ahead: ImsaLiveCar, behind: ImsaLiveCar, feedGap: string | null) {
  // Unknown where either car's lap count is missing.
  const laps = ahead.laps !== null && behind.laps !== null ? ahead.laps - behind.laps : null;
  const lapped = !!feedGap && /lap/i.test(feedGap);
  // One lap apart with a time is normal: the car ahead has crossed the line and this one hasn't.
  if (feedGap && !lapped && (laps === null || laps <= 1)) return /^[\d:.]+$/.test(feedGap) ? `${feedGap.replace(/^\+/, '')}${feedGap.includes(':') ? '' : 's'}` : feedGap;
  if (laps !== null && laps >= 2) return `${laps} laps`;
  return lapped ? feedGap.toLowerCase().replace(/laps\b/, feedGap.trim().startsWith('1 ') ? 'lap' : 'laps') : null;
}

/** Each car's neighbours in class. */
function withBattles(cars: ImsaLiveCar[]): ImsaLiveCar[] {
  const classes = new Map<string, ImsaLiveCar[]>();
  for (const car of cars) if (car.classPosition !== null) classes.set(car.classId, [...(classes.get(car.classId) ?? []), car]);
  for (const list of classes.values()) list.sort((a, b) => a.classPosition! - b.classPosition!);
  const rival = (other: ImsaLiveCar, gap: string | null): ImsaBattle => ({ number: other.number, driver: other.driver, inPit: other.inPit, gap, text: gap ?? '—' });
  return cars.map((car) => {
    const list = classes.get(car.classId);
    const at = list?.indexOf(car) ?? -1;
    if (!list || at < 0) return car;
    // A car missing from the board leaves a hole in the positions, and no neighbour across it.
    const ahead = list[at - 1]?.classPosition === car.classPosition! - 1 ? list[at - 1] : undefined;
    const behind = list[at + 1]?.classPosition === car.classPosition! + 1 ? list[at + 1] : undefined;
    return {
      ...car,
      battle: {
        ...(!behind && list[at + 1] && { behindUnknown: true as const }),
        ahead: ahead ? rival(ahead, gapBetween(ahead, car, car.interval)) : null,
        behind: behind ? rival(behind, gapBetween(car, behind, behind.interval)) : null,
      },
    };
  });
}

/** The safety car and test transponders have no class. */
export const isRacingCar = (car: { N?: string; C?: string }) => !!(car.N && car.C);

export function toLive(results: FeedResults, session: FeedSession | null, updatedAt: number): ImsaLive {
  const cars: ImsaLiveCar[] = (results.B ?? [])
    .filter(isRacingCar)
    .sort((a, b) => (a.A ?? Infinity) - (b.A ?? Infinity))
    .map((car) => {
      const leader = car.PIC === 1;
      return {
        number: car.N!,
        classId: car.C!,
        position: car.A ?? null,
        classPosition: car.PIC ?? null,
        driver: value(car.F),
        vehicle: value(car.V),
        classGap: leader ? 'Leader' : value(car.DIC),
        interval: leader ? null : value(car.GIC),
        laps: car.L ?? null,
        lastLap: value(car.LL),
        bestLap: value(car.BL),
        pitStops: car.PS ?? null,
        inPit: !!car.P,
      };
    });
  return {
    event: results.E ?? '',
    session: results.S ?? '',
    updatedAt,
    ...flagAndClock(results, session),
    // Outside a race the feed's gaps compare best laps, which isn't a battle.
    cars: isRaceSession(results.S ?? '') ? withBattles(cars) : cars,
  };
}
