import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createGunzip } from 'node:zlib';
import { matchImsaEvent } from '../../src/data/imsa/calendar';
import { finishKeeper, flagAndClock, imsaFlag, isRaceSession, isWeatherTechSession, toLive, type FeedResults, type FeedSession } from '../../src/data/imsa/live';
import { stintTracker, type StintTracker } from '../../src/data/imsa/stints';
import { SAME_SESSION, type ImsaLive, ImsaRecordedRace } from '../../src/data/imsa/types';
import { config } from '../config';
import { flagTracker } from './imsaFlags';

type Recording = ImsaRecordedRace & {
  board: ImsaLive;
  /** Where its updates are: the files, and the first one's time (the last is `updatedAt`). */
  source: { paths: string[]; from: number };
};

/**
 * `at` is the newest file change; `boardAt` and `sessionAt` each file's, absent from older recordings.
 * `flagDated` is the newest flag file taken, kept while that file is out of reach and `session` null.
 * `heardAt` is when the feed answered for `session`, by the server's clock.
 */
export type Frame = { at: number; boardAt?: number; sessionAt?: number; flagDated?: number; heardAt?: number; results: FeedResults; session: FeedSession | null };

/** A session's recordings share this name; each server run adds its own timestamp. */
export const recordingName = (results: FeedResults) =>
  `${results.R ?? 0}-${results.E ?? ''} ${results.S ?? ''}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');

const RUN = /-\d{14}\.jsonl\.gz$/;

/** Recording files by session name, each session's in the order they were written. */
async function recordingFiles(dir: string) {
  const sessions = new Map<string, string[]>();
  for (const file of (await readdir(dir).catch(() => [])).sort()) {
    if (!RUN.test(file)) continue;
    const name = file.replace(RUN, '');
    sessions.set(name, [...(sessions.get(name) ?? []), join(dir, file)]);
  }
  return sessions;
}

/** Existing recordings contain one gzip member per update. Keep each complete line. */
async function readFrames(path: string, onFrame: (frame: Frame) => void) {
  const file = createReadStream(path);
  const unzip = createGunzip();
  file.on('error', (error) => unzip.destroy(error));
  file.pipe(unzip);
  unzip.setEncoding('utf8');

  let remainder = '';
  try {
    for await (const chunk of unzip) {
      const lines = (remainder + chunk).split('\n');
      remainder = lines.pop() ?? '';
      for (const line of lines) {
        try {
          const frame = JSON.parse(line) as Frame;
          if (Number.isFinite(frame.at) && Array.isArray(frame.results?.B)) onFrame(frame);
        } catch {
          // Skip a malformed frame and continue with the next complete line.
        }
      }
    }
  } catch {
    // An interrupted append can leave a partial gzip member at the end.
  } finally {
    file.destroy();
  }
}

export const observeFrame = (stints: StintTracker, frame: Frame) =>
  stints.observe(frame.results, frame.session, frame.boardAt ?? frame.at, frame.at);

/** Takes each update into a session's finish, if it has one. */
export const keepFinish = (keep: ReturnType<typeof finishKeeper>, frame: Frame) =>
  keep(flagAndClock(frame.results, frame.session));

/** Adds an update to the flag history, with the flag the board shows: the finish keeper's. */
export function observeFlag(
  { flags, keep }: { flags: ReturnType<typeof flagTracker>; keep: ReturnType<typeof finishKeeper> },
  results: FeedResults, session: FeedSession | null, at: number, heard?: number,
) {
  const flag = keep(flagAndClock(results, session)).flag ?? undefined;
  flags.observe(results, session && { ...session, F: flag }, at, heard);
}

/** What a session builds up update by update, in the order they arrived. */
export function sessionTrackers() {
  const stints = stintTracker();
  const flags = flagTracker();
  const keep = finishKeeper();
  return {
    stints,
    flags,
    keep,
    observe(frame: Frame) {
      observeFrame(stints, frame);
      observeFlag({ flags, keep }, frame.results, frame.session, frame.at);
    },
  };
}

/** Every recorded update of one session, oldest first: how stints survive a restart. */
export async function replaySession(name: string, onFrame: (frame: Frame) => void) {
  for (const path of (await recordingFiles(join(config.dataDir, 'imsa'))).get(name) ?? []) await readFrames(path, onFrame);
}

/**
 * The session most recently written: its last update, stints, flags and newest flag file's date, from
 * one read of its files. The last frame may have no flag file, and older recordings no `flagDated`.
 */
export async function latestSession(): Promise<{ name: string; frame: Frame; trackers: ReturnType<typeof sessionTrackers>; flagDated: number } | undefined> {
  const sessions = await recordingFiles(join(config.dataDir, 'imsa'));
  const files = await Promise.all([...sessions].flatMap(([name, paths]) => paths.map(async (path) =>
    ({ name, path, written: (await stat(path).catch(() => undefined))?.mtimeMs ?? 0 }))));
  // A restart can leave a session's only file without one complete line.
  for (const name of new Set(files.sort((a, b) => b.written - a.written).map((file) => file.name))) {
    let last: Frame | undefined;
    let trackers = sessionTrackers();
    let flagDated = 0;
    for (const path of sessions.get(name)!) {
      await readFrames(path, (frame) => {
        // A later year can reuse the name.
        if (last && frame.at - last.at > SAME_SESSION) {
          trackers = sessionTrackers();
          flagDated = 0;
        }
        trackers.observe(frame);
        flagDated = Math.max(flagDated, frame.flagDated ?? frame.sessionAt ?? 0);
        last = frame;
      });
    }
    if (last) return { name, frame: last, trackers, flagDated };
  }
  return undefined;
}

function raceFrame(frame: Frame) {
  const title = frame.results.S ?? '';
  return isWeatherTechSession(title) && isRaceSession(title) && frame.results.B!.length > 0;
}

interface Run { first: number; last: Frame; stints: StintTracker; keep: ReturnType<typeof finishKeeper> }

function recordingOf({ first, last, stints, keep }: Run, paths: string[]): Recording | undefined {
  const live = keep(toLive(last.results, last.session, last.boardAt ?? last.at));
  if (!live.cars.length || !live.event.trim()) return undefined;
  // A recording is over, so there's no next stop to estimate.
  const board = { ...live, cars: live.cars.map((car) => stints.withPit(car, true)) };
  const event = matchImsaEvent(board.event, first) ?? matchImsaEvent(board.event, last.at);
  const year = new Date(first).getUTCFullYear();
  const key = board.event.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return { id: event?.id ?? `recorded-${year}-${last.results.R ?? 0}-${key}`, name: event?.name ?? board.event, updatedAt: last.at, board, source: { paths, from: first } };
}

/** One name's files; usually one race, but a later year can reuse the name. */
async function readRaces(paths: string[]): Promise<Recording[]> {
  const runs: Run[] = [];
  for (const path of paths) {
    await readFrames(path, (frame) => {
      if (!raceFrame(frame)) return;
      let run = runs.at(-1);
      if (!run || frame.at - run.last.at > SAME_SESSION) runs.push((run = { first: frame.at, last: frame, stints: stintTracker(), keep: finishKeeper() }));
      if (frame.at >= run.last.at) run.last = frame;
      observeFrame(run.stints, frame);
      keepFinish(run.keep, frame);
    });
  }
  return runs.map((run) => recordingOf(run, paths)).filter((race): race is Recording => !!race);
}

const cache = new Map<string, { stamp: string; races: Promise<Recording[]> }>();

export async function recordedRaces() {
  const sessions = [...await recordingFiles(join(config.dataDir, 'imsa'))].filter(([name]) => /^\d+-[a-z0-9-]+-race(-|$)/.test(name));
  const names = new Set(sessions.map(([, paths]) => paths.join('|')));
  for (const key of cache.keys()) if (!names.has(key)) cache.delete(key);

  const races = new Map<string, Recording>();
  for (const [, paths] of sessions) {
    const infos = await Promise.all(paths.map((path) => stat(path).catch(() => undefined)));
    const stamp = infos.map((info) => info && `${info.size}:${info.mtimeMs}`).join();
    const key = paths.join('|');
    let saved = cache.get(key);
    if (!saved || saved.stamp !== stamp) {
      saved = { stamp, races: readRaces(paths) };
      cache.set(key, saved);
    }
    for (const race of await saved.races) {
      if ((races.get(race.id)?.updatedAt ?? 0) <= race.updatedAt) races.set(race.id, race);
    }
  }
  return [...races.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

/** A recorded race's updates, oldest first, read as a stream. */
export async function recordingUpdates({ updatedAt, source }: Recording, onFrame: (frame: Frame) => void) {
  for (const path of source.paths) {
    await readFrames(path, (frame) => {
      // The same files can also hold another year's race under this name.
      if (raceFrame(frame) && frame.at >= source.from && frame.at <= updatedAt) onFrame(frame);
    });
  }
}

/** Recorded races whose finish was seen: only they say how anyone finished. Newest first. */
export const finishedRecordings = async () => (await recordedRaces()).filter((race) => imsaFlag(race.board.flag) === 'checkered');
