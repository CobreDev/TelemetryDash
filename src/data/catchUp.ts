// "Catch me up": what changed between the session as this browser last saw it and now. Only the
// two looks are compared, plus what the feed keeps a history of (NASCAR's flags and pit stops,
// IMSA's stop and driver-change counts), so nothing in between is guessed.
import type { OverviewView } from '../cards/overview.model';
import type { RaceControlView } from '../cards/raceControl.model';
import type { PitRoadView } from '../cards/tabs.model';
import { plural } from '../format/format';
import { imsaFlag } from './imsa/live';
import { SAME_SESSION, type ImsaLive } from './imsa/types';

/** Away this long counts as not having been looking. */
export const AWAY = 2 * 60_000;

export interface SeenCar {
  number: string;
  /** Empty where there's only one class. */
  classId: string;
  /** In class where there are classes. */
  position: number | null;
  driver: string | null;
  inPit: boolean;
  out?: boolean;
  /** IMSA: its own stop count. */
  stops?: number | null;
  /** NASCAR: the leader's lap at each stop. */
  stopLaps?: number[];
  driverChanges?: number;
  /** False when stints went unseen, so there may have been more changes. */
  changesComplete?: boolean;
}

export interface SeenFlag { key: string; lap: number; label: string; text: string }

export interface Look {
  /** Changes with the session. */
  session: string;
  /** When this browser saw it (its own clock). */
  at: number;
  /** IMSA: when the timing last changed. */
  dataAt?: number;
  /** NASCAR: the leader's completed laps. */
  lap?: number;
  /** Practice and qualifying: ranked by best lap, so there's no leader to lose or pit stop to count. */
  practice?: boolean;
  /** IMSA: the flag flying. */
  flag?: string | null;
  /** NASCAR: every flag and stage entry race control has. */
  flags?: SeenFlag[];
  cars: SeenCar[];
}

export interface Tracked {
  /** The newest look. */
  seen?: Look;
  /** The last look before an absence; kept until dismissed. */
  since?: Look;
}

/** Folds in a look. Coming back after an absence keeps the last one from before it to compare with. */
export function track({ seen, since }: Tracked, now: Look): Tracked {
  if (seen && now.at - seen.at > AWAY) return { seen: now, since: seen };
  // The session changed while being watched: the old comparison is over.
  if (seen && seen.session !== now.session) return { seen: now };
  return { seen: now, since };
}

/** `GET /series/weathertech/flags`: the flag periods the server saw, times by its own clock. */
export interface FlagHistory {
  live: {
    event: string;
    session: string;
    periods: { flag: string; from: number; to: number | null; gapBefore: boolean }[];
  } | null;
  now: number;
}

export interface FlagNews {
  history: FlagHistory;
  /** When this browser got the answer, by its own clock: the two clocks can differ. */
  received: number;
  /** A time by this browser's clock as shown. */
  time: (at: number) => string;
}

const FLAG_NAME: Record<string, string> = { green: 'Green flag', yellow: 'Caution', red: 'Red flag', white: 'White flag', checkered: 'Checkered flag' };

/**
 * The flag periods running or begun since the last look, oldest first. Null when the server has
 * none for this session.
 */
export function imsaFlagLines(since: Look, { history, received, time }: FlagNews): string[] | null {
  const session = history.live;
  if (!session?.periods.length || `${session.event}|${session.session}` !== since.session) return null;
  const local = (server: number) => received - (history.now - server);
  const lines = session.periods.flatMap((period, index) => {
    const from = local(period.from);
    const to = period.to === null ? null : local(period.to);
    const next = session.periods[index + 1];
    // Set when nothing was seen after this one until the next.
    const unseen = to !== null && next?.gapBefore && local(next.from) > to ? local(next.from) : null;
    if (to !== null && (unseen ?? to) <= since.at) return [];
    const length = to === null ? '' : `${unseen === null ? '' : 'at least '}${Math.max(1, Math.floor((to - from) / 60_000))} min`;
    const when = to === null ? `since ${time(from)}` : `${time(from)} to ${time(to)}, ${length}`;
    const notes = [
      from <= since.at && 'was already out',
      period.gapBefore && 'may have begun earlier',
      unseen !== null && `not seen from ${time(to!)} to ${time(unseen)}`,
    ].filter(Boolean);
    return [`${FLAG_NAME[period.flag] ?? capital(period.flag)}: ${[when, ...notes].join(' · ')}`];
  });
  const first = local(session.periods[0]!.from);
  const shown = lines.slice(-FLAGS_SHOWN);
  if (lines.length > FLAGS_SHOWN) shown.unshift(`${lines.length - FLAGS_SHOWN} earlier flag periods aren’t listed.`);
  if (first > since.at) shown.unshift(`Flags weren’t seen before ${time(first)}.`);
  return shown;
}

