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
import type { ImsaCarHistory, ImsaCarReport, ImsaGuide, ImsaLive, ImsaRecordedRace, ImsaSnapshot, ImsaWeekend, VenueMap } from '../data/imsa/types';
import type { ScannerChannel, ScannerList } from '../data/scanner';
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

/** A change, given up on after 15 seconds so the page can say it wasn't made. */
async function send(method: 'PUT' | 'POST', path: string, body: unknown): Promise<Response> {
  const res = await fetch(`/api/v1${path}`, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
  return res;
}

const seriesGet =
  <T,>(path: string) =>
  (seriesId: string) =>
    get<T>(`/series/${seriesId}${path}`);

export const api = {
  // Asked every few seconds, so a request stuck on a weak signal is given up on.
  imsaLive: () => get<{ live: ImsaLive | null; now: number }>('/series/weathertech/live', AbortSignal.timeout(10_000)),
  imsaCarHistory: (number: string) => get<ImsaCarHistory>(`/series/weathertech/live/cars/${encodeURIComponent(number)}`),
  imsaRecordings: () => get<ImsaRecordedRace[]>('/series/weathertech/recordings'),
  imsaRecording: (id: string) => get<ImsaLive>(`/series/weathertech/recordings/${encodeURIComponent(id)}`),
  imsaFlags: () => get<FlagHistory>('/series/weathertech/flags'),
  imsaGuides: () => get<ImsaGuide[]>('/series/weathertech/guides'),
  imsaWeekend: () => get<ImsaWeekend>('/series/weathertech/weekend'),
  imsaSnapshot: (id: string) => get<ImsaSnapshot>(`/series/weathertech/timing/${encodeURIComponent(id)}`),
  imsaCarReport: (number: string) => get<ImsaCarReport>(`/series/weathertech/race-report/${encodeURIComponent(number)}`),
  venueMaps: () => get<VenueMap[]>('/series/weathertech/maps'),
  scanner: () => get<ScannerList>('/scanner'),
  saveScanner: async (revision: number, channels: ScannerChannel[]) =>
    await (await send('PUT', '/scanner', { revision, channels })).json() as ScannerList,
  /** The file for Bearpaw. The server remembers which channels went out in it. */
  exportScanner: async (revision: number) => (await send('POST', '/scanner/export', { revision })).text(),
  /** The owner has erased these channels in Bearpaw. */
  clearedScanner: async (channels: number[]) => await (await send('POST', '/scanner/cleared', { channels })).json() as ScannerList,
  battles: () => get<BattlesView>('/battles'),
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
  rankings: seriesGet<RankingsView>('/rankings'),
  projection: seriesGet<ProjectionView & { session: { state: string } }>('/projection'),
  standings: seriesGet<StandingsView>('/standings'),
  weather: seriesGet<WeatherView>('/weather'),
  live: () => get<{ live: LiveStatus | null; now: number }>('/live'),
  upcoming: (seriesId: string) => get<UpcomingRace>(`/series/${seriesId}/upcoming`),
  schedule: (seriesId: string) => get<ScheduleView>(`/series/${seriesId}/schedule`),
  results: (seriesId: string) => get<ResultsView>(`/series/${seriesId}/results`),
  chaseStandings: (seriesId: string) => get<ChaseView>(`/series/${seriesId}/chase/standings`),
  /** Which series to open to (the live race; Fri-Sun the next race's series; else Cup). */
  home: () => get<{ seriesId: string; reason: 'live' | 'raced-today' | 'next-race' | 'weekday' }>('/home'),
  paceRankings: seriesGet<PaceRankingsCard & { updatedAt: number | null; final?: boolean; raceDate?: string; showNextRace?: boolean }>('/cards/pace-rankings'),
  overview: seriesGet<OverviewView>('/overview'),
  chase: seriesGet<ChaseView>('/chase'),
  qualifying: seriesGet<QualifyingView>('/qualifying'),
  raceControl: seriesGet<RaceControlView>('/race-control'),
  penalties: seriesGet<PenaltiesView>('/penalties'),
  chaseSeason: seriesGet<ChaseSeasonView>('/chase/season'),
  pitRoad: seriesGet<PitRoadView>('/pit-road'),
  cautions: seriesGet<CautionsView>('/cautions'),
  strategy: seriesGet<StrategyView>('/strategy'),
  fuel: seriesGet<FuelView>('/fuel'),
  topSpeed: seriesGet<TopSpeedView>('/top-speed'),
  laps: seriesGet<LapsView>('/laps'),
};

/** The .ics for a series' season (or 'all'), or for one entry. */
export const calendarFile = (series: string, event?: string) =>
  `/api/v1/calendar.ics?${new URLSearchParams({ ...(series !== 'all' && { series }), ...(event && { event }) })}`;

/** The server's "nothing scheduled", as opposed to a schedule it couldn't read. */
export const isNoRace = (e: unknown) => e instanceof ApiError && (e.body as { code?: string } | null)?.code === 'no-race';

export const isNoLive = (e: unknown): e is ApiError & { body: NoLiveSession } =>
  e instanceof ApiError && e.status === 409 && (e.body as NoLiveSession | null)?.error === 'no-live-session';
