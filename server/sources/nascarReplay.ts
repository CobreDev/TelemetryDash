import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { makeOf, type CarInfo } from '../../src/data/nascar/cars';
import { easternToEpoch, withRaceLength, type FeedLapNotes, type FeedLapTimes, type FeedPitStop, type FeedRace, type FeedRaceResult, type FeedWeekendRace } from '../../src/data/nascar/feed';
import { withChaseMarkers } from '../../src/data/nascar/names';
import { etDateKey, weekendEndsAt } from '../../src/data/nascar/weekend';
import type { FeedWeekendRun } from '../../src/cards/qualifying.model';
import type { FeedTrack } from '../../src/data/nascar/tracks';
import { postedResults } from '../../src/data/nascar/overview';
import type { FeedLivePoints } from '../../src/data/nascar/points';
import { config } from '../config';
import { writeWhole } from '../writeJson';

// NASCAR's public (unofficial) replay files. Completed races never change, so each file is
// fetched once and kept under DATA_DIR; only the schedule is refreshed, at most hourly.
export const BASE = 'https://cf.nascar.com/cacher';
export const FEED_SERIES: Record<string, number> = { cup: 1, oreilly: 2, craftsman: 3 };
const SCHEDULE_TTL_MS = 60 * 60 * 1000;
// Teams restyle numbers occasionally (new sponsors, paint schemes); weekly is plenty.
const BADGE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const UA = { 'User-Agent': 'TelemetryDash (personal, unofficial)' };

/** NASCAR fetches that just failed (a file not published yet answers 403), by URL. */
const failedAt = new Map<string, { at: number; error: Error }>();
/** How long a failed fetch is remembered, so polling clients don't re-ask NASCAR every request. */
const RETRY_AFTER_MS = 2 * 60_000;
/** A request NASCAR never finishes would otherwise hold up whoever asked. */
export const timeLimit = () => AbortSignal.timeout(15_000);

/** Saves a copy. A disk that can't take it mustn't lose what was just fetched. */
const keep = (file: string, data: string | Buffer) =>
  writeWhole(file, data).catch((e: Error) => console.warn(`Couldn't save ${file}: ${e.message}`));

/**
 * A NASCAR file, cached under DATA_DIR/nascar. A copy is used while it's younger than
 * `maxAgeMs`, or for good once it was saved after `finalAfter` (a race's files, once settled).
 */