export interface Summary {
  /** A different session: there's nothing to compare. */
  newSession: boolean;
  pinned: { number: string; classId: string; lines: string[] }[];
  flags: string[];
  leaders: string[];
  /** The rest of the field's pit stops and driver changes. */
  field: string[];
}

const newStops = (was: SeenCar | undefined, is: SeenCar, since: Look): number[] =>
  (is.stopLaps ?? []).filter((lap) => lap >= (since.lap ?? 0) && !was?.stopLaps?.includes(lap)).sort((a, b) => a - b);

const stopCount = (was: SeenCar | undefined, is: SeenCar, since: Look) =>
  is.stopLaps ? newStops(was, is, since).length
    : typeof is.stops === 'number' && typeof was?.stops === 'number' ? Math.max(0, is.stops - was.stops) : 0;

const changeCount = (was: SeenCar | undefined, is: SeenCar) =>
  Math.max(0, (is.driverChanges ?? 0) - (was?.driverChanges ?? is.driverChanges ?? 0));

const listed = (laps: number[]) => (laps.length < 2 ? laps.join('') : `${laps.slice(0, -1).join(', ')} and ${laps.at(-1)}`);

function carLines(was: SeenCar | undefined, is: SeenCar | undefined, since: Look, className: (id: string) => string): string[] {
  if (!is) return ['Not in the timing now.'];
  const where = (position: number) => `P${position}${is.classId ? ` in ${className(is.classId)}` : ''}`;
  const lines: string[] = [];
  if (is.out) lines.push(was?.out ? 'Still out.' : 'Now out.');
  else if (is.position === null) lines.push('No position now.');
  else if (!was) lines.push(`${where(is.position)} now. Not in the timing when you last looked.`);
  else if (was.position === null || was.out) lines.push(`${where(is.position)} now.`);
  else if (was.position === is.position) lines.push(`${where(is.position)}, as before.`);
  else {
    const gained = was.position - is.position;
    lines.push(`${where(is.position)}, ${gained > 0 ? 'up' : 'down'} ${Math.abs(gained)} from P${was.position}.`);
  }
  const stops = stopCount(was, is, since);
  if (stops && is.stopLaps) {
    lines.push(`${plural(stops, 'pit stop')}, on lap ${listed(newStops(was, is, since))}.`);
  } else if (stops) lines.push(`${plural(stops, 'pit stop')} (${is.stops} in all).`);
  if (is.inPit && !is.out) lines.push('In the pits now.');
  const changes = changeCount(was, is);
  const atLeast = is.changesComplete === false ? 'At least ' : '';
  const swapped = !!was?.driver && !!is.driver && was.driver !== is.driver;
  if (changes) {
    lines.push(`${atLeast}${plural(changes, 'driver change')}${is.driver ? `; ${is.driver} ${swapped ? `is in now (was ${was.driver})` : 'is in now'}` : ''}.`);
  } else if (swapped) lines.push(`Driver now ${is.driver} (was ${was.driver}).`);
  return lines;
}

/** How many flag entries the summary lists; older ones are counted. */
const FLAGS_SHOWN = 8;

