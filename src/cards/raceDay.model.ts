// The race preview and the last race's recap. NASCAR and IMSA come in one shape, so the web and
// the iPhone draw both the same way. Everything here is published or recorded; nothing is filled in.
import { calendar, trackDate, type ImsaEvent } from '../data/imsa/calendar';
import { imsaFlag } from '../data/imsa/live';
import type { ImsaEntry, ImsaLive, ImsaSnapshot } from '../data/imsa/types';
import { imsaWatch, NOT_ANNOUNCED } from '../data/imsa/watch';
import { easternToEpoch, type FeedRace, type FeedRaceResult, type FeedWeekendRace } from '../data/nascar/feed';
import { parseDriverName } from '../data/nascar/names';
import type { OverviewEntry } from '../data/nascar/overview';
import type { FeedLivePoints } from '../data/nascar/points';
import { weathertech } from '../series/profiles';
import { plural } from '../format/format';
import { buildScheduleView } from './weekend.model';

export interface Fact { label: string; value: string }
export interface RaceRow {
  /** A finishing or points position, or the year of a past win. */
  label: string;
  number: string;
  name: string;
  value: string;
}
export interface RaceGroup {
  title: string;
  /** IMSA's class; empty otherwise. */
  classId: string;
  rows: RaceRow[];
}

export interface RacePreview {
  seriesId: string;
  name: string;
  venue: string;
  location: string | null;
  /** The race's day at the track, "2027-02-21". */
  date: string;
  /** Epoch ms; null until a start time is published. */
  startsAt: number | null;
  facts: Fact[];
  sessions: { name: string; date: string; startsAt: number | null; watch: string | null }[];
  groups: RaceGroup[];
  notes: string[];
}

export interface RaceRecap {
  seriesId: string;
  name: string;
  venue: string;
  date: string;
  /** False for anything but posted official results. */
  official: boolean;
  facts: Fact[];
  groups: RaceGroup[];
  notes: string[];
}

const classNameOf = (id: string) => weathertech.classes.find((c) => c.id === id)?.name ?? id;

const dayFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
/** "Nov 8, 2026" for "2026-11-08…". */
const shortDay = (date: string) => dayFmt.format(Date.parse(date.slice(0, 10)));

const nameOf = (full: string) => {
  const { firstName, lastName } = parseDriverName(full);
  return `${firstName} ${lastName}`.trim();
};

const fact = (label: string, value: string | null | undefined): Fact[] => (value ? [{ label, value }] : []);

/** The top of the points after `race`, from its points file; none without one. */
function pointsGroup(points: FeedLivePoints[] | undefined, race: { race_name: string; race_date: string } | undefined, shown: number): RaceGroup[] {
  if (!points || !race) return [];
  const ranked = points.filter((d) => d.points_position > 0).sort((a, b) => a.points_position - b.points_position).slice(0, shown);
  if (!ranked.length) return [];
  return [{
    title: `Points after the ${race.race_name.trim()}, ${shortDay(race.race_date)}`,
    classId: '',
    rows: ranked.map((d) => ({ label: String(d.points_position), number: d.car_number, name: nameOf(`${d.first_name} ${d.last_name}`), value: `${d.points} pts` })),
  }];
}

export function nascarPreview({ seriesId, race, now, location, winners, standings }: {
  seriesId: string;
  race: FeedRace;
  now: number;
  location?: string;
  winners: { race: FeedRace; winner: FeedRaceResult }[];
  standings?: { race: FeedWeekendRace; livePoints?: FeedLivePoints[] };
}): RacePreview {
  const schedule = buildScheduleView(seriesId, race, now);
  const startsAt = race.race_date.endsWith('T00:00:00') ? null : easternToEpoch(race.race_date);
  const stages = [race.stage_1_laps, race.stage_2_laps, race.stage_3_laps, race.stage_4_laps].filter((n): n is number => !!n && n > 0);
  return {
    seriesId,
    name: race.race_name.trim(),
    venue: race.track_name,
    location: location ?? null,
    date: race.race_date.slice(0, 10),
    startsAt,
    facts: [
      ...fact('Laps', race.scheduled_laps ? String(race.scheduled_laps) : null),
      ...fact('Distance', race.scheduled_distance ? `${race.scheduled_distance} mi` : null),
      // Stages are listed only when they add up to the race.
      ...fact('Stages', stages.length && stages.reduce((a, n) => a + n, 0) === race.scheduled_laps ? stages.join(' · ') : null),
      ...fact('TV', schedule.tv?.name),
      ...fact('Radio', schedule.radio),
    ],
    // Without published on-track times the schedule is just the race, which is above already.
    sessions: race.schedule?.some((e) => e.run_type >= 1 && e.run_type <= 3)
      ? schedule.sessions.map((s) => ({ name: s.name, date: trackDate(s.startsAt, 'America/New_York'), startsAt: s.timed ? s.startsAt : null, watch: s.watch }))
      : [],
    groups: [
      ...(winners.length ? [{
        title: 'Last winners here',
        classId: '',
        rows: winners.map(({ race: held, winner }) => ({
          label: held.race_date.slice(0, 4), number: winner.car_number, name: nameOf(winner.driver_fullname), value: held.race_name.trim(),
        })),
      }] : []),
      ...pointsGroup(standings?.livePoints, standings?.race, 10),
    ],
    notes: winners.length ? [] : ['No earlier winner at this track was found.'],
  };
}

