// IMSA's leaderboard data, as imsa.com's live timing page loads it. Unofficial and
// undocumented: every field is treated as optional.
import type { ImsaLive, ImsaLiveCar } from './types';

export interface FeedCar {
  A?: number; C?: string; N?: string; F?: string; V?: string; L?: number; LL?: string; BL?: string;
  PIC?: number; PS?: number; P?: number; D?: string; DIC?: string; GIC?: string;
}
export interface FeedResults { R?: number; S?: string; E?: string; B?: FeedCar[] }
export const isWeatherTechSession = (name: string) => /weathertech/i.test(name);

export interface FeedSession { R?: number; F?: string; TT?: string; TR?: string }

/** Updates older than this mark the table out of date. */
export const STALE_AFTER = 60_000;
/** A session updated this recently is still running: poll quickly and record it. */
export const ACTIVE_FOR = 10 * 60_000;
/** After this long without an update there's no current session to show. */
export const GONE_AFTER = 3 * 3600_000;

export type LiveState = 'live' | 'stale' | 'finished';

export function liveState(flag: string | null, age: number): LiveState {
  if (flag && /check/i.test(flag)) return 'finished';
  return age > STALE_AFTER ? 'stale' : 'live';
}

/** The feed writes "--.---", "--:---" or blanks for "no value". */
const value = (v: string | undefined) => (v && v.trim() && !v.startsWith('--') ? v.trim() : null);

export function toLive(results: FeedResults, session: FeedSession | null, updatedAt: number): ImsaLive {
  // A clock or flag from another session would be wrong, so drop it.
  const info = session && session.R === results.R ? session : null;
  const cars: ImsaLiveCar[] = (results.B ?? [])
    // The safety car and test transponders have no class.
    .filter((car) => car.N && car.C)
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
        laps: car.L ?? 0,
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
    flag: value(info?.F),
    elapsed: value(info?.TT),
    remaining: value(info?.TR),
    cars,
  };
}
