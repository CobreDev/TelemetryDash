// "My drivers": who can be followed, and where the followed ones stand. The list of followed
// drivers lives on each device; the server keeps none.
import type { Hono } from 'hono';
import { buildDriverCards, type DriverCard, type DriverList, type FollowedDrivers, type ImsaDriverData, type NascarSeriesData } from '../../src/data/drivers';
import type { CalendarSeries } from '../../src/data/calendar';
import { nextImsaRace } from '../../src/cards/raceDay.model';
import { archiveId, calendar, trackDate } from '../../src/data/imsa/calendar';
import rosters from '../../src/data/imsa/daytona-2027-entries.json';
import { imsaFlag } from '../../src/data/imsa/live';
import type { ImsaEntry, ImsaSnapshot } from '../../src/data/imsa/types';
import { raceIsOver } from '../bundle';
import timing from '../data/imsa/daytona-timing.json';
import weekend from '../data/imsa/daytona-weekend.json';
import { recordedRaces } from '../sources/imsaRecordings';
import { FEED_SERIES, finishedRaces, nextRace, officialResults, racePoints } from '../sources/nascarReplay';

/** How far back a driver who missed races is looked for. */
const RACES_BACK = 6;
/** NASCAR's figures change after a race, not by the second. */
const KEEP_MS = 5 * 60_000;
const MAX_FOLLOWED = 30;

async function seriesData(seriesId: CalendarSeries, now: Date): Promise<NascarSeriesData> {
  const feed = FEED_SERIES[seriesId]!;
  const races = await finishedRaces(feed, RACES_BACK, now, raceIsOver);
  const results = (await Promise.all(races.map(async (race) => ({ race, results: await officialResults(feed, race) }))))
    .flatMap((r) => (r.results ? [{ race: r.race, results: r.results }] : []));
  let points: NascarSeriesData['points'];
  // Exhibitions pay no points, so theirs isn't a standing.
  for (const race of races.filter((r) => (r.race_type_id ?? 1) === 1)) {
    const livePoints = await racePoints(feed, race);
    if (livePoints) {
      points = { race, livePoints };
      break;
    }
  }
  if (!results.length && !points) throw new Error(`no ${seriesId} results`);
  const next = await nextRace(feed, now, raceIsOver).catch(() => undefined);
  return { seriesId, results, points, next };
}

let nascar: { at: number; data: Promise<{ series: NascarSeriesData[]; unavailable: CalendarSeries[] }> } | undefined;

function nascarData() {
  const now = Date.now();
  if (nascar && now - nascar.at < KEEP_MS) return nascar.data;
  const data = (async () => {
    const unavailable: CalendarSeries[] = [];
    const series = await Promise.all((Object.keys(FEED_SERIES) as CalendarSeries[]).map((id) =>
      seriesData(id, new Date(now)).catch(() => {
        unavailable.push(id);
        return undefined;
      })));
    // A series that couldn't be read is asked for again next time.
    if (unavailable.length) nascar = undefined;
    return { series: series.filter((s) => !!s), unavailable };
  })();
  nascar = { at: now, data };
  return data;
}

const entries: Record<string, ImsaEntry[]> = rosters;
const archive: ImsaDriverData['races'][number] = {
  eventId: archiveId, name: weekend.name, date: '2026-01-25', official: true,
  entries: weekend.entries, results: (timing as Record<string, ImsaSnapshot>)['race-final']!.results,
};

async function imsaData(now: number): Promise<ImsaDriverData> {
  const recorded = (await recordedRaces())
    // Only a recording that saw the finish says how anyone finished.
    .filter((race) => imsaFlag(race.board.flag) === 'checkered')
    .map((race) => ({
      eventId: race.id,
      name: race.name,
      date: trackDate(race.updatedAt, calendar.find((e) => e.id === race.id)?.zone ?? 'America/New_York'),
      official: false,
      entries: entries[race.id] ?? [],
      results: race.board.cars,
      drivers: new Map(race.board.cars.flatMap((car) => (car.driver ? [[car.number, car.driver] as const] : []))),
    }));
  return { entries, races: [...recorded, archive], nextEventId: nextImsaRace(now)?.id };
}

async function cards(): Promise<{ cards: Map<string, DriverCard>; unavailable: CalendarSeries[] }> {
  const [{ series, unavailable }, imsa] = await Promise.all([nascarData(), imsaData(Date.now())]);
  return { cards: buildDriverCards(series, imsa), unavailable };
}

export function driverRoutes(api: Hono) {
  api.get('/drivers', async (c) => {
    const { cards: all, unavailable } = await cards();
    const drivers = [...all.values()]
      .map(({ id, name, series }) => ({ id, name, series: series.map(({ seriesId, number }) => ({ seriesId, number })) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return c.json({ drivers, unavailable } satisfies DriverList);
  });

  /** `?ids=kyle-larson,aj-allmendinger`, in the order asked. */
  api.get('/drivers/follow', async (c) => {
    const ids = [...new Set((c.req.query('ids') ?? '').split(',').filter(Boolean))].slice(0, MAX_FOLLOWED);
    const { cards: all, unavailable } = await cards();
    return c.json({
      drivers: ids.flatMap((id) => all.get(id) ?? []),
      unknown: ids.filter((id) => !all.has(id)),
      unavailable,
    } satisfies FollowedDrivers);
  });
}
