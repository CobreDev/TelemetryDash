import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createGunzip } from 'node:zlib';
import { matchImsaEvent } from '../../src/data/imsa/calendar';
import { isWeatherTechSession, toLive, type FeedResults, type FeedSession } from '../../src/data/imsa/live';
import type { ImsaLive, ImsaRecordedRace } from '../../src/data/imsa/types';
import { config } from '../config';

type Recording = ImsaRecordedRace & { board: ImsaLive };
type Frame = { at: number; results: FeedResults; session: FeedSession | null };

function raceFrame(frame: Frame) {
  const title = frame.results?.S ?? '';
  return Number.isFinite(frame.at) && isWeatherTechSession(title)
    && /\brace\b/i.test(title) && !/\b(?:practice|qualifying|warmup|warm-up)\b/i.test(title)
    && Array.isArray(frame.results.B) && frame.results.B.length > 0;
}

/** Existing recordings contain one gzip member per update. Keep each complete line. */
async function readRace(path: string): Promise<Recording | undefined> {
  const file = createReadStream(path);
  const unzip = createGunzip();
  file.on('error', (error) => unzip.destroy(error));
  file.pipe(unzip);
  unzip.setEncoding('utf8');

  let remainder = '';
  let last: Frame | undefined;
  let firstAt: number | undefined;
  try {
    for await (const chunk of unzip) {
      const lines = (remainder + chunk).split('\n');
      remainder = lines.pop() ?? '';
      for (const line of lines) {
        try {
          const frame = JSON.parse(line) as Frame;
          if (raceFrame(frame)) {
            firstAt ??= frame.at;
            if (!last || frame.at >= last.at) last = frame;
          }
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
  if (!last || firstAt === undefined) return undefined;
  const board = toLive(last.results, last.session, last.at);
  if (!board.cars.length || !board.event.trim()) return undefined;
  const event = matchImsaEvent(board.event, firstAt) ?? matchImsaEvent(board.event, last.at);
  const year = new Date(firstAt).getUTCFullYear();
  const key = board.event.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return { id: event?.id ?? `recorded-${year}-${last.results.R ?? 0}-${key}`, name: event?.name ?? board.event, updatedAt: last.at, board };
}

const cache = new Map<string, { size: number; modified: number; race: Promise<Recording | undefined> }>();

export async function recordedRaces() {
  const dir = join(config.dataDir, 'imsa');
  const names = await readdir(dir).catch(() => []);
  const files = names.filter((name) => /-race-/.test(name) && /^\d+-[a-z0-9-]+-\d{14}\.jsonl\.gz$/.test(name));
  const paths = new Set(files.map((name) => join(dir, name)));
  for (const key of cache.keys()) if (!paths.has(key)) cache.delete(key);

  const races = new Map<string, Recording>();
  for (const path of paths) {
    const info = await stat(path).catch(() => undefined);
    if (!info?.isFile()) continue;
    let saved = cache.get(path);
    if (!saved || saved.size !== info.size || saved.modified !== info.mtimeMs) {
      saved = { size: info.size, modified: info.mtimeMs, race: readRace(path) };
      cache.set(path, saved);
    }
    const race = await saved.race;
    if (race && (races.get(race.id)?.updatedAt ?? 0) <= race.updatedAt) races.set(race.id, race);
  }
  return [...races.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}
