import type { TrackFlag } from '../types';

// Shapes of NASCAR's public replay files (cf.nascar.com/cacher/{year}/{seriesId}/{raceId}/...).
// Unofficial and undocumented; only the fields we use are typed.

export interface FeedLap {
  Lap: number;
  LapTime: number | null;
  /** mph as a string, e.g. "181.232". */
  LapSpeed?: string | null;
  RunningPos: number;
  /** Live collection only: time split evenly across laps missed between polls. */
  Estimated?: boolean;
}

/** NASCAR stores 9999.999 for a lap it has no time for (some laps a red flag stopped). */
export const NO_TIME = 9000;

export interface FeedDriverLaps {
  Number: string;
  /** Name with markers appended, e.g. "Austin Hill(i)" or "Brent Crews # (C)". */
  FullName: string;
  Laps: FeedLap[];
}

/** 1 green, 2 yellow, 4 white, 8 pre-race (observed values). */
export interface FeedFlag {
  LapsCompleted: number;
  FlagState: number;
}

export interface FeedLapTimes {
  laps: FeedDriverLaps[];
  flags: FeedFlag[];
}

export interface FeedPitStop {
  vehicle_number: string;
  /** The car's OWN lap it pitted on (lapped cars differ from leader_lap); next lap is the out lap. */
  lap_count: number;
  leader_lap?: number;
  pit_stop_type: string;
  driver_name?: string;
  /** Seconds in the box, entry-to-exit seconds; -1 when unknown. */
  pit_stop_duration?: number;
  total_duration?: number;
  pit_in_race_time?: number;
  positions_gained_lost?: number;
  left_front_tire_changed: boolean;
  left_rear_tire_changed: boolean;
  right_front_tire_changed: boolean;
  right_rear_tire_changed: boolean;
}

export interface FeedRace {
  race_id: number;
  series_id: number;
  race_name: string;
  track_name: string;
  track_id?: number;
  race_date: string;
  race_season: number;
  scheduled_laps: number;
  actual_laps: number | null;
  scheduled_distance?: number | null;
  television_broadcaster?: string | null;
  radio_broadcaster?: string | null;
  /** Stage LENGTHS, not end laps; stage_4 is null when unused. */
  stage_1_laps?: number | null;
  stage_2_laps?: number | null;
  stage_3_laps?: number | null;
  stage_4_laps?: number | null;
  /** The weekend's events; on-track sessions have run_type 1 practice, 2 qualifying, 3 race. */
  schedule?: FeedScheduleEvent[];
  /** 1 for a points race; 2 for exhibitions (the Clash, the Duels). */
  race_type_id?: number;
  /** NASCAR's own mark on races with limited engines: Daytona, Talladega, Atlanta and a few Truck races. */
  restrictor_plate?: boolean;
  /** Non-zero for races in the Chase (playoffs). */
  playoff_round?: number | null;
}

export interface FeedScheduleEvent {
  event_name: string;
  notes?: string;
  /** UTC, despite having no offset (unlike race_date, which is US Eastern). */
  start_time_utc: string;
  run_type: number;
}

/**
 * cacher/{yyyy}/{n}/{raceId}/lap-notes.json: NASCAR's lap-by-lap race notes (passes, cautions,
 * pit cycles, stage results), updated live. Keyed by lap; "0" holds pre-race notes.
 * FlagState uses the feed's flag codes, plus 1000 for stat/info notes.
 */
export interface FeedLapNotes {
  laps: Record<string, { FlagState: number; Note: string; NoteID: number; DriverIDs?: number[] }[]>;
}
export const NOTE_INFO = 1000;

