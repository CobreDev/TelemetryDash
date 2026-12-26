// Polls IMSA's leaderboard files so that only this server asks IMSA, however many devices are
// watching. Sessions on track are recorded to DATA_DIR/imsa for replaying later.
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ACTIVE_FOR, GONE_AFTER, imsaFlag, isWeatherTechSession, STALE_AFTER, isRacingCar, toLive, type FeedResults, type FeedSession } from '../../src/data/imsa/live';
import { SAME_SESSION, type ImsaLive } from '../../src/data/imsa/types';
import { config } from '../config';
import { alkamel } from './alkamel';
import { latestSession, observeFlag, recordingName, replaySession, sessionTrackers } from './imsaRecordings';

const ACTIVE_POLL = 10_000;
const IDLE_POLL = 60_000;

/** The chequered flag, which can't be taken back. */
const isFinished = (flag: string | null | undefined) => imsaFlag(flag) === 'checkered';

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

/**
 * One feed file, re-downloaded only when IMSA has changed it. An answer older than one already
 * taken counts as a failed request: IMSA's servers don't all change at once.
 */
function feedFile<T>(name: string, now: () => number) {
  let etag: string | null = null;
  let last: { data: T; modified: number } | null = null;
  /** The newest Last-Modified taken, by this run or the one before. */
  let newest = 0;
  return {
    /** The last answer taken. */
    kept: () => last,
    /** The newest Last-Modified taken, 0 if none. */
    dated: () => newest,
    /** Refuses answers older than this, from a recording that no longer holds the data. */
    since(dated: number) { newest = Math.max(newest, dated); },
    /** Carries on from a recording: its data, and the file's own date where that was kept. */
    restore(data: T, modified: number, dated = 0) {
      last = { data, modified };
      newest = dated;
    },
    async read(fetcher: typeof fetch) {
      const res = await fetcher(`${config.imsaFeedUrl}${name}_JSONP.json?callback=cb`, {
        headers: { 'User-Agent': 'TelemetryDash', ...(etag ? { 'If-None-Match': etag } : {}) },
        signal: AbortSignal.timeout(8_000),
      });
      if (res.status === 304 && last) return { ...last, changed: false };
      if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
      const data = parseJsonp(await res.text()) as T;
      const dated = Date.parse(res.headers.get('last-modified') ?? '');
      // A date well ahead of our clock is a mistake, and mustn't shut out everything after it.
      if (dated < newest && newest <= now() + 60_000) throw new Error(`${name}: older than the last answer`);
      if (dated) newest = dated;
      etag = res.headers.get('etag');
      // With no date, only the answer itself says whether anything changed.
      if (!dated && last && JSON.stringify(data) === JSON.stringify(last.data)) return { ...last, changed: false };
      last = { data, modified: dated || now() };
      return { ...last, changed: true };
    },
  };
}

