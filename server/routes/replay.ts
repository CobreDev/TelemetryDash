// Finished races to scrub through, lap by lap. A replay is built once and kept gzipped, and only
// one is built at a time: a 24-hour recording is a lot to read.
import { gunzipSync, gzipSync } from 'node:zlib';
import type { Context, Hono } from 'hono';
import { calendar, trackDate } from '../../src/data/imsa/calendar';
import rosters from '../../src/data/imsa/daytona-2027-entries.json';
import { imsaFlag } from '../../src/data/imsa/live';
import type { ImsaEntry } from '../../src/data/imsa/types';
import { imsaReplayBuilder, nascarReplay, type Replay, type ReplayListing } from '../../src/data/replay';
import { noRace, raceIsOver, scheduleDown, seriesOf } from '../bundle';
import { recordedRaces, recordingUpdates } from '../sources/imsaRecordings';
import { finishedRaces, loadRaceFiles } from '../sources/nascarReplay';

/** A full season, and then some. */
const LISTED = 45;
const KEPT = 4;
/** NASCAR's files for a race can change for days after it. */
const NASCAR_TTL_MS = 10 * 60_000;

const kept = new Map<string, { stamp: string; at: number; body: Promise<Buffer> }>();
let queue: Promise<unknown> = Promise.resolve();

/** The gzipped replay for `key`, from memory while `stamp` holds and it's younger than `ttl`. */
function cached(key: string, stamp: string, ttl: number, build: () => Promise<Replay>): Promise<Buffer> {
  const found = kept.get(key);
  // Re-inserted so the first key is always the least recently used.
  kept.delete(key);
  if (found && found.stamp === stamp && Date.now() - found.at < ttl) {
    kept.set(key, found);
    return found.body;
  }
  const body = queue.then(async () => gzipSync(JSON.stringify(await build())));
  queue = body.catch(() => {
    if (kept.get(key)?.body === body) kept.delete(key);
  });
  kept.set(key, { stamp, at: Date.now(), body });
  for (const old of kept.keys()) {
    if (kept.size <= KEPT) break;
    kept.delete(old);
  }
  return body;
}

function send(c: Context, gz: Buffer) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', Vary: 'Accept-Encoding' };
  return /\bgzip\b/.test(c.req.header('Accept-Encoding') ?? '')
    ? c.body(new Uint8Array(gz), 200, { ...headers, 'Content-Encoding': 'gzip' })
    : c.body(new Uint8Array(gunzipSync(gz)), 200, headers);
}

const entries: Record<string, ImsaEntry[]> = rosters;

/** Recorded races whose finish was seen, newest first. */
const finishedRecordings = async () => (await recordedRaces()).filter((race) => imsaFlag(race.board.flag) === 'checkered');

function imsaListing(race: Awaited<ReturnType<typeof finishedRecordings>>[number]): ReplayListing {
  const event = calendar.find((e) => e.id === race.id);
  return { id: race.id, name: race.name, venue: event?.track ?? null, date: trackDate(race.source.from, event?.zone ?? 'America/New_York') };
}

export function replayRoutes(api: Hono) {
  // Before the series paths, which would take these.
  api.get('/series/weathertech/replays', async (c) => c.json({ races: (await finishedRecordings()).map(imsaListing) }));

  api.get('/series/weathertech/replays/:race', async (c) => {
    const race = (await finishedRecordings()).find((r) => r.id === c.req.param('race'));
    if (!race) return c.json({ error: 'no recording of that race’s finish' }, 404);
    return send(c, await cached(`weathertech/${race.id}`, String(race.updatedAt), Infinity, async () => {
      const builder = imsaReplayBuilder();
      await recordingUpdates(race, builder.add);
      return builder.build({ seriesId: 'weathertech', ...imsaListing(race) }, entries[race.id]);
    }));
  });

  const racesOf = (feedSeries: number) => finishedRaces(feedSeries, LISTED, new Date(), raceIsOver);
  const listing = (race: Awaited<ReturnType<typeof racesOf>>[number]): ReplayListing =>
    ({ id: String(race.race_id), name: race.race_name.trim(), venue: race.track_name, date: race.race_date.slice(0, 10) });

  api.get('/series/:id/replays', async (c) => {
    const s = seriesOf(c);
    if (!s) return c.json({ error: 'unknown series' }, 404);
    const races = await racesOf(s.feedSeries).catch(() => null);
    return races ? c.json({ races: races.map(listing) }) : scheduleDown(c);
  });

  api.get('/series/:id/replays/:race', async (c) => {
    const s = seriesOf(c);
    if (!s) return c.json({ error: 'unknown series' }, 404);
    const races = await racesOf(s.feedSeries).catch(() => null);
    if (!races) return scheduleDown(c);
    // Only a listed race is ever asked of NASCAR.
    const race = races.find((r) => String(r.race_id) === c.req.param('race'));
    if (!race) return noRace(c, 'no finished race with that id');
    const seriesId = s.profile.id;
    try {
      return send(c, await cached(`${seriesId}/${race.race_id}`, '', NASCAR_TTL_MS, async () => {
        const { lapTimes, pits, results } = await loadRaceFiles(s.feedSeries, race);
        const replay = nascarReplay({ seriesId, ...listing(race) }, lapTimes, pits, results);
        if (!replay.frames.length) throw new Error('empty lap file');
        return replay;
      }));
    } catch {
      return c.json({ error: 'NASCAR has no lap data for this race' }, 503);
    }
  });
}
