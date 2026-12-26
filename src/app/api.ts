import type { BattlesView } from '../data/battles';
import type { RacePreview, RaceRecap } from '../cards/raceDay.model';
import type { CalendarView } from '../data/calendar';
import type { DriverList, FollowedDrivers } from '../data/drivers';
import type { Replay, ReplayListing } from '../data/replay';
import type { FlagHistory } from '../data/catchUp';
import type { CautionsView } from '../cards/cautions.model';
import type { ProjectionView } from '../cards/projection.model';
import type { StandingsView } from '../cards/standings.model';
import type { RankingsView } from '../cards/rankings.model';
import type { ChaseView } from '../cards/chase.model';
import type { OverviewView } from '../cards/overview.model';
import type { PaceRankingsCard } from '../cards/paceRankings.model';
import type { ResultsView, ScheduleView } from '../cards/weekend.model';
import type { QualifyingView } from '../cards/qualifying.model';
import type { RaceControlView } from '../cards/raceControl.model';
import type { PenaltiesView } from '../cards/penalties.model';
import type { WeatherView } from '../data/weather';
import type { ImsaCarHistory, ImsaCarReport, ImsaGuide, ImsaLive, ImsaRecordedRace, ImsaWeekend, VenueMap } from '../data/imsa/types';
import type { ChaseSeasonView } from '../cards/chaseSeason.model';
import type { FuelView, LapsView, PitRoadView, StrategyView, TopSpeedView } from '../cards/tabs.model';
import type { SeriesProfile } from '../series/types';
import type { TvNetwork } from '../data/nascar/networks';


/** The API's "nothing live for this series" answer (HTTP 409). */
export interface NoLiveSession {
  error: 'no-live-session';
  live: LiveStatus | null;
  next?: { raceName: string; track: string; startsET: string };
}

export interface LiveStatus {
  seriesId: string;
  raceId: number;
  runName: string;
  isRace: boolean;
  lap: number;
  lapsInRace: number;
  flag: number;
  updatedAt: number;
  /** Server's last successful check of NASCAR's feed. */
  polledAt: number;
  active: boolean;
  /** Last change to anything the views show (ms epoch); views refresh when it moves. */
  dataAt?: number;
}

export interface UpcomingRace {
  raceName: string;
  venue: string;
  location?: string;
  logoUrl?: string;
  /** US Eastern wall-clock, e.g. "2026-10-11T15:00:00". */
  startsET: string;
  laps: number;
  miles: number | null;
  stageLaps: number[];
  tv: TvNetwork | null;
  radio: string | null;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`API ${status}`);
  }
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`/api/v1${path}`, { signal });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
  return res.json() as Promise<T>;
}

/** What has answered once: asking again is a refresh. */
const loaded = new Set<string>();

/**
 * Requests made again and again give up on a weak signal instead of piling up. The first load has
 * longer, so a big view on a slow connection gets through at all.
 */
async function timed<T>(path: string): Promise<T> {
  const data = await get<T>(path, AbortSignal.timeout(loaded.has(path) ? 10_000 : 30_000));
  loaded.add(path);
  return data;
}

const seriesGet =
  <T,>(path: string) =>
  (seriesId: string) =>
    timed<T>(`/series/${seriesId}${path}`);

/** A view of the running session: while its refreshes fail, the header reads out of date. */
const timingGet = <T,>(path: string) => Object.assign(seriesGet<T>(path), { timing: true });