const TOP = 10;

/** `results` are the posted official ones; without them `order` is the running order at the end. */
export function nascarRecap({ seriesId, race, weekend, results, order, livePoints }: {
  seriesId: string;
  race: FeedRace;
  weekend?: FeedWeekendRace;
  results?: FeedRaceResult[];
  order: OverviewEntry[];
  livePoints?: FeedLivePoints[];
}): RaceRecap {
  const base = { seriesId, name: race.race_name.trim(), venue: race.track_name, date: race.race_date.slice(0, 10) };
  if (!results) {
    return {
      ...base,
      official: false,
      facts: [],
      groups: [{
        title: 'Order at the last lap',
        classId: '',
        rows: order.slice(0, TOP).map((e) => ({ label: String(e.position), number: e.carNumber, name: nameOf(e.fullName), value: e.out ? 'Out' : '' })),
      }],
      notes: ['NASCAR hasn’t posted official results. This is each car’s running position on its last lap.'],
    };
  }
  const rows = results.filter((r) => r.finishing_position > 0).sort((a, b) => a.finishing_position - b.finishing_position);
  const car = (r: FeedRaceResult) => `#${r.car_number} ${nameOf(r.driver_fullname)}`;
  const led = [...rows].sort((a, b) => b.laps_led - a.laps_led)[0];
  const gained = (r: FeedRaceResult) => (r.starting_position > 0 && !r.disqualified ? r.starting_position - r.finishing_position : 0);
  const mover = [...rows].sort((a, b) => gained(b) - gained(a))[0];
  const first = rows.find((r) => r.starting_position === 1);
  const margin = weekend?.margin_of_victory?.trim();
  const stages = ([1, 2, 3] as const).flatMap((n) => {
    const d = livePoints?.find((p) => p[`stage_${n}_winner`]);
    return d ? [{ label: `Stage ${n}`, value: `#${d.car_number} ${nameOf(`${d.first_name} ${d.last_name}`)}` }] : [];
  });
  const out = rows.filter((r) => r.finishing_status !== 'Running').length;
  return {
    ...base,
    official: true,
    facts: [
      // A bare number is seconds; anything else is NASCAR's own wording.
      ...fact('Margin', margin && /^\d*\.?\d+$/.test(margin) ? `${Number(margin).toFixed(3)}s` : margin),
      ...fact('Cautions', weekend && `${weekend.number_of_cautions} for ${plural(weekend.number_of_caution_laps, 'lap')}`),
      ...fact('Lead changes', weekend && `${weekend.number_of_lead_changes} among ${plural(weekend.number_of_leaders, 'driver')}`),
      ...stages,
      ...fact('Most laps led', led && led.laps_led > 0 ? `${car(led)}, ${led.laps_led}` : null),
      ...fact('Most places gained', mover && gained(mover) > 0 ? `${car(mover)}, ${gained(mover)}` : null),
      ...fact('Started first', first && `${car(first)}, finished ${first.finishing_position}`),
      ...fact('Not running at the end', out ? plural(out, 'car') : null),
    ],
    groups: [
      {
        title: 'Finish',
        classId: '',
        rows: rows.slice(0, TOP).map((r) => ({
          label: String(r.finishing_position), number: r.car_number, name: nameOf(r.driver_fullname), value: `from ${r.starting_position}`,
        })),
      },
      ...pointsGroup(livePoints, race, 5),
    ],
    notes: [],
  };
}

/** The first event with a race still to finish; the Roar has none. */
export function nextImsaRace(now: number): ImsaEvent | undefined {
  return calendar.find((event) => {
    if (event.id.startsWith('roar')) return false;
    const race = event.sessions?.find((s) => s.race);
    if (race && 'startsAt' in race && race.endsAt) return Date.parse(race.endsAt) > now;
    return (race && 'date' in race ? race.date : event.ends) >= trackDate(now, event.zone);
  });
}

