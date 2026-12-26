// "My drivers": where each driver stands, how they last finished and when their series races
// next, across the three NASCAR series and IMSA. Only what a source says: NASCAR publishes no
// entry list ahead of a race, and IMSA's points (server/sources/imsaStandings.ts) aren't joined
// here, so neither is filled in.
import { calendar, trackDate } from './imsa/calendar';
import type { ImsaEntry, ImsaResult } from './imsa/types';
import { easternToEpoch, type FeedRace, type FeedRaceResult } from './nascar/feed';
import { parseDriverName } from './nascar/names';
import type { FeedLivePoints } from './nascar/points';
import { CALENDAR_LABEL, type CalendarSeries } from './calendar';

export interface DriverSeries {
  seriesId: CalendarSeries;
  label: string;
  number: string | null;
  team: string | null;
  /** Points standing after the race named; null without a points source. */
  standing: { position: number; points: number; after: string; date: string } | null;
  last: {
    race: string;
    date: string;
    /** In class for IMSA. */
    position: number;
    classId: string | null;
    /** NASCAR's finishing status when the car wasn't running, else null. */
    status: string | null;
    /** False for a finish from this server's own recording. */
    official: boolean;
  } | null;
  /** The series' next race. */
  next: {
    name: string;
    venue: string;
    date: string;
    startsAt: number | null;
    /** On the published entry list; null when there's no list. */
    entered: boolean | null;
  } | null;
}

export interface DriverCard {
  id: string;
  name: string;
  series: DriverSeries[];
}

export interface DriverSummary {
  id: string;
  name: string;
  series: { seriesId: CalendarSeries; number: string | null }[];
}

export interface DriverList {
  drivers: DriverSummary[];
  /** Series whose data couldn't be read. */
  unavailable: CalendarSeries[];
}

export interface FollowedDrivers {
  drivers: DriverCard[];
  /** Asked-for ids no source has. */
  unknown: string[];
  unavailable: CalendarSeries[];
}

/** One name, however a source punctuates it: "A.J. Allmendinger" and "AJ Allmendinger". */
export function driverId(name: string): string {
  return parseName(name).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[.'’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** The name without NASCAR's markers. */
function parseName(full: string): string {
  const { firstName, lastName } = parseDriverName(full);
  return `${firstName} ${lastName}`.trim();
}

export interface NascarSeriesData {
  seriesId: CalendarSeries;
  /** Finished races with posted official results, newest first. */
  results: { race: FeedRace; results: FeedRaceResult[] }[];
  /** The newest points race's points file. */
  points?: { race: FeedRace; livePoints: FeedLivePoints[] };
  next?: FeedRace;
}

export interface ImsaDriverData {
  /** Published entry lists by event id. */
  entries: Record<string, ImsaEntry[]>;
  /** Finished races, newest first: imported official results and this server's recordings. */
  races: { eventId: string; name: string; date: string; official: boolean; entries: ImsaEntry[]; results: (Pick<ImsaResult, 'number' | 'classPosition'> & { classId?: string })[]; drivers?: Map<string, string> }[];
  nextEventId?: string;
}

export function buildDriverCards(nascar: NascarSeriesData[], imsa: ImsaDriverData): Map<string, DriverCard> {
  const cards = new Map<string, DriverCard>();
  const seriesOf = (full: string, seriesId: CalendarSeries): DriverSeries | undefined => {
    const id = driverId(full);
    if (!id) return undefined;
    let card = cards.get(id);
    if (!card) cards.set(id, (card = { id, name: parseName(full), series: [] }));
    let found = card.series.find((s) => s.seriesId === seriesId);
    if (!found) card.series.push((found = { seriesId, label: CALENDAR_LABEL[seriesId], number: null, team: null, standing: null, last: null, next: null }));
    return found;
  };

  for (const { seriesId, results, points, next } of nascar) {
    // Newest first, so the first sight of a driver gives the car number and the last finish.
    for (const { race, results: rows } of results) {
      for (const r of rows) {
        const s = seriesOf(r.driver_fullname, seriesId);
        if (!s || s.last || !(r.finishing_position > 0)) continue;
        s.number ??= r.car_number;
        s.team = r.team_name?.trim() || null;
        s.last = {
          race: race.race_name.trim(), date: race.race_date.slice(0, 10), position: r.finishing_position,
          classId: null, status: r.finishing_status === 'Running' ? null : r.finishing_status, official: true,
        };
      }
    }
    for (const d of points?.livePoints ?? []) {
      const s = seriesOf(`${d.first_name} ${d.last_name}`, seriesId);
      if (!s) continue;
      s.number ??= d.car_number || null;
      // NASCAR numbers ineligible drivers too, with no points; that isn't a standing.
      if (d.points_position > 0 && d.is_points_eligible && d.points > 0) {
        s.standing = { position: d.points_position, points: d.points, after: points!.race.race_name.trim(), date: points!.race.race_date.slice(0, 10) };
      }
    }
    // A name in the points file with no points and no recent finish says nothing about this series.
    for (const [id, card] of cards) {
      card.series = card.series.filter((s) => s.seriesId !== seriesId || s.standing || s.last);
      if (!card.series.length) cards.delete(id);
    }
    if (!next) continue;
    const upcoming = {
      name: next.race_name.trim(), venue: next.track_name, date: next.race_date.slice(0, 10),
      startsAt: next.race_date.endsWith('T00:00:00') ? null : easternToEpoch(next.race_date), entered: null,
    };
    for (const card of cards.values()) for (const s of card.series) if (s.seriesId === seriesId) s.next = upcoming;
  }

  // The next race's entry list first, so its car number and team are the ones shown.
  const lists = Object.entries(imsa.entries).sort(([a], [b]) => Number(b === imsa.nextEventId) - Number(a === imsa.nextEventId));
  for (const entries of [...lists.map(([, list]) => list), ...imsa.races.map((r) => r.entries)]) {
    for (const entry of entries) {
      for (const driver of entry.drivers) {
        const s = seriesOf(driver, 'weathertech');
        if (!s || s.number) continue;
        s.number = entry.number;
        s.team = entry.team;
      }
    }
  }

  for (const race of imsa.races) {
    const finish = (name: string, number: string) => {
      const s = seriesOf(name, 'weathertech');
      const row = race.results.find((r) => r.number === number);
      if (!s || s.last || !row?.classPosition) return;
      s.number ??= number;
      s.last = {
        race: race.name, date: race.date, position: row.classPosition, official: race.official, status: null,
        classId: race.entries.find((e) => e.number === number)?.classId ?? row.classId ?? null,
      };
    };
    for (const entry of race.entries) for (const driver of entry.drivers) finish(driver, entry.number);
    // With no lineup for the race, only the driver in each car at the finish is known.
    for (const [number, driver] of race.drivers ?? []) if (!race.entries.some((e) => e.number === number)) finish(driver, number);
  }

  const event = calendar.find((e) => e.id === imsa.nextEventId);
  if (event) {
    const race = event.sessions?.find((s) => s.race);
    const startsAt = race && 'startsAt' in race ? Date.parse(race.startsAt) : null;
    const list = imsa.entries[event.id];
    for (const card of cards.values()) {
      for (const s of card.series) {
        if (s.seriesId !== 'weathertech') continue;
        s.next = {
          name: event.name, venue: event.track,
          date: startsAt !== null ? trackDate(startsAt, event.zone) : race && 'date' in race ? race.date : event.ends,
          startsAt,
          entered: list ? list.some((e) => e.drivers.some((d) => driverId(d) === card.id)) : null,
        };
      }
    }
  }
  return cards;
}
