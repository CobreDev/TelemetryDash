// Polls IMSA's leaderboard files so that only this server asks IMSA, however many devices are
// watching. Sessions on track are recorded to DATA_DIR/imsa for replaying later.
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ACTIVE_FOR, GONE_AFTER, isWeatherTechSession, toLive, type FeedResults, type FeedSession } from '../../src/data/imsa/live';
import { stintTracker } from '../../src/data/imsa/stints';
import type { ImsaLive } from '../../src/data/imsa/types';
import { config } from '../config';
import { alkamel } from './alkamel';
import { recordingName, replaySession, SAME_SESSION } from './imsaRecordings';

const ACTIVE_POLL = 10_000;
const IDLE_POLL = 60_000;

/** Unwraps `callback({...});` and undoes the feed's double-encoded accents. */
export function parseJsonp(text: string): unknown {
  let body = text.slice(text.indexOf('(') + 1, text.lastIndexOf(')'));
  if (![...body].some((ch) => ch.charCodeAt(0) > 0xff)) {
    try {
      body = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(body, 'latin1'));
    } catch {
      // Not double-encoded after all.
    }
  }
  return JSON.parse(body);
}

/** One feed file, re-downloaded only when IMSA has changed it. */
function feedFile<T>(name: string) {
  let etag: string | null = null;
  let last: { data: T; modified: number } | null = null;
  return async (fetcher: typeof fetch) => {
    const res = await fetcher(`${config.imsaFeedUrl}${name}_JSONP.json?callback=cb`, {
      headers: { 'User-Agent': 'TelemetryDash', ...(etag ? { 'If-None-Match': etag } : {}) },
      signal: AbortSignal.timeout(8_000),
    });
    if (res.status === 304 && last) return { ...last, changed: false };
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    const data = parseJsonp(await res.text()) as T;
    const modified = Date.parse(res.headers.get('last-modified') ?? '') || Date.now();
    etag = res.headers.get('etag');
    last = { data, modified };
    return { ...last, changed: true };
  };
}

export function imsaCollector(fetcher: typeof fetch = fetch, now = Date.now) {
  const results = feedFile<FeedResults>('RaceResults');
  const session = feedFile<FeedSession>('SessionInfo');
  let snapshot: ImsaLive | null = null;
  let lastSession: { data: FeedSession; modified: number; changed: boolean } | null = null;
  let skipped = '';
  let stints = stintTracker();
  let tracking = '';
  // A recording per server run: a write cut off by a restart can't spoil what comes after.
  const run = new Date(now()).toISOString().replace(/[^0-9]/g, '').slice(0, 14);

  async function record(at: number, raw: { boardAt: number; results: FeedResults; session: FeedSession | null }) {
    const name = recordingName(raw.results);
    const dir = join(config.dataDir, 'imsa');
    await mkdir(dir, { recursive: true });
    // One gzip member per update: appending stays cheap and `gunzip` reads the whole file.
    await appendFile(join(dir, `${name}-${run}.jsonl.gz`), gzipSync(`${JSON.stringify({ at, ...raw })}\n`));
  }

  return {
    /** The current or just-finished session; null when nothing has run lately. */
    current: () => (snapshot && now() - snapshot.updatedAt < GONE_AFTER ? snapshot : null),
    /** Returns how long to wait before the next poll. Failures keep the last snapshot. */
    async poll(): Promise<number> {
      try {
        const board = await results(fetcher);
        // The feed also carries the support series that share the weekend. Keep polling
        // quickly through them so the switch back is caught.
        const series = board.data.S ?? '';
        if (!isWeatherTechSession(series)) {
          if (series !== skipped) console.log(`IMSA live timing: ignoring "${series}"`);
          skipped = series;
          return now() - board.modified < ACTIVE_FOR ? ACTIVE_POLL : IDLE_POLL;
        }
        // The leaderboard is useful even without the flag and clock; a failed request for
        // those keeps the last ones (toLive drops them if they belong to another session).
        const info = await session(fetcher).catch(() => lastSession && { ...lastSession, changed: false });
        lastSession = info;
        // The table is as old as the leaderboard, however recently the clock ticked.
        const newest = Math.max(board.modified, info?.modified ?? 0);
        const name = recordingName(board.data);
        if (name !== tracking) {
          // A new session, or a restarted server: catch up from what was recorded.
          const rebuilt = stintTracker();
          await replaySession(name, (frame) => {
            if (frame.at <= newest && newest - frame.at < SAME_SESSION) rebuilt.observe(frame.results, frame.session, frame.boardAt ?? frame.at, frame.at);
          }).catch((e: Error) => console.warn(`IMSA stint replay failed: ${e.message}`));
          stints = rebuilt;
          tracking = name;
        }
        stints.observe(board.data, info?.data ?? null, board.modified, info?.modified);
        const live = toLive(board.data, info?.data ?? null, board.modified);
        const finished = /check/i.test(live.flag ?? '');
        snapshot = { ...live, cars: live.cars.map((car) => ({ ...car, pit: stints.info(car.number, finished) })) };
        const active = now() - newest < ACTIVE_FOR;
        if (active && (board.changed || info?.changed)) {
          await record(newest, { boardAt: board.modified, results: board.data, session: info?.data ?? null })
            .catch((e: Error) => console.warn(`IMSA recording failed: ${e.message}`));
        }
        return active ? ACTIVE_POLL : IDLE_POLL;
      } catch (e) {
        console.warn(`IMSA live timing: ${(e as Error).message}`);
        return snapshot && now() - snapshot.updatedAt < ACTIVE_FOR ? ACTIVE_POLL : IDLE_POLL;
      }
    },
  };
}

export const imsaLive = imsaCollector();

export async function startImsaCollector() {
  const wait = await imsaLive.poll();
  if (config.alkamelTiming) {
    const current = imsaLive.current();
    alkamel.want(!!current && Date.now() - current.updatedAt < ACTIVE_FOR);
  }
  setTimeout(() => void startImsaCollector(), wait);
}