export function catchUp(
  since: Look,
  now: Look,
  pins: string[],
  className: (id: string) => string = (id) => id,
  /** IMSA: the server's flag periods. Without them only the flag then and now is known. */
  news?: FlagNews,
): Summary {
  const summary: Summary = { newSession: false, pinned: [], flags: [], leaders: [], field: [] };
  const stale = since.dataAt !== undefined && now.dataAt !== undefined && Math.abs(now.dataAt - since.dataAt) > SAME_SESSION;
  if (since.session !== now.session || stale) return { ...summary, newSession: true };

  const before = new Map(since.cars.map((car) => [car.number, car]));
  const after = new Map(now.cars.map((car) => [car.number, car]));

  summary.pinned = pins
    .filter((number) => before.has(number) || after.has(number))
    .map((number) => ({ number, is: after.get(number), was: before.get(number) }))
    .sort((a, b) => (a.is?.position ?? Infinity) - (b.is?.position ?? Infinity))
    .map(({ number, is, was }) => ({ number, classId: (is ?? was)!.classId, lines: carLines(was, is, since, className) }));

  if (now.flags) {
    const known = new Set(since.flags?.map((flag) => flag.key));
    const fresh = now.flags.filter((flag) => !known.has(flag.key) && flag.lap >= (since.lap ?? 0)).sort((a, b) => a.lap - b.lap);
    summary.flags = fresh.slice(-FLAGS_SHOWN).map((flag) => `${flag.label}: ${flag.text}`);
    if (fresh.length > FLAGS_SHOWN) summary.flags.unshift(`${fresh.length - FLAGS_SHOWN} earlier entries are in Race control.`);
  } else if (news && (summary.flags = imsaFlagLines(since, news) ?? []).length) {
    // The server's periods say it all.
  } else {
    const [was, is] = [imsaFlag(since.flag), imsaFlag(now.flag)];
    if (was && is) summary.flags = [was === is ? `${capital(is)} flag then and now.` : `${capital(was)} flag when you last looked, ${is} now.`];
  }

  if (!now.practice) {
    const leaders = (cars: SeenCar[]) => new Map(cars.filter((car) => car.position === 1 && !car.out).map((car) => [car.classId, car]));
    const led = leaders(since.cars);
    for (const [classId, car] of leaders(now.cars)) {
      const old = led.get(classId);
      if (!old || old.number === car.number) continue;
      const label = classId ? `${className(classId)} leader` : 'Leader';
      const named = (c: SeenCar) => `#${c.number}${!classId && c.driver ? ` ${c.driver}` : ''}`;
      summary.leaders.push(`${label}: ${named(car)} (was ${named(old)}).`);
    }
  }

  const others = now.cars.filter((car) => !pins.includes(car.number));
  const count = (of: (car: SeenCar) => number) => {
    const each = others.map(of).filter(Boolean);
    return { total: each.reduce((a, n) => a + n, 0), cars: each.length };
  };
  const tally = (noun: string, { total, cars }: { total: number; cars: number }) =>
    total && summary.field.push(`${plural(total, noun)} by ${plural(cars, pins.length ? 'other car' : 'car')}.`);
  tally('pit stop', count((car) => stopCount(before.get(car.number), car, since)));
  tally('driver change', count((car) => changeCount(before.get(car.number), car)));
  return summary;
}

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

export function imsaLook(data: ImsaLive): Omit<Look, 'at'> {
  return {
    session: `${data.event}|${data.session}`,
    dataAt: data.updatedAt,
    flag: data.flag,
    cars: data.cars.map((car) => ({
      number: car.number,
      classId: car.classId,
      position: car.classPosition,
      driver: car.driver,
      inPit: car.inPit,
      stops: car.pitStops,
      driverChanges: car.pit?.driverChanges,
      changesComplete: car.pit?.driverChangesComplete,
    })),
  };
}

/** `raceControl` and `pitRoad` are only given for races. */
export function nascarLook(
  session: string,
  overview: OverviewView,
  raceControl?: RaceControlView,
  pitRoad?: PitRoadView,
): Omit<Look, 'at'> {
  const stops = Map.groupBy(pitRoad?.latest ?? [], (stop) => stop.carNumber);
  return {
    session,
    lap: overview.atLap,
    practice: overview.mode === 'practice',
    flags: (raceControl?.entries ?? [])
      .filter((entry) => entry.kind === 'flag' || entry.kind === 'stage')
      // The text is part of the key: a lap's caution can turn into a red flag.
      .map((entry) => ({ key: `${entry.id}|${entry.text}`, lap: entry.lap, label: entry.lapLabel, text: entry.text })),
    cars: overview.rows.map((row) => ({
      number: row.carNumber,
      classId: '',
      position: row.position,
      driver: `${row.firstName} ${row.lastName}`.trim(),
      inPit: !!row.pit,
      out: row.out && overview.mode !== 'practice',
      stopLaps: pitRoad && (stops.get(row.carNumber) ?? []).map((stop) => Number(stop.lap)),
    })),
  };
}