const teamOf = (entries: ImsaEntry[] | undefined, number: string, classId?: string) =>
  entries?.find((e) => e.number === number && (!classId || e.classId === classId))?.team;

export function imsaPreview(event: ImsaEvent, { entries, previous }: {
  entries?: ImsaEntry[];
  /** Last year's official results at this event, where they've been imported. */
  previous?: { year: string; results: ImsaSnapshot; entries: ImsaEntry[] };
}): RacePreview {
  const race = event.sessions?.find((s) => s.race);
  const startsAt = race && 'startsAt' in race ? Date.parse(race.startsAt) : null;
  const endsAt = race && 'startsAt' in race && race.endsAt ? Date.parse(race.endsAt) : null;
  const watch = imsaWatch.find((w) => w.eventId === event.id);
  const announced = (value: string | undefined) => (value && value !== NOT_ANNOUNCED ? value : null);
  const counts = weathertech.classes.flatMap(({ id }) => {
    const count = entries?.filter((e) => e.classId === id).length;
    return count ? [`${classNameOf(id)} ${count}`] : [];
  });
  const winners = !previous ? [] : weathertech.classes.flatMap(({ id }) => {
    const won = previous.results.results.find((r) => r.classPosition === 1 && previous.entries.some((e) => e.number === r.number && e.classId === id));
    return won ? [{ label: previous.year, number: won.number, name: teamOf(previous.entries, won.number) ?? `Car ${won.number}`, value: classNameOf(id) }] : [];
  });
  return {
    seriesId: 'weathertech',
    name: event.name,
    venue: event.track,
    location: null,
    date: race ? ('date' in race ? race.date : trackDate(startsAt!, event.zone)) : event.starts,
    startsAt,
    facts: [
      ...fact('Length', startsAt !== null && endsAt !== null ? plural(Math.round((endsAt - startsAt) / 360_000) / 10, 'hour') : null),
      ...fact('TV', announced(watch?.sessions.find((s) => s.kind === 'race')?.watch)),
      ...fact('At-track radio', event.frequency),
      ...fact('Entries', counts.join(' · ')),
    ],
    sessions: (event.sessions ?? []).map((s) => ({
      name: s.name,
      date: 'date' in s ? s.date : trackDate(Date.parse(s.startsAt), event.zone),
      startsAt: 'startsAt' in s ? Date.parse(s.startsAt) : null,
      watch: announced(watch?.sessions.find((w) => w.name === s.name)?.watch),
    })),
    groups: winners.length ? [{ title: `Class winners in ${previous!.year}`, classId: '', rows: winners }] : [],
    notes: [
      ...(entries?.length && event.entryRevision ? [`Entries are from IMSA’s pre-event list of ${shortDay(event.entryRevision)}.`] : []),
      ...(winners.length ? [] : ['No earlier winners for this event are available here.']),
      'IMSA points standings aren’t available here.',
    ],
  };
}

/** A recorded race, only if the recording saw the checkered flag. */
export function imsaRecap(race: { name: string; updatedAt: number; board: ImsaLive }, entries?: ImsaEntry[]): RaceRecap | undefined {
  const { board } = race;
  if (imsaFlag(board.flag) !== 'checkered') return undefined;
  const event = calendar.find((e) => e.name === race.name);
  const laps = Math.max(0, ...board.cars.map((car) => car.laps));
  return {
    seriesId: 'weathertech',
    name: race.name,
    venue: event?.track ?? '',
    date: trackDate(race.updatedAt, event?.zone ?? 'America/New_York'),
    official: false,
    facts: [...fact('Laps', laps ? String(laps) : null), ...fact('Cars', String(board.cars.length))],
    groups: weathertech.classes.flatMap(({ id }) => {
      const top = board.cars.filter((car) => car.classId === id && car.classPosition !== null && car.classPosition <= 3)
        .sort((a, b) => a.classPosition! - b.classPosition!);
      return top.length ? [{
        title: classNameOf(id),
        classId: id,
        rows: top.map((car) => ({
          label: String(car.classPosition),
          number: car.number,
          name: teamOf(entries, car.number, id) ?? car.team ?? car.vehicle ?? `Car ${car.number}`,
          value: car.classPosition === 1 ? plural(car.laps, 'lap') : car.classGap ?? '',
        })),
      }] : [];
    }),
    notes: ['Unofficial: the order this server last recorded after the checkered flag.'],
  };
}
