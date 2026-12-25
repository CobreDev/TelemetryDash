// Stints drawn along the clock, colored by driver. Only times the data has are drawn to scale:
// stretches nobody saw are hatched, and ones with no known length are fixed-size pieces.
import type { ImsaCarReport, ImsaStint } from '../data/imsa/types';
import { classStyle } from './ImsaLive';

export interface TimelinePart {
  /** `pit` is between two stints in a row; `unseen` has no known length, so isn't to scale. */
  kind: 'stint' | 'pit' | 'unknown' | 'unseen';
  ms?: number;
  number?: number;
  current?: boolean;
  driver?: string | null;
}

interface TimelineData {
  parts: TimelinePart[];
  /** The clock at each end of the scaled stretch. */
  from?: string;
  to?: string;
  /** The same content in words. */
  summary: string;
  /** Named drivers in the order they first drove, which fixes their colors. */
  drivers: string[];
}

/** The iPhone app's driver colors, all dark enough for white numbers in both themes. */
const DRIVER_COLORS = ['#1a6bbf', '#ad5c0a', '#7345bf', '#08786e', '#b32973', '#6b543d'];
const UNNAMED = '#616161';

const driversOf = (stints: { driver: string | null }[]) =>
  [...new Set(stints.map((s) => s.driver).filter((name): name is string => !!name))];

export function driverColor(driver: string | null | undefined, drivers: string[]) {
  const at = driver ? drivers.indexOf(driver) : -1;
  return at < 0 ? UNNAMED : DRIVER_COLORS[at % DRIVER_COLORS.length]!;
}

/** The history `/live/cars` gives: a stint is solid only when both its start and length are known. */
export function liveTimeline(history: ImsaStint[], time: (at: number) => string): TimelineData {
  const known = history
    .flatMap((s) => s.startedAt === null || s.seconds === null ? []
      : [{ ...s, start: s.startedAt, end: s.startedAt + s.seconds * 1000 }])
    .sort((a, b) => a.start - b.start);
  const inOrder = [...history].sort((a, b) => a.number - b.number);
  const drivers = driversOf(inOrder);
  const summary = inOrder
    .map((s) => `Stint ${s.number}: ${s.startedAt === null ? 'start not seen' : `from ${time(s.startedAt)}`}, ${s.seconds === null ? 'length not seen' : s.text}`)
    .join('. ');
  const first = known[0];
  const last = known.at(-1);
  if (!first || !last) return { parts: [{ kind: 'unseen' }], summary, drivers };

  const times = history.flatMap((s) => [s.startedAt, s.endedAt]).filter((t) => t !== null).concat(known.map((s) => s.end));
  const from = Math.min(...times);
  const to = Math.max(...times);
  const parts: TimelinePart[] = [];
  if (first.number > 1) parts.push({ kind: 'unseen' });
  if (first.start > from) parts.push({ kind: 'unknown', ms: first.start - from });
  known.forEach((s, i) => {
    const before = known[i - 1];
    if (before) {
      const ms = s.start - before.end;
      const inRow = s.number === before.number + 1;
      if (ms > 0) parts.push({ kind: inRow ? 'pit' : 'unknown', ms });
      else if (!inRow) parts.push({ kind: 'unseen' });
    }
    parts.push({ kind: 'stint', ms: s.end - s.start, number: s.number, current: s.current, driver: s.driver });
  });
  if (to > last.end) parts.push({ kind: 'unknown', ms: to - last.end });
  if (history.some((s) => s.number > last.number)) parts.push({ kind: 'unseen' });
  return { parts, from: time(from), to: time(to), summary, drivers };
}

/** Longest stretch between two published stints that is taken to be the pit stop. */
const PIT_GAP = 5 * 60_000;

/** A published race report: Eastern clock times, in order, running past midnight. */
export function reportTimeline(stints: ImsaCarReport['stints']): TimelineData {
  let day = 0;
  let previous = 0;
  const at = (clock: string) => {
    const [h, m, s] = clock.split(':').map(Number);
    let ms = day + ((h! * 60 + m!) * 60 + s!) * 1000;
    if (ms < previous) {
      day += 86_400_000;
      ms += 86_400_000;
    }
    previous = ms;
    return ms;
  };
  const parts: TimelinePart[] = [];
  let end: number | undefined;
  stints.forEach((stint, i) => {
    const start = at(stint.start);
    if (end !== undefined && start > end) parts.push({ kind: start - end <= PIT_GAP ? 'pit' : 'unknown', ms: start - end });
    end = at(stint.end);
    parts.push({ kind: 'stint', ms: end - start, number: i + 1, driver: stint.driver || null });
  });
  return {
    parts, from: stints[0]?.start, to: stints.at(-1) && `${stints.at(-1)!.end}${day ? ' next day' : ''}`,
    summary: `${stints.length} stints, listed in the table below`,
    drivers: driversOf(stints),
  };
}

/** `running` says when the open-ended current stint was last known to be running. */
export function Timeline({ parts, from, to, summary, drivers, classId, running }: TimelineData & { classId?: string; running?: string }) {
  const total = parts.reduce((sum, part) => sum + (part.ms ?? 0), 0);
  const current = parts.some((part) => part.current);
  const stints = parts.filter((part) => part.kind === 'stint');
  const unnamed = stints.some((part) => !part.driver);
  const hatched = parts.some((part) => part.kind === 'unknown' || part.kind === 'unseen');
  return <figure className="imsa-timeline" style={classId ? classStyle(classId) : undefined}>
    <div className="imsa-timeline-bar" role="img" aria-label={`Stint timeline. ${summary}.`}>
      {parts.map((part, i) => <span key={i} data-kind={part.kind} data-current={part.current || undefined}
        title={part.kind === 'stint' ? `Stint ${part.number}: ${part.driver ?? 'Driver not named'}` : undefined}
        style={{
          ...(part.ms !== undefined && { flexGrow: part.ms / total }),
          ...(part.kind === 'stint' && { backgroundColor: driverColor(part.driver, drivers) }),
        }}>
        {part.number !== undefined && <b>{part.number}</b>}
      </span>)}
    </div>
    {from && <div className="imsa-timeline-times">
      <span>{from}</span>
      <span>{to}{current && running && ` · running ${running}`}</span>
    </div>}
    {(drivers.length > 0 || unnamed) && <ul className="imsa-timeline-key" aria-label="Driver colors">
      {drivers.map((name) => <li key={name}><i aria-hidden style={{ background: driverColor(name, drivers) }} />{name}</li>)}
      {unnamed && <li><i aria-hidden style={{ background: UNNAMED }} />Driver not named</li>}
    </ul>}
    <figcaption className="secondary">
      {stints.length > 0 && 'Numbers are stints. '}
      {hatched && 'Hatched is not known.'}
      {parts.some((part) => part.kind === 'unseen') && ' Dashed pieces are not to scale.'}
    </figcaption>
  </figure>;
}