export async function cachedJson<T>(path: string, url: string, maxAgeMs = Infinity, finalAfter = Infinity): Promise<T> {
  const file = join(config.dataDir, 'nascar', path);
  try {
    const s = await stat(file);
    if (Date.now() - s.mtimeMs < maxAgeMs || s.mtimeMs >= finalAfter) return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch {
    /* not cached yet */
  }
  try {
    const failed = failedAt.get(url);
    if (failed && Date.now() - failed.at < RETRY_AFTER_MS) throw failed.error;
    const res = await fetch(url, { headers: UA, signal: timeLimit() });
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    const text = await res.text();
    // Read before it's saved: a cut-off download mustn't replace a good copy.
    const value = JSON.parse(text) as T;
    failedAt.delete(url);
    await keep(file, text);
    return value;
  } catch (e) {
    // Remember a fresh failure (not one replayed from the map) for RETRY_AFTER_MS.
    if (failedAt.get(url)?.error !== e) failedAt.set(url, { at: Date.now(), error: e as Error });
    // NASCAR unreachable or erroring: an out-of-date copy beats none (the schedule, a race's
    // files). Only a file never fetched fails.
    const stale = await readFile(file, 'utf8').catch(() => undefined);
    if (stale !== undefined) return JSON.parse(stale) as T;
    throw e;
  }
}

/** A race from the season schedule (refreshed hourly), by id. */
export async function raceById(feedSeries: number, raceId: number, now = new Date()): Promise<FeedRace | undefined> {
  for (const year of [now.getFullYear(), now.getFullYear() - 1]) {
    const list = await cachedJson<Record<string, FeedRace[]>>(
      `${year}/race_list_basic.json`,
      `${BASE}/${year}/race_list_basic.json`,
      SCHEDULE_TTL_MS,
    );
    const race = (list[`series_${feedSeries}`] ?? []).find((r) => r.race_id === raceId);
    if (race) return race;
  }
  return undefined;
}

/**
 * The series' next race that hasn't run yet. A race counts until 6 hours after its start
 * (delays), unless `isOver` says it has finished. Once this season is over it's next season's
 * first race, if NASCAR has published it. Undefined means there is no race; it throws when the
 * schedule couldn't be read.
 */
export async function nextRace(feedSeries: number, now = new Date(), isOver?: (race: FeedRace) => boolean): Promise<FeedRace | undefined> {
  const inSeason = async (year: number) => {
    const list = await cachedJson<Record<string, FeedRace[]>>(
      `${year}/race_list_basic.json`,
      `${BASE}/${year}/race_list_basic.json`,
      SCHEDULE_TTL_MS,
    );
    return (list[`series_${feedSeries}`] ?? [])
      // actual_laps is filled in ahead of time, so only the start time tells what's upcoming.
      .filter((r) => easternToEpoch(r.race_date) >= now.getTime() - 6 * 3600_000 && !isOver?.(r))
      .sort((a, b) => a.race_date.localeCompare(b.race_date))[0];
  };
  return await inSeason(now.getFullYear()) ?? inSeason(now.getFullYear() + 1).catch((e: Error) => {
    // NASCAR refuses or lacks a season it hasn't published.
    if (/^40[34] /.test(e.message)) return undefined;
    throw e;
  });
}

async function scheduleOf(feedSeries: number, year: number): Promise<FeedRace[]> {
  const list = await cachedJson<Record<string, FeedRace[]>>(`${year}/race_list_basic.json`, `${BASE}/${year}/race_list_basic.json`, SCHEDULE_TTL_MS);
  return list[`series_${feedSeries}`] ?? [];
}

/**
 * A series' whole season, past and coming, in order: this year's while it has a race today or
 * later, else next year's once NASCAR publishes it.
 */
export async function seasonRaces(feedSeries: number, now = Date.now()): Promise<FeedRace[]> {
  const season = async (year: number) =>
    [...(await scheduleOf(feedSeries, year))].sort((a, b) => a.race_date.localeCompare(b.race_date));
  const year = new Date(now).getFullYear();
  const current = await season(year);
  if (current.some((r) => r.race_date.slice(0, 10) >= etDateKey(now))) return current;
  const next = await season(year + 1).catch((e: Error) => {
    if (/^40[34] /.test(e.message)) return [];
    throw e;
  });
  return next.length ? next : current;
}

async function latestCompletedRace(feedSeries: number, now: Date, isOver: (race: FeedRace) => boolean = () => true): Promise<FeedRace | undefined> {
  // Early in a season the latest finished race is in last year's schedule.
  for (const year of [now.getFullYear(), now.getFullYear() - 1]) {
    const list = await cachedJson<Record<string, FeedRace[]>>(
      `${year}/race_list_basic.json`,
      `${BASE}/${year}/race_list_basic.json`,
      SCHEDULE_TTL_MS,
    );
    const done = (list[`series_${feedSeries}`] ?? [])
      // A race counts as done 5 hours after its start (actual_laps is pre-filled, so no help).
      .filter((r) => (r.actual_laps ?? 0) > 0 && easternToEpoch(r.race_date) + 5 * 3600_000 < now.getTime() && isOver(r))
      .sort((a, b) => b.race_date.localeCompare(a.race_date));
    if (done[0]) return done[0];
  }
  return undefined;
}

/** The season's year when its schedule has no race after this one, else undefined. */
export async function finishedSeason(seriesId: string, raceDate: string): Promise<number | undefined> {
  const feedSeries = FEED_SERIES[seriesId];
  if (!feedSeries) return undefined;
  const year = Number(raceDate.slice(0, 4));
  const day = raceDate.slice(0, 10);
  return (await scheduleOf(feedSeries, year)).some((r) => r.race_date.slice(0, 10) > day) ? undefined : year;
}

/**
 * What a recap needs of the series' most recent finished race. `results` are only NASCAR's
 * posted ones; the lap files are optional. Undefined with no finished race.
 */
export async function lastRaceFiles(seriesId: string, isOver: (race: FeedRace) => boolean, now = new Date()) {
  const feedSeries = FEED_SERIES[seriesId];
  if (!feedSeries) return undefined;
  const race = await latestCompletedRace(feedSeries, now, isOver);
  if (!race) return undefined;
  const optional = <T>(name: string, url?: string) => raceFile<T>(feedSeries, race, name, url).catch(() => undefined);
  const [weekend, lapTimes, pits, livePoints] = await Promise.all([
    optional<{ weekend_race: FeedWeekendRace[] }>('weekend-feed.json').then((w) => w?.weekend_race.find((r) => r.race_id === race.race_id) ?? w?.weekend_race[0]),
    optional<FeedLapTimes>('lap-times.json'),
    optional<FeedPitStop[]>('live-pit-data.json'),
    optional<FeedLivePoints[]>('live_points.json', livePointsUrl(feedSeries, race.race_id)),
  ]);
  const results = postedResults(weekend, lapTimes ? lapsIn(lapTimes) : 0);
  return { race, weekend, results, lapTimes, pits: pits ?? [], livePoints };
}

/** The series' last few points-race winners at a track, newest first, from earlier schedules. */
export async function winnersAt(seriesId: string, trackId: number, now = new Date(), shown = 3) {
  const feedSeries = FEED_SERIES[seriesId]!;
  const winners: { race: FeedRace; winner: FeedRaceResult }[] = [];
  for (let year = now.getFullYear(); year > now.getFullYear() - 4 && winners.length < shown; year--) {
    const list = await cachedJson<Record<string, FeedRace[]>>(`${year}/race_list_basic.json`, `${BASE}/${year}/race_list_basic.json`, SCHEDULE_TTL_MS)
      .catch(() => undefined);
    const held = (list?.[`series_${feedSeries}`] ?? [])
      .filter((r) => r.track_id === trackId && r.race_type_id === 1 && easternToEpoch(r.race_date) + 5 * 3600_000 < now.getTime())
      .sort((a, b) => b.race_date.localeCompare(a.race_date));
    for (const race of held.slice(0, shown - winners.length)) {
      const winner = await raceFile<{ weekend_race: FeedWeekendRace[] }>(feedSeries, race, 'weekend-feed.json')
        .then((w) => postedResults(w.weekend_race[0], 0)?.find((r) => r.finishing_position === 1))
        .catch(() => undefined);
      if (winner) winners.push({ race, winner });
    }
  }
  return winners;
}

/** Location and logo for a track; optional, so a failure never blocks the dashboard. */
export async function trackInfo(trackId: number | undefined): Promise<FeedTrack | undefined> {
  if (trackId === undefined) return undefined;
  try {
    const list = await cachedJson<{ items: FeedTrack[] }>('tracks.json', `${BASE}/tracks.json`, BADGE_TTL_MS);
    return list.items.find((t) => t.track_id === trackId);
  } catch {
    return undefined;
  }
}

/** A race's official files (or, for LiveBundle, the live recording) at lap `atLap`. */
export interface RaceBundle {
  race: FeedRace;
  lapTimes: FeedLapTimes;
  pits: FeedPitStop[];
  track?: FeedTrack;
  /** Final points file, and the official results once posted (both optional). */
  livePoints?: FeedLivePoints[];
  results?: FeedRaceResult[];
  /** True for a race shown after it ended (final lap, official files). */
  finished?: boolean;
  /** Manufacturer and (live) pit road / DVP / out, by car number. */
  carInfo?: Record<string, CarInfo>;
  /** Race notes by lap (optional); only notes up to `atLap` are shown. */
  lapNotes?: FeedLapNotes;
  /** The lap the views are built at (a finished race: its last lap). */
  atLap: number;
}

/** Re-check a race's files this often until they've settled. */
const FINAL_TTL_MS = 10 * 60_000;
/** Days after a race weekend ends (Monday 00:00 ET) before its files count as final: NASCAR
    publishes provisional results during the race and settles penalties early in the week. */
const SETTLE_DAYS = 3;

/**
 * One of a race's files. A copy saved after the race settled is kept for good; an earlier one
 * (provisional results, lap times from mid-race) is re-checked every FINAL_TTL_MS.
 */
function raceFile<T>(feedSeries: number, race: FeedRace, name: string, url?: string): Promise<T> {
  const dir = `${race.race_season}/${feedSeries}/${race.race_id}`;
  const settled = weekendEndsAt(race.race_date) + SETTLE_DAYS * 24 * 3600_000;
  return cachedJson<T>(`${dir}/${name}`, url ?? `${BASE}/${dir}/${name}`, FINAL_TTL_MS, settled);
}
const livePointsUrl = (feedSeries: number, raceId: number) => `https://cf.nascar.com/live/feeds/series_${feedSeries}/${raceId}/live_points.json`;

const lapsIn = (lapTimes: FeedLapTimes) => Math.max(0, ...lapTimes.laps.map((c) => c.Laps.at(-1)?.Lap ?? 0));

/** One race's files (lap times, pits, points, results, notes). */
export async function loadRaceFiles(feedSeries: number, race: FeedRace): Promise<Omit<RaceBundle, 'atLap'>> {
  const lapTimes = await raceFile<FeedLapTimes>(feedSeries, race, 'lap-times.json');
  const pits = await raceFile<FeedPitStop[]>(feedSeries, race, 'live-pit-data.json');
  const track = await trackInfo(race.track_id);
  // Points data is optional: the timing views still work without it.
  const livePoints = await raceFile<FeedLivePoints[]>(feedSeries, race, 'live_points.json', livePointsUrl(feedSeries, race.race_id)).catch(() => undefined);
  const weekend = await raceFile<{ weekend_race: FeedWeekendRace[] }>(feedSeries, race, 'weekend-feed.json')
    .then((w) => w.weekend_race[0])
    .catch(() => undefined);
  const lapNotes = await raceFile<FeedLapNotes>(feedSeries, race, 'lap-notes.json').catch(() => undefined);
  const chaseCars = livePoints && new Set(livePoints.filter((d) => d.is_in_chase).map((d) => d.car_number));
  const carInfo = weekend?.results && Object.fromEntries(weekend.results.map((r): [string, CarInfo] => [r.car_number, { make: makeOf(r.car_make) }]));
  const results = postedResults(weekend, lapsIn(lapTimes));
  return { race, lapTimes: withChaseMarkers(lapTimes, chaseCars), pits, track, livePoints, results, lapNotes, carInfo };
}

const finals = new Map<number, { at: number; bundle: Promise<RaceBundle | undefined> }>();

/**
 * The series' race from this weekend once it's over, at its final lap, until Monday 00:00 ET
 * (see weekendEndsAt). `isFinished` decides whether a race that has started is done. Built
 * from NASCAR's official files, so it survives restarts and other series' sessions.
 */
export async function finishedRaceBundle(seriesId: string, isFinished: (race: FeedRace) => boolean, now = Date.now()): Promise<RaceBundle | undefined> {
  const feedSeries = FEED_SERIES[seriesId];
  if (!feedSeries) return undefined;
  const year = new Date(now).getFullYear();
  const list = await cachedJson<Record<string, FeedRace[]>>(`${year}/race_list_basic.json`, `${BASE}/${year}/race_list_basic.json`, SCHEDULE_TTL_MS);
  const race = (list[`series_${feedSeries}`] ?? [])
    .filter((r) => easternToEpoch(r.race_date) <= now && now < weekendEndsAt(r.race_date))
    .sort((a, b) => b.race_date.localeCompare(a.race_date))[0];
  if (!race || !isFinished(race)) return undefined;

  const cached = finals.get(race.race_id);
  if (cached && now - cached.at < FINAL_TTL_MS) return cached.bundle;
  const bundle = loadRaceFiles(feedSeries, race)
    .then((files) => {
      // The laps actually run (the schedule's length can be wrong; overtime adds laps): the
      // winner's, since the lap file can stop short or run on to the lap back to the pits.
      const recorded = lapsIn(files.lapTimes);
      const laps = recorded && (files.results?.find((r) => r.finishing_position === 1)?.laps_completed ?? recorded);
      if (!laps) return undefined;
      return { ...files, race: { ...withRaceLength(race, laps), actual_laps: laps }, atLap: laps, finished: true };
    })
    .catch(() => undefined);
  finals.set(race.race_id, { at: now, bundle });
  return bundle;
}

/** A series' latest finished races (last year's early in a season), newest first. */
export async function finishedRaces(feedSeries: number, shown: number, now = new Date(), isOver: (race: FeedRace) => boolean = () => true): Promise<FeedRace[]> {
  const out: FeedRace[] = [];
  for (const year of [now.getFullYear(), now.getFullYear() - 1]) {
    const list = await cachedJson<Record<string, FeedRace[]>>(
      `${year}/race_list_basic.json`,
      `${BASE}/${year}/race_list_basic.json`,
      SCHEDULE_TTL_MS,
    ).catch((e: Error) => {
      // This year's list is needed; an older one only adds to it.
      if (year === now.getFullYear()) throw e;
      return {} as Record<string, FeedRace[]>;
    });
    out.push(...(list[`series_${feedSeries}`] ?? [])
      // A race counts as done 5 hours after its start (actual_laps is pre-filled, so no help).
      .filter((r) => (r.actual_laps ?? 0) > 0 && easternToEpoch(r.race_date) + 5 * 3600_000 < now.getTime() && isOver(r))
      .sort((a, b) => b.race_date.localeCompare(a.race_date)));
    if (out.length >= shown) break;
  }
  return out.slice(0, shown);
}

/** A finished race's posted official results; undefined until NASCAR has them. */
export async function officialResults(feedSeries: number, race: FeedRace): Promise<FeedRaceResult[] | undefined> {
  const feed = await raceFile<{ weekend_race: FeedWeekendRace[] }>(feedSeries, race, 'weekend-feed.json').catch(() => undefined);
  return postedResults(feed?.weekend_race.find((r) => r.race_id === race.race_id) ?? feed?.weekend_race[0], 0);
}

/** A finished race's points file; undefined without one. */
export const racePoints = (feedSeries: number, race: FeedRace) =>
  raceFile<FeedLivePoints[]>(feedSeries, race, 'live_points.json', livePointsUrl(feedSeries, race.race_id)).catch(() => undefined);

/**
 * Each series' next race start. A race whose start has passed still counts until `isOver`
 * says it's done (a late or long-delayed green), within 6 hours of its scheduled start.
 */
export async function nextStarts(now = Date.now(), isOver: (race: FeedRace) => boolean = () => true): Promise<{ seriesId: string; startsAt: number }[]> {
  const year = new Date(now).getFullYear();
  const out: { seriesId: string; startsAt: number }[] = [];
  for (const y of [year, year + 1]) {
    const list = await cachedJson<Record<string, FeedRace[]>>(`${y}/race_list_basic.json`, `${BASE}/${y}/race_list_basic.json`, SCHEDULE_TTL_MS).catch(() => ({}) as Record<string, FeedRace[]>);
    for (const [seriesId, feed] of Object.entries(FEED_SERIES)) {
      if (out.some((o) => o.seriesId === seriesId)) continue;
      const starts = (list[`series_${feed}`] ?? [])
        .filter((r) => {
          const t = easternToEpoch(r.race_date);
          return t > now || (t > now - 6 * 3600_000 && !isOver(r));
        })
        .map((r) => easternToEpoch(r.race_date))
        .sort((a, b) => a - b);
      if (starts[0]) out.push({ seriesId, startsAt: starts[0] });
    }
  }
  return out;
}

/**
 * Final results of the series' most recent completed race, with its points file when
 * NASCAR has one (for rookie / ineligible / Chase markers). Independent of the lap files.
 */
export async function lastRaceResults(
  seriesId: string,
  now = new Date(),
): Promise<{ race: FeedWeekendRace; livePoints?: FeedLivePoints[] }> {
  const feedSeries = FEED_SERIES[seriesId];
  if (!feedSeries) throw new Error(`no NASCAR feed for ${seriesId}`);
  const race = await latestCompletedRace(feedSeries, now);
  if (!race) throw new Error(`no completed ${seriesId} race found`);
  const weekend = await raceFile<{ weekend_race: FeedWeekendRace[] }>(feedSeries, race, 'weekend-feed.json');
  const result = weekend.weekend_race.find((r) => r.race_id === race.race_id) ?? weekend.weekend_race[0];
  if (!result?.results?.length) throw new Error('no results published yet');
  const livePoints = await raceFile<FeedLivePoints[]>(feedSeries, race, 'live_points.json', livePointsUrl(feedSeries, race.race_id)).catch(() => undefined);
  return { race: result, livePoints };
}

/** Badges not to ask for again yet, by cache file. */
const badgeRetryAt = new Map<string, number>();
/** NASCAR having no badge for a number rarely changes. */
const NO_BADGE_MS = 24 * 60 * 60 * 1000;

/**
 * A team's stylized car number (transparent PNG) as NASCAR's site shows it, or null when
 * NASCAR has none for that number. Served stale if a refresh fails.
 */
export async function carBadge(seriesId: string, carNumber: string): Promise<Buffer | null> {
  const feedSeries = FEED_SERIES[seriesId];
  if (!feedSeries || !/^\d{1,3}$/.test(carNumber)) return null;
  const file = join(config.dataDir, 'nascar', 'badges', String(feedSeries), `${carNumber}.png`);
  let cached: Buffer | null = null;
  try {
    const s = await stat(file);
    cached = await readFile(file);
    if (Date.now() - s.mtimeMs < BADGE_TTL_MS) return cached;
  } catch {
    /* not cached yet */
  }
  if (Date.now() < (badgeRetryAt.get(file) ?? 0)) return cached;
  let wait = RETRY_AFTER_MS;
  try {
    const res = await fetch(`https://cf.nascar.com/data/images/carbadges/${feedSeries}/${carNumber}.png`, { headers: UA, signal: timeLimit() });
    if (res.ok && res.headers.get('content-type')?.startsWith('image/png')) {
      const buf = Buffer.from(await res.arrayBuffer());
      await keep(file, buf);
      return buf;
    }
    // NASCAR answers 403 for a file it doesn't have; a server error is worth another try sooner.
    if (res.ok || res.status === 403 || res.status === 404) wait = NO_BADGE_MS;
  } catch {
    /* unreachable */
  }
  badgeRetryAt.set(file, Date.now() + wait);
  return cached;
}

/** A race's practice/qualifying runs from its weekend feed, re-checked every couple of minutes. */
export async function weekendRuns(feedSeries: number, race: FeedRace): Promise<FeedWeekendRun[]> {
  const dir = `${race.race_season}/${feedSeries}/${race.race_id}`;
  const feed = await cachedJson<{ weekend_runs?: FeedWeekendRun[] }>(`${dir}/weekend-feed.json`, `${BASE}/${dir}/weekend-feed.json`, 2 * 60_000);
  return feed.weekend_runs ?? [];
}

/** One Chase race: the schedule entry, and its final points and results once it's been run. */
export interface ChaseRaceFiles {
  race: FeedRace;
  livePoints?: FeedLivePoints[];
  results?: FeedRaceResult[];
  /** True while the results aren't NASCAR's posted official ones. */
  provisional?: boolean;
}

/**
 * The series' Chase races this season, in order (`playoff_round` set in the schedule), with
 * each finished race's final points file and results (see raceFile for when they're final).
 */
export async function chaseRaces(seriesId: string, now = Date.now()): Promise<ChaseRaceFiles[]> {
  const feedSeries = FEED_SERIES[seriesId];
  if (!feedSeries) return [];
  const year = new Date(now).getFullYear();
  const list = await cachedJson<Record<string, FeedRace[]>>(`${year}/race_list_basic.json`, `${BASE}/${year}/race_list_basic.json`, SCHEDULE_TTL_MS);
  const races = (list[`series_${feedSeries}`] ?? []).filter((r) => r.playoff_round).sort((a, b) => a.race_date.localeCompare(b.race_date));
  return Promise.all(
    races.map(async (race): Promise<ChaseRaceFiles> => {
      if (easternToEpoch(race.race_date) > now) return { race };
      const [livePoints, weekend] = await Promise.all([
        raceFile<FeedLivePoints[]>(feedSeries, race, 'live_points.json', livePointsUrl(feedSeries, race.race_id)).catch(() => undefined),
        raceFile<{ weekend_race: FeedWeekendRace[] }>(feedSeries, race, 'weekend-feed.json')
          .then((w) => w.weekend_race.find((x) => x.race_id === race.race_id) ?? w.weekend_race[0])
          .catch(() => undefined),
      ]);
      const results = weekend?.results;
      return { race, livePoints, results: results?.length ? results : undefined, provisional: !postedResults(weekend, 0) };
    }),
  );
}