export function imsaCollector(fetcher: typeof fetch = fetch, now = Date.now) {
  const results = feedFile<FeedResults>('RaceResults', now);
  const session = feedFile<FeedSession>('SessionInfo', now);
  let snapshot: ImsaLive | null = null;
  /** The recording name of the session in the snapshot. */
  let shown = '';
  /** When IMSA last changed the leaderboard or the flag and clock. */
  let changedAt = 0;
  /** The flag and clock, and when IMSA last answered for them. */
  let lastSession: { data: FeedSession; modified: number; heardAt: number } | null = null;
  let skipped = '';
  let trackers = sessionTrackers();
  /** The leaderboard the snapshot's cars came from, and the flag last recorded. */
  let shownBoard: { data: FeedResults; modified: number } | null = null;
  let recordedFlag: string | undefined;
  let tracking = '';
  /** Whether IMSA's flag file has answered since this run started. */
  let confirmed = false;
  let restoring: Promise<void> | undefined;
  // A recording per server run: a write cut off by a restart can't spoil what comes after.
  const run = new Date(now()).toISOString().replace(/[^0-9]/g, '').slice(0, 14);

  async function record(at: number, raw: { boardAt: number; sessionAt?: number; flagDated?: number; heardAt?: number; results: FeedResults; session: FeedSession | null }) {
    const name = recordingName(raw.results);
    const dir = join(config.dataDir, 'imsa');
    await mkdir(dir, { recursive: true });
    // One gzip member per update: appending stays cheap and `gunzip` reads the whole file.
    await appendFile(join(dir, `${name}-${run}.jsonl.gz`), gzipSync(`${JSON.stringify({ at, ...raw })}\n`));
  }

  /** Catches up on a session from what was recorded of it. */
  async function catchUp(name: string, newest: number) {
    const rebuilt = sessionTrackers();
    await replaySession(name, (frame) => {
      if (frame.at <= newest && newest - frame.at < SAME_SESSION) {
        rebuilt.observe(frame);
      }
    }).catch((e: Error) => console.warn(`IMSA stint replay failed: ${e.message}`));
    trackers = rebuilt;
    tracking = name;
  }

  function show(results: FeedResults, session: FeedSession | null, updatedAt: number) {
    shownBoard = { data: results, modified: updatedAt };
    const live = { ...trackers.keep(toLive(results, session, updatedAt)), flagHeardAt: session ? lastSession?.heardAt : undefined, feedChangedAt: changedAt };
    shown = recordingName(results);
    const finished = isFinished(live.flag);
    snapshot = { ...live, cars: live.cars.map((car) => trackers.stints.withPit(car, finished)) };
  }

  /** After a restart the last recorded update is shown, at its real age, even if IMSA can't be reached. */
  async function restore() {
    const latest = await latestSession();
    if (!latest || now() - latest.frame.at >= GONE_AFTER) return;
    const { at, boardAt = at, sessionAt, results: board, session: info } = latest.frame;
    trackers = latest.trackers;
    recordedFlag = info?.F;
    tracking = latest.name;
    results.restore(board, boardAt, latest.frame.boardAt);
    if (info) {
      session.restore(info, sessionAt ?? at, sessionAt);
      lastSession = { data: info, modified: at, heardAt: latest.frame.heardAt ?? at };
    }
    session.since(latest.flagDated);
    changedAt = at;
    show(board, info, boardAt);
  }

  /** When the chequered flag was first seen. */
  function finishedAt() {
    const last = trackers.flags.periods().at(-1);
    return last?.flag === 'checkered' ? last.from : 0;
  }

  /**
   * A board standing still under a flag file that isn't is still on track. A finish is kept from
   * when it came, however long the board had stood by then.
   */
  const gone = ({ flag, updatedAt, feedChangedAt = 0 }: ImsaLive) =>
    now() - Math.max(updatedAt, isFinished(flag) ? finishedAt() : feedChangedAt) >= GONE_AFTER;

  /** The recording is read once, before the first look at IMSA. */
  const restored = () => (restoring ??= restore().catch((e: Error) => console.warn(`IMSA restore failed: ${e.message}`)));
  let polling = false;
  let looked = () => {};
  const firstLook = new Promise<void>((resolve) => { looked = resolve; });

  /** Until then, and until a first look if nothing was recorded, there's no saying that nothing is running. */
  async function ready() {
    await restored();
    if (!snapshot && polling) await firstLook;
  }

  return {
    ready,
    /** The current or just-finished session; null when nothing has run lately. */
    current: () => (snapshot && !gone(snapshot) ? snapshot : null),
    changedAt: () => changedAt,
    confirmed: () => confirmed,
    /** The flags seen in the current session. */
    flags: () => trackers.flags.periods(),
    /** Returns how long to wait before the next poll. Failures keep the last snapshot. */
    async poll(): Promise<number> {
      polling = true;
      await restored();
      // Retry quickly while a session is in progress, however long IMSA has been out of reach.
      const retry = () => (snapshot && !isFinished(snapshot.flag) && !gone(snapshot) ? ACTIVE_POLL : IDLE_POLL);
      try {
        // Each file on its own: a flag mustn't wait for the leaderboard, nor the other way round.
        let lost: Error | undefined;
        const [board, info] = await Promise.all([
          results.read(fetcher).catch((e: Error) => {
            const kept = results.kept();
            if (!kept) throw e;
            lost = e;
            return { ...kept, changed: false };
          }),
          // A failed request keeps the last flag and clock, but not for long: an old flag
          // would look like the current one.
          session.read(fetcher).then(
            (next) => {
              lastSession = { ...next, heardAt: now() };
              return { ...lastSession, answered: true, changed: next.changed };
            },
            () => lastSession && { ...lastSession, changed: false, answered: false },
          ),
        ]);
        // Without positions, only a flag just heard for the same session is news.
        if (lost) {
          if (!info?.answered || info.data.R !== board.data.R) throw lost;
          console.warn(`IMSA live timing: ${lost.message}`);
        }
        // The feed also carries the support series that share the weekend. Keep polling
        // quickly through them so the switch back is caught.
        const series = board.data.S ?? '';
        if (!isWeatherTechSession(series)) {
          if (series !== skipped) console.log(`IMSA live timing: ignoring "${series}"`);
          skipped = series;
          return now() - board.modified < ACTIVE_FOR ? ACTIVE_POLL : IDLE_POLL;
        }
        const usable = info && (now() - info.heardAt <= STALE_AFTER || isFinished(info.data.F)) ? info : null;
        // The table is as old as the leaderboard, however recently the clock ticked.
        const newest = Math.max(board.modified, usable?.modified ?? 0);
        const name = recordingName(board.data);
        changedAt = newest;
        // A new session, or a restarted server.
        if (name !== tracking) await catchUp(name, newest);
        const empty = !(board.data.B ?? []).some(isRacingCar);
        if (usable && info) observeFlag(trackers, board.data, usable.data, usable.modified, info.heardAt);
        // An empty or missing table doesn't replace a session's cars: keep them, as old as they are.
        const kept = (empty || lost) && snapshot?.cars.length && shown === name;
        if (kept && snapshot) {
          const { flag, elapsed, remaining } = trackers.keep(toLive(board.data, usable?.data ?? null, board.modified));
          snapshot = { ...snapshot, flag, elapsed, remaining, flagHeardAt: usable?.heardAt, feedChangedAt: newest };
        } else {
          trackers.stints.observe(board.data, usable?.data ?? null, board.modified, usable?.modified);
          show(board.data, usable?.data ?? null, board.modified);
        }
        confirmed ||= !!info?.answered;
        const active = now() - newest < ACTIVE_FOR;
        // A flag that changes over an empty board is recorded with the board still shown.
        const table = empty
          ? (kept && usable && usable.data.F !== recordedFlag ? shownBoard : null)
          : (board.changed || usable?.changed ? board : null);
        if (active && table) {
          const raw = { boardAt: table.modified, sessionAt: usable?.modified, flagDated: session.dated() || undefined, heardAt: usable?.heardAt, results: table.data, session: usable?.data ?? null };
          const flag = usable?.data.F;
          await record(newest, raw)
            .then(() => { recordedFlag = flag; })
            .catch((e: Error) => console.warn(`IMSA recording failed: ${e.message}`));
        }
        // An unfinished session is asked for quickly even while its files stand still, as under a long red.
        return active ? ACTIVE_POLL : retry();
      } catch (e) {
        console.warn(`IMSA live timing: ${(e as Error).message}`);
        return retry();
      } finally {
        looked();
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
