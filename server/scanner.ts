// The owner's scanner channels: one list, kept in DATA_DIR/scanner/list.json.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { toCsv, type RemovedChannel, type ScannerChannel, type ScannerList } from '../src/data/scanner';
import { config } from './config';
import { writeJson } from './writeJson';

interface Saved {
  updatedAt: string | null;
  revision: number;
  channels: ScannerChannel[];
  /**
   * Every channel an export has carried, so may still be in the radio: Bearpaw's import never
   * erases one. A later export doesn't shorten it; only `markCleared` does.
   */
  exported: RemovedChannel[];
}

export class StaleList extends Error {}

const file = () => join(config.dataDir, 'scanner', 'list.json');

/** A damaged file is an error, not an empty list that the next save would write over it. */
async function read(): Promise<Saved> {
  const text = await readFile(file(), 'utf8').catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e;
    return null;
  });
  if (text === null) return { updatedAt: null, revision: 0, channels: [], exported: [] };
  const saved = JSON.parse(text) as Partial<Saved> | null;
  if (!saved || !Number.isInteger(saved.revision) || !Array.isArray(saved.channels) || !Array.isArray(saved.exported)) {
    throw new Error(`${file()} is not a scanner list`);
  }
  return saved as Saved;
}

function view({ updatedAt, revision, channels, exported }: Saved): ScannerList {
  const listed = new Set(channels.map(({ index }) => index));
  return { updatedAt, revision, channels, removedSinceExport: exported.filter(({ index }) => !listed.has(index)) };
}

/** One change at a time: each reads the list the last one wrote. */
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const done = queue.then(work, work);
  queue = done.catch(() => {});
  return done;
}

export const scannerList = async () => view(await read());

/** Replaces the channels, if `revision` is still the saved one. `channels` must be checked already. */
export const saveChannels = (revision: number, channels: ScannerChannel[]) => inTurn(async () => {
  const saved = await read();
  if (revision !== saved.revision) throw new StaleList();
  const next = { ...saved, updatedAt: new Date().toISOString(), revision: revision + 1, channels };
  await writeJson(file(), next);
  return view(next);
});

/** The list as Bearpaw's CSV, remembering which channels went out. Null when it's empty. */
export const exportChannels = (revision: number) => inTurn(async () => {
  const saved = await read();
  if (revision !== saved.revision) throw new StaleList();
  if (!saved.channels.length) return null;
  const exported = new Map(saved.exported.map((channel) => [channel.index, channel]));
  for (const { index, tag } of saved.channels) exported.set(index, { index, tag });
  await writeJson(file(), { ...saved, exported: [...exported.values()].sort((a, b) => a.index - b.index) });
  return toCsv(saved.channels);
});

/** The owner has erased these in Bearpaw. A channel still on the list is left as it was. */
export const markCleared = (indexes: number[]) => inTurn(async () => {
  const saved = await read();
  const listed = new Set(saved.channels.map(({ index }) => index));
  const next = { ...saved, exported: saved.exported.filter(({ index }) => listed.has(index) || !indexes.includes(index)) };
  await writeJson(file(), next);
  return view(next);
});