/** One finisher in weekend-feed.json. */
export interface FeedRaceResult {
  driver_id: number;
  finishing_position: number;
  starting_position: number;
  car_number: string;
  driver_fullname: string;
  team_name?: string;
  laps_led: number;
  laps_completed: number;
  /** "Running", "Accident", "Engine", "DVP", ... */
  finishing_status: string;
  /** Laps behind the winner. */
  diff_laps: number;
  /** Milliseconds behind the winner on the lead lap; 0 when NASCAR gives none. */
  diff_time?: number;
  disqualified?: boolean;
  car_make?: string;
  points_earned: number;
}

/** weekend-feed.json's race entry: the fields used for the results card. */
export interface FeedWeekendRace {
  race_id: number;
  race_name: string;
  track_name: string;
  race_date: string;
  actual_laps: number | null;
  number_of_cautions: number;
  number_of_caution_laps: number;
  number_of_lead_changes: number;
  number_of_leaders: number;
  margin_of_victory?: string;
  results: FeedRaceResult[];
}

/** The last lap any car has a record of. */
export const lapsIn = (lapTimes: FeedLapTimes) => Math.max(0, ...lapTimes.laps.map((c) => c.Laps.at(-1)?.Lap ?? 0));

/** The stage lengths a race has, in order. */
export const stageLengths = (race: FeedRace) =>
  [race.stage_1_laps, race.stage_2_laps, race.stage_3_laps, race.stage_4_laps].filter((n): n is number => !!n && n > 0);

/** Exhibitions pay no points. */
export const isPointsRace = (race: Pick<FeedRace, 'race_type_id'>) => (race.race_type_id ?? 1) === 1;

/** The race's start, or null while the schedule's midnight stands in for an unpublished time. */
export const publishedStart = (race: FeedRace) => (race.race_date.endsWith('T00:00:00') ? null : easternToEpoch(race.race_date));

export const FLAG_GREEN = 1;

/**
 * Feed flag codes. 1/2/4/8 are observed in 2026 replay files; 3 (red) and 9 (checkered) follow
 * the same numbering used by NASCAR's live feed but haven't been seen in replays yet.
 */
const FLAGS: Record<number, TrackFlag> = { 1: 'green', 2: 'yellow', 3: 'red', 4: 'white', 9: 'checkered', 8: 'none' };
export const flagFromFeed = (code: number | undefined): TrackFlag => (code === undefined ? 'none' : (FLAGS[code] ?? 'none'));

/**
 * Schedule times ("2026-10-11T15:00:00") are US Eastern wall-clock times with no offset.
 * Converts one to epoch ms, honoring daylight saving.
 */
export function easternToEpoch(s: string): number {
  const asUtc = Date.parse(`${s}Z`);
  // Near a clock change the guess can sit on the other side of it, so ask again at the answer.
  return asUtc + easternOffset(asUtc + easternOffset(asUtc));
}

const EASTERN = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

/** How far New York is behind UTC at that instant, in ms. */
function easternOffset(at: number): number {
  const parts = EASTERN.formatToParts(new Date(at));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return at - Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
}

/**
 * The race at the length the live feed reports. The schedule can be wrong (Charlotte Trucks
 * 2026: listed 167 laps / stages 30-30-107, run as 134 / 30-30-74) and overtime adds laps, so
 * the live laps_in_race wins and the final stage absorbs the difference.
 */
export function withRaceLength(race: FeedRace, lapsInRace: number): FeedRace {
  if (!(lapsInRace > 0) || lapsInRace === race.scheduled_laps) return race;
  const keys = (['stage_1_laps', 'stage_2_laps', 'stage_3_laps', 'stage_4_laps'] as const).filter((k) => (race[k] ?? 0) > 0);
  const out: FeedRace = { ...race, scheduled_laps: lapsInRace };
  const last = keys.at(-1);
  if (last) {
    const before = keys.slice(0, -1).reduce((a, k) => a + (race[k] ?? 0), 0);
    // Only when the earlier stages still fit; otherwise drop stages rather than show bad ones.
    if (lapsInRace - before > 0) out[last] = lapsInRace - before;
    else for (const k of keys) out[k] = null;
  }
  return out;
}
