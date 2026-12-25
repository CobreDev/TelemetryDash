// Championship standings, one shape for every series: NASCAR's from its points file (as they run
// during a race), IMSA's as IMSA publishes them, per class.
import { parseDriverName } from '../data/nascar/names';
import type { FeedLivePoints } from '../data/nascar/points';
import { type Direction, direction, EN_DASH, pointsBehind, positionChange } from '../format/format';
import type { SeriesProfile } from '../series/types';

export interface StandingsRow {
  /** Equal places are shared where the source shares them (IMSA co-drivers). */
  rank: number;
  /** NASCAR: place entering the race (live) or before the last one; null without one. */
  rankBefore: number | null;
  change: string;
  changeDir: Direction;
  /** Null for IMSA drivers and manufacturers. */
  carNumber: string | null;
  carBadge: string | null;
  /** Null for teams and manufacturers, whose name is `lastName`. */
  firstName: string | null;
  lastName: string;
  points: string;
  /** Behind the leader and the place ahead: "−74", or "–". */
  gap: string;
  gapAhead: string;
  /** From the running race so far, or the last one: "+43". */
  earned: string;
  /** Live NASCAR races: running position, "P14". */
  running: string | null;
  /** NASCAR: in the Chase field. */
  inChase: boolean;
}

export interface StandingsGroup {
  /** "drivers" for NASCAR; "GTP-teams" and so on for IMSA. */
  id: string;
  kind: 'drivers' | 'teams' | 'manufacturers';
  /** IMSA class; empty for NASCAR. */
  classId: string;
  /** The race these include, or are being run in. */
  after: string;
  rows: StandingsRow[];
  /** IMSA: this table's own issue date, status and page, as a class can skip a round. */
  issued?: string;
  status?: 'official' | 'provisional' | null;
  source?: string;
}

export interface StandingsView {
  seriesId: string;
  season: number;
  /** `live`: NASCAR's points as they run. `after-race`: the last published standings. */
  mode: 'live' | 'after-race';
  /** YYYY-MM-DD: the race's date (NASCAR), or the day the standings were issued (IMSA). */
  date: string;
  /** IMSA: whether it calls them official or provisional; null when it doesn't say. */
  status: 'official' | 'provisional' | null;
  /** Where they're published, for a link. */
  source: string | null;
  groups: StandingsGroup[];
  notes: string[];
}

/** `gap` and `gapAhead` for rows in order of points. */
function withGaps<R extends { points: number; rank: number }>(rows: R[]) {
  const lead = rows[0]?.points ?? 0;
  return rows.map((row) => {
    // The next score up: drivers sharing a place share it.
    const ahead = rows.findLast((r) => r.rank < row.rank);
    return { ...row, points: String(row.points), gap: pointsBehind(lead - row.points), gapAhead: ahead ? pointsBehind(ahead.points - row.points) : EN_DASH };
  });
}

/**
 * NASCAR's drivers, from the points file: the Chase field first, then points, then NASCAR's own
 * place for a tie. Drivers who can't score in this series, or haven't, have no place.
 */
