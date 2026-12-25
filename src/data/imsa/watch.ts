// Where to watch each IMSA session, as published for 2027. Nothing is filled in by habit: a
// session without a published platform says "Not announced".
import { calendar, type ImsaEvent } from './calendar';

/** The IMSA and NBC Sports coverage announcement of December 3, 2026 (NBC Sports' copy). */
export const watchSource = {
  label: 'NBC Sports 2027 IMSA coverage announcement, December 3, 2026',
  url: 'https://www.nbcsports.com/pressbox/press-releases/nbc-sports-to-present-comprehensive-2027-imsa-coverage-across-nbc-peacock-and-nbcsn',
};
export const NOT_ANNOUNCED = 'Not announced';

export interface ImsaBroadcast {
  title: string;
  /** Null where the announcement's date can't be right. */
  date: string | null;
  /** Eastern, as announced; null for "TBD". */
  timeET: string | null;
  platforms: string[];
  watch: string;
}

export interface ImsaWatchSession {
  name: string;
  kind: 'practice' | 'qualifying' | 'race';
  startsAt: number | null;
  date: string | null;
  platforms: string[];
  /** "NBC, Peacock", or "Not announced". */
  watch: string;
}

export interface ImsaWatchEvent {
  eventId: string;
  name: string;
  track: string;
  sessions: ImsaWatchSession[];
  broadcasts: ImsaBroadcast[];
  note: string | null;
}

const show = (title: string, date: string | null, timeET: string | null, ...platforms: string[]): ImsaBroadcast =>
  ({ title, date, timeET, platforms, watch: platforms.join(', ') });
const race = (date: string | null, timeET: string | null, ...platforms: string[]) => show('Race', date, timeET, ...platforms);

interface Published { broadcasts: ImsaBroadcast[]; race: string[]; note?: string }

// `race` is who carries the race live; encores and pre-race shows are only in `broadcasts`.
const published: Record<string, Published> = {
  'daytona-2027': {
    broadcasts: [show('Pre-race show', '2027-01-30', '1:00 PM ET', 'NBC', 'Peacock'), race('2027-01-30', '1:30 PM ET', 'NBC', 'Peacock', 'NBCSN')],
    race: ['NBC', 'Peacock', 'NBCSN'],
    note: 'Peacock has flag-to-flag coverage. NBC carries 5.5 hours, and NBCSN simulcasts parts.',
  },
  'sebring-2027': { broadcasts: [race('2027-03-20', '10:00 AM ET', 'Peacock')], race: ['Peacock'] },
  'long-beach-2027': {
    broadcasts: [race('2027-04-17', null, 'Peacock'), show('Encore', '2027-04-18', '12:00 PM ET', 'NBC')],
    race: ['Peacock'],
  },
  'laguna-seca-2027': { broadcasts: [race('2027-05-02', '3:00 PM ET', 'NBC', 'Peacock')], race: ['NBC', 'Peacock'] },
  'detroit-2027': {
    broadcasts: [race(null, null, 'Peacock')],
    race: ['Peacock'],
    note: 'The announcement lists May 30, which doesn’t match IMSA’s June 4–5 calendar.',
  },
  'watkins-glen-2027': { broadcasts: [race('2027-06-27', '12:00 PM ET', 'Peacock')], race: ['Peacock'] },
  'ctmp-2027': { broadcasts: [race('2027-07-11', '2:00 PM ET', 'Peacock')], race: ['Peacock'] },
  'road-america-2027': { broadcasts: [race('2027-08-08', '4:00 PM ET', 'NBC', 'Peacock')], race: ['NBC', 'Peacock'] },
  'vir-2027': { broadcasts: [race('2027-08-22', '12:00 PM ET', 'Peacock')], race: ['Peacock'] },
  'indianapolis-2027': { broadcasts: [race('2027-09-19', '1:00 PM ET', 'NBC', 'Peacock')], race: ['NBC', 'Peacock'] },
  'road-atlanta-2027': {
    broadcasts: [race('2027-10-09', '12:00 PM ET', 'Peacock'), race('2027-10-09', '3:00 PM ET', 'NBC', 'Peacock')],
    race: ['NBC', 'Peacock'],
    note: 'Peacock from noon; NBC joins at 3:00 PM ET.',
  },
};

function watchEvent(event: ImsaEvent): ImsaWatchEvent {
  const found = published[event.id];
  const session = (name: string, kind: ImsaWatchSession['kind'], startsAt: number | null, date: string | null): ImsaWatchSession => {
    // Peacock is announced for every WeatherTech qualifying session and race; practice isn't
    // mentioned, and neither is the Roar.
    const platforms = !found ? [] : kind === 'race' ? found.race : kind === 'qualifying' ? ['Peacock'] : [];
    return { name, kind, startsAt, date, platforms, watch: platforms.join(', ') || NOT_ANNOUNCED };
  };
  const sessions = (event.sessions ?? []).map((s) => session(
    s.name,
    s.race ? 'race' : /qualifying/i.test(s.name) ? 'qualifying' : 'practice',
    'startsAt' in s ? Date.parse(s.startsAt) : null,
    'date' in s ? s.date : null,
  ));
  // Where IMSA hasn't published session times, the two announced ones still have a platform.
  if (found && !sessions.some((s) => s.kind === 'qualifying')) sessions.unshift(session('Qualifying', 'qualifying', null, null));
  if (found && !sessions.some((s) => s.kind === 'race')) sessions.push(session('Race', 'race', null, found.broadcasts[0]?.date ?? null));
  return { eventId: event.id, name: event.name, track: event.track, sessions, broadcasts: found?.broadcasts ?? [], note: found?.note ?? null };
}

export const imsaWatch: ImsaWatchEvent[] = calendar.map(watchEvent);
