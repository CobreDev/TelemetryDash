// The battle finder: the closest fights on track now. Only gaps the feeds give are used: NASCAR's
// gap to the leader for two cars running nose to tail on the lead lap, and IMSA's gap to the car
// ahead in class. Nothing is worked out from lap times.
import { imsaFlag, isRaceSession, STALE_AFTER } from './imsa/live';
import type { ImsaLive } from './imsa/types';

/** Further apart than this (seconds) isn't called a battle. */
export const BATTLE_WITHIN = 1;
const NASCAR_SHOWN = 5;
const PER_CLASS = 2;

export interface BattleCar {
  number: string;
  driver: string | null;
  /** Running position; IMSA: in class. */
  position: number;
}

export interface Battle {
  /** IMSA's class; empty for NASCAR. */
  classId: string;
  ahead: BattleCar;
  behind: BattleCar;
  /** Seconds between them. */
  gap: number;
  text: string;
}

export interface BattleBoard {
  seriesId: string;
  event: string;
  /** When the timing last changed (epoch ms). */
  updatedAt: number;
  /** Why there is no list: no green flag, or timing too old to call "now". */
  paused: 'not-green' | 'old-timing' | null;
  battles: Battle[];
}

export interface BattlesView {
  now: number;
  within: number;
  /** Null when that sport has no race running. */
  nascar: BattleBoard | null;
  imsa: BattleBoard | null;
}

export interface RunningCar {
  number: string;
  driver: string | null;
  position: number;
  /** NASCAR's gap to the leader: seconds, or minus the laps down. */
  gap?: number;
  inPit: boolean;
  out: boolean;
}

const battle = (classId: string, ahead: BattleCar, behind: BattleCar, gap: number): Battle =>
  ({ classId, ahead, behind, gap, text: `${gap.toFixed(3)}s` });

const closest = (list: Battle[], shown: number) => list.sort((a, b) => a.gap - b.gap || a.ahead.position - b.ahead.position).slice(0, shown);

export function nascarBattles(cars: RunningCar[]): Battle[] {
  const order = [...cars].sort((a, b) => a.position - b.position);
  const found = order.flatMap((behind, i) => {
    const ahead = order[i - 1];
    if (!ahead || behind.position !== ahead.position + 1) return [];
    if (ahead.out || behind.out || ahead.inPit || behind.inPit) return [];
    // Both on the lead lap, with the car behind actually further back (equal means no figure).
    if (ahead.gap === undefined || behind.gap === undefined || ahead.gap < 0 || behind.gap <= ahead.gap) return [];
    const gap = Math.round((behind.gap - ahead.gap) * 1000) / 1000;
    const car = ({ number, driver, position }: RunningCar) => ({ number, driver, position });
    return gap <= BATTLE_WITHIN ? [battle('', car(ahead), car(behind), gap)] : [];
  });
  return closest(found, NASCAR_SHOWN);
}

/** IMSA's board; null unless a race is on. */
export function imsaBattles(live: ImsaLive | null, now: number): BattleBoard | null {
  if (!live || !isRaceSession(live.session) || imsaFlag(live.flag) === 'checkered') return null;
  const flag = imsaFlag(live.flag);
  const old = !flag || now - live.updatedAt > STALE_AFTER || now - (live.flagHeardAt ?? 0) > STALE_AFTER;
  const paused = old ? 'old-timing' : flag === 'green' || flag === 'white' ? null : 'not-green';
  const byPlace = new Map(live.cars.map((car) => [`${car.classId}|${car.classPosition}`, car]));
  const found = paused ? [] : live.cars.flatMap((behind) => {
    if (behind.classPosition === null) return [];
    const ahead = byPlace.get(`${behind.classId}|${behind.classPosition - 1}`);
    // A time only ("1.234s"): "2 laps" isn't a fight.
    const seconds = /^(\d+(?:\.\d+)?)s$/.exec(behind.battle?.ahead?.gap ?? '')?.[1];
    if (!ahead || !seconds || ahead.inPit || behind.inPit) return [];
    const gap = Number(seconds);
    if (!(gap > 0 && gap <= BATTLE_WITHIN)) return [];
    const car = (c: typeof behind) => ({ number: c.number, driver: c.driver, position: c.classPosition! });
    return [battle(behind.classId, car(ahead), car(behind), gap)];
  });
  const byClass = Map.groupBy(found, (b) => b.classId);
  return {
    seriesId: 'weathertech',
    event: live.event,
    updatedAt: live.updatedAt,
    paused,
    battles: [...byClass.values()].flatMap((list) => closest(list, PER_CLASS)).sort((a, b) => a.gap - b.gap),
  };
}