export const api = {
  imsaLive: () => timed<{ live: ImsaLive | null; now: number }>('/series/weathertech/live'),
  imsaCarHistory: (number: string) => get<ImsaCarHistory>(`/series/weathertech/live/cars/${encodeURIComponent(number)}`),
  imsaRecordings: () => get<ImsaRecordedRace[]>('/series/weathertech/recordings'),
  imsaRecording: (id: string) => get<ImsaLive>(`/series/weathertech/recordings/${encodeURIComponent(id)}`),
  imsaFlags: () => get<FlagHistory>('/series/weathertech/flags'),
  imsaGuides: () => get<ImsaGuide[]>('/series/weathertech/guides'),
  imsaWeekend: () => get<ImsaWeekend>('/series/weathertech/weekend'),
  imsaCarReport: (number: string) => get<ImsaCarReport>(`/series/weathertech/race-report/${encodeURIComponent(number)}`),
  venueMaps: () => get<VenueMap[]>('/series/weathertech/maps'),
  battles: () => timed<BattlesView>('/battles'),
  series: () => get<SeriesProfile[]>('/series'),
  replays: seriesGet<{ races: ReplayListing[] }>('/replays'),
  replay: (seriesId: string, raceId: string) => get<Replay>(`/series/${seriesId}/replays/${encodeURIComponent(raceId)}`),
  drivers: () => get<DriverList>('/drivers'),
  /** `ids` comma-separated. */
  followedDrivers: (ids: string) => get<FollowedDrivers>(`/drivers/follow?ids=${encodeURIComponent(ids)}`),
  /** One series' season, or every series' for 'all'. */
  calendar: (series: string) => get<CalendarView>(`/calendar${series === 'all' ? '' : `?series=${series}`}`),
  racePreview: seriesGet<RacePreview>('/preview'),
  raceRecap: seriesGet<RaceRecap>('/recap'),
  rankings: timingGet<RankingsView>('/rankings'),
  projection: timingGet<ProjectionView & { session: { state: string } }>('/projection'),
  standings: seriesGet<StandingsView>('/standings'),
  weather: seriesGet<WeatherView>('/weather'),
  live: () => timed<{ live: LiveStatus | null; now: number }>('/live'),
  upcoming: (seriesId: string) => get<UpcomingRace>(`/series/${seriesId}/upcoming`),
  schedule: (seriesId: string) => get<ScheduleView>(`/series/${seriesId}/schedule`),
  results: (seriesId: string) => get<ResultsView>(`/series/${seriesId}/results`),
  chaseStandings: (seriesId: string) => get<ChaseView>(`/series/${seriesId}/chase/standings`),
  /** Which series to open to (the live race; Fri-Sun the next race's series; else Cup). */
  home: () => get<{ seriesId: string; reason: 'live' | 'raced-today' | 'next-race' | 'weekday' }>('/home'),
  paceRankings: timingGet<PaceRankingsCard & { updatedAt: number | null; final?: boolean; raceDate?: string; showNextRace?: boolean; raceId?: number; runName?: string }>('/cards/pace-rankings'),
  overview: timingGet<OverviewView>('/overview'),
  chase: timingGet<ChaseView>('/chase'),
  qualifying: seriesGet<QualifyingView>('/qualifying'),
  raceControl: timingGet<RaceControlView>('/race-control'),
  penalties: timingGet<PenaltiesView>('/penalties'),
  chaseSeason: seriesGet<ChaseSeasonView>('/chase/season'),
  pitRoad: timingGet<PitRoadView>('/pit-road'),
  cautions: timingGet<CautionsView>('/cautions'),
  strategy: timingGet<StrategyView>('/strategy'),
  fuel: timingGet<FuelView>('/fuel'),
  topSpeed: timingGet<TopSpeedView>('/top-speed'),
  laps: timingGet<LapsView>('/laps'),
};

/** The .ics for a series' season (or 'all'), or for one entry. */
export const calendarFile = (series: string, event?: string) =>
  `/api/v1/calendar.ics?${new URLSearchParams({ ...(series !== 'all' && { series }), ...(event && { event }) })}`;

/** The server's "nothing scheduled", as opposed to a schedule it couldn't read. */
export const isNoRace = (e: unknown) => e instanceof ApiError && (e.body as { code?: string } | null)?.code === 'no-race';

export const isNoLive = (e: unknown): e is ApiError & { body: NoLiveSession } =>
  e instanceof ApiError && e.status === 409 && (e.body as NoLiveSession | null)?.error === 'no-live-session';
