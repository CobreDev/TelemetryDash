// The season calendar across series, and its .ics form. A start time nobody has published is
// left out (an all-day entry marked TBA), never guessed; so is a finish time.
import { calendar as imsaCalendar, trackDate } from './imsa/calendar';
import { imsaWatch, NOT_ANNOUNCED } from './imsa/watch';
import { easternToEpoch, type FeedRace } from './nascar/feed';
import { tvNetwork } from './nascar/networks';
import { etDateKey } from './nascar/weekend';

export const CALENDAR_SERIES = ['cup', 'oreilly', 'craftsman', 'weathertech'] as const;
export type CalendarSeries = (typeof CALENDAR_SERIES)[number];
export const CALENDAR_LABEL: Record<CalendarSeries, string> = { cup: 'NASCAR Cup', oreilly: 'NASCAR O’Reilly', craftsman: 'NASCAR Trucks', weathertech: 'IMSA' };

export interface CalendarEvent {
  /** Stable, so importing again updates the entry. */
  id: string;
  seriesId: CalendarSeries;
  name: string;
  track: string;
  /** The race day at the track; with the day unannounced, the first day of the weekend. */
  date: string;
  /** Last day; differs from `date` for a weekend window or a race over midnight. */
  endDate: string;
  /** Null when no start time has been published. */
  startsAt: number | null;
  endsAt: number | null;
  tv: string | null;
  done: boolean;
}

export interface CalendarView {
  events: CalendarEvent[];
  /** Series whose schedule couldn't be read. */
  unavailable: CalendarSeries[];
}

/** NASCAR writes midnight ET for a start it hasn't published. */
export function nascarEvents(seriesId: CalendarSeries, races: FeedRace[], now: number): CalendarEvent[] {
  return races.map((race) => {
    const date = race.race_date.slice(0, 10);
    const startsAt = race.race_date.endsWith('T00:00:00') ? null : easternToEpoch(race.race_date);
    return {
      id: `${seriesId}-${race.race_id}`,
      seriesId,
      name: race.race_name.trim(),
      track: race.track_name,
      date,
      endDate: date,
      startsAt,
      endsAt: null,
      tv: tvNetwork(race.television_broadcaster)?.name ?? null,
      // No finish time is published; a race counts as done 5 hours after its start.
      done: startsAt === null ? date < etDateKey(now) : startsAt + 5 * 3600_000 < now,
    };
  });
}

export function imsaEvents(now: number): CalendarEvent[] {
  return imsaCalendar.map((event) => {
    const race = event.sessions?.find((s) => s.race);
    const startsAt = race && 'startsAt' in race ? Date.parse(race.startsAt) : null;
    const endsAt = race && 'startsAt' in race && race.endsAt ? Date.parse(race.endsAt) : null;
    const date = race ? ('date' in race ? race.date : trackDate(startsAt!, event.zone)) : event.starts;
    const endDate = endsAt !== null ? trackDate(endsAt, event.zone) : race ? date : event.ends;
    const watch = imsaWatch.find((w) => w.eventId === event.id)?.sessions.find((s) => s.kind === 'race')?.watch;
    return {
      id: `weathertech-${event.id}`,
      seriesId: 'weathertech',
      name: event.name,
      track: event.track,
      date,
      endDate,
      startsAt,
      endsAt,
      tv: watch && watch !== NOT_ANNOUNCED ? watch : null,
      done: endsAt !== null ? endsAt < now : endDate < trackDate(now, event.zone),
    };
  });
}

const escapeText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** RFC 5545 lines are at most 75 bytes; the rest continues on lines starting with a space. */
function fold(line: string): string {
  const bytes = new TextEncoder();
  let out = '';
  let used = 0;
  for (const char of line) {
    const size = bytes.encode(char).length;
    if (used + size > 75) {
      out += '\r\n ';
      used = 1;
    }
    out += char;
    used += size;
  }
  return out;
}

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const day = (date: string, add = 0) => new Date(Date.parse(`${date}T12:00:00Z`) + add * 86_400_000).toISOString().slice(0, 10).replace(/-/g, '');

export function buildIcs(events: CalendarEvent[], now: number): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TelemetryDash//Season calendar//EN', 'CALSCALE:GREGORIAN'];
  for (const e of events) {
    const timed = e.startsAt !== null;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.id}@telemetrydash`,
      `DTSTAMP:${stamp(now)}`,
      // With no published finish the entry has no end, rather than a made-up length.
      ...(timed
        ? [`DTSTART:${stamp(e.startsAt!)}`, ...(e.endsAt === null ? [] : [`DTEND:${stamp(e.endsAt)}`])]
        : [`DTSTART;VALUE=DATE:${day(e.date)}`, `DTEND;VALUE=DATE:${day(e.endDate, 1)}`]),
      `SUMMARY:${escapeText(`${CALENDAR_LABEL[e.seriesId]}: ${e.name}${timed ? '' : ' (time TBA)'}`)}`,
      `LOCATION:${escapeText(e.track)}`,
      `DESCRIPTION:${escapeText([timed ? null : 'Start time not announced.', e.tv && `TV: ${e.tv}`].filter(Boolean).join('\n'))}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