export function nascarStandings({ profile, race, points, running }: {
  profile: SeriesProfile;
  race: { race_name: string; race_date: string; race_season: number };
  points: FeedLivePoints[];
  /** Running positions by car, during the race. */
  running?: ReadonlyMap<string, number>;
}): StandingsView {
  const field = points.filter((d) => d.is_points_eligible).map((d) => ({ d, now: d.points, before: d.points - d.points_earned_this_race }));
  const ranked = (key: 'now' | 'before') => field.filter((x) => x[key] > 0)
    .sort((a, b) => Number(b.d.is_in_chase) - Number(a.d.is_in_chase) || b[key] - a[key] || a.d.points_position - b.d.points_position);
  // NASCAR publishes how it breaks a tie now, not how it did before this race, so a driver who
  // came in level with another has no known place, and so no movement.
  const level = (x: (typeof field)[number]) => `${x.d.is_in_chase}|${x.before}`;
  const entered = Map.groupBy(ranked('before'), level);
  const before = new Map(ranked('before').map((x, i) => [x.d.driver_id, entered.get(level(x))!.length > 1 ? null : i + 1]));
  const rows = withGaps(ranked('now').map(({ d, now }, i) => {
    const name = parseDriverName(`${d.first_name} ${d.last_name}`);
    const was = before.get(d.driver_id) ?? null;
    const at = running?.get(d.car_number);
    return {
      rank: i + 1,
      rankBefore: was,
      change: was === null ? EN_DASH : positionChange(was - (i + 1)),
      changeDir: direction(was === null ? 0 : was - (i + 1)),
      carNumber: d.car_number || null,
      carBadge: d.car_number ? `/api/v1/series/${profile.id}/car-badges/${d.car_number}.png` : null,
      firstName: name.firstName,
      lastName: name.lastName,
      points: now,
      earned: `+${d.points_earned_this_race}`,
      running: running ? (at ? `P${at}` : EN_DASH) : null,
      inChase: d.is_in_chase,
    };
  }));
  const chase = rows.some((r) => r.inChase);
  return {
    seriesId: profile.id,
    season: race.race_season,
    mode: running ? 'live' : 'after-race',
    date: race.race_date.slice(0, 10),
    status: null,
    source: null,
    groups: [{ id: 'drivers', kind: 'drivers', classId: '', after: race.race_name.trim(), rows }],
    notes: [
      ...(running ? ['If the race ended now. The stage being run isn’t counted, and bonus points are added at the finish.'] : []),
      ...(chase ? ['The Chase field is shaded and always ranks first.'] : []),
    ],
  };
}

export interface ImsaPointsFile {
  championship: { year: string; creation_date: string; sessions: { session_index: number; event_name: string }[] };
  classification: {
    position: number;
    key: string;
    team?: string;
    total_net_points: number;
    points_by_session: { session_index: number; total_points: number }[];
  }[];
}

const signed = (n: number) => (n < 0 ? positionChange(n) : `+${n}`);

/** One of IMSA's published tables, or an error if it isn't what's expected. */
export function imsaStandingsGroup(file: ImsaPointsFile, classId: string, kind: StandingsGroup['kind']): StandingsGroup {
  const rows = file.classification;
  if (!rows?.length || rows.some((r, i) => !r.key || !Number.isFinite(r.total_net_points) || !(r.position >= (rows[i - 1]?.position ?? 1))))
    throw new Error(`unexpected IMSA points table for ${classId} ${kind}`);
  // The table lists the season's coming sessions too; the last with points is the latest race.
  const last = Math.max(0, ...rows.flatMap((r) => r.points_by_session.filter((s) => s.total_points > 0).map((s) => s.session_index)));
  const event = file.championship.sessions.find((s) => s.session_index === last)?.event_name ?? '';
  const sessions = new Set(file.championship.sessions.filter((s) => s.event_name === event).map((s) => s.session_index));
  return {
    id: `${classId}-${kind}`,
    kind,
    classId,
    after: event,
    rows: withGaps(rows.map((r) => {
      const [first, ...rest] = r.key.trim().split(/\s+/);
      const driver = kind === 'drivers' && rest.length > 0;
      return {
        rank: r.position,
        rankBefore: null,
        change: EN_DASH,
        changeDir: 'same' as const,
        carNumber: kind === 'teams' ? r.key : null,
        carBadge: null,
        firstName: driver ? first! : null,
        lastName: driver ? rest.join(' ') : kind === 'teams' ? (r.team ?? `Car ${r.key}`) : r.key,
        points: r.total_net_points,
        earned: signed(r.points_by_session.filter((s) => sessions.has(s.session_index)).reduce((a, s) => a + s.total_points, 0)),
        running: null,
        inChase: false,
      };
    })),
  };
}

/** "09-10-2026 10:43:15", day first, to 2026-10-09. */
export const issuedOn = (text: string) => text.replace(/^(\d\d)-(\d\d)-(\d{4}).*$/, '$3-$2-$1');
