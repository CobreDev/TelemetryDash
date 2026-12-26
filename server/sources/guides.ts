// Spotter guides kept in DATA_DIR/imsa/guides/<id>/ (guide.json, guide.pdf, cars/<number>.jpg).
// The artwork isn't ours, so it lives only there: never in git or the image.
// scripts/cut-spotter-guide.swift makes these folders.
import { createHash } from 'node:crypto';
import { open, readdir, readFile, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import type { ImsaEntry, ImsaGuide } from '../../src/data/imsa/types';
import { config } from '../config';

const GUIDE_ID = /^[a-z0-9-]+$/;
const CAR = /^[0-9]{1,4}$/;
const root = () => join(config.dataDir, 'imsa', 'guides');
function isEntry(entry: unknown): entry is ImsaEntry {
  if (!entry || typeof entry !== 'object') return false;
  const { number, classId, team, vehicle, drivers } = entry as Partial<ImsaEntry>;
  return typeof number === 'string' && CAR.test(number)
    && typeof classId === 'string' && typeof team === 'string' && typeof vehicle === 'string'
    && Array.isArray(drivers) && drivers.every((driver) => typeof driver === 'string');
}

const missing = (err: NodeJS.ErrnoException) => err.code === 'ENOENT';

/** A whole PDF says so in its last kilobyte; a half-copied one doesn't. */
export async function isWhole(file: FileHandle, size: number) {
  const end = Buffer.alloc(Math.min(size, 1024));
  await file.read(end, 0, end.length, size - end.length);
  return end.includes('%%EOF');
}

/** What identifies this version of a file, or undefined if there is none. Throws if it is empty, cut short or can't be read. */
async function mark(path: string): Promise<string | undefined> {
  const file = await open(path).catch((err) => { if (missing(err)) return null; throw err; });
  if (!file) return undefined;
  try {
    const { size, mtimeMs, ctimeMs } = await file.stat();
    if (!size || !(await file.read(Buffer.alloc(1), 0, 1, 0)).bytesRead) throw new Error(`empty: ${path}`);
    if (path.endsWith('.pdf') && !(await isWhole(file, size))) throw new Error(`cut short: ${path}`);
    return `${size}:${mtimeMs}:${ctimeMs}`;
  } finally {
    await file.close();
  }
}

/** Throws rather than listing part of a guide: a phone would swap that in over its good copy. */
async function readGuide(id: string): Promise<ImsaGuide | null> {
  const dir = join(root(), id);
  const meta: { label?: unknown; eventId?: unknown; raceDate?: unknown; entries?: unknown; sourceUrl?: unknown } = await readFile(join(dir, 'guide.json'), 'utf8')
    .then((s) => JSON.parse(s) ?? {}, (err) => { if (missing(err)) return {}; throw err; });
  const files = await readdir(join(dir, 'cars')).catch((err) => { if (missing(err)) return []; throw err; });
  const cars = files.filter((f) => f.endsWith('.jpg')).map((f) => f.slice(0, -4)).filter((n) => CAR.test(n)).sort();
  const names = ['guide.json', 'guide.pdf', ...cars.map((n) => `cars/${n}.jpg`)];
  const marks = await Promise.all(names.map((name) => mark(join(dir, name))));
  const pdf = marks[names.indexOf('guide.pdf')] !== undefined;
  if (!pdf && !cars.length) return null;
  return {
    id,
    label: typeof meta.label === 'string' ? meta.label : id,
    cars,
    pdf,
    // Changes with any file, so a half-finished download of an earlier edition starts over.
    revision: createHash('sha1').update(names.map((name, i) => `${name}:${marks[i]}`).join('\n')).digest('hex').slice(0, 16),
    eventId: typeof meta.eventId === 'string' && GUIDE_ID.test(meta.eventId) ? meta.eventId : undefined,
    raceDate: typeof meta.raceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(meta.raceDate) ? meta.raceDate : undefined,
    entries: Array.isArray(meta.entries) ? meta.entries.filter(isEntry) : undefined,
    sourceUrl: typeof meta.sourceUrl === 'string' && /^https:\/\//.test(meta.sourceUrl) ? meta.sourceUrl : undefined,
  };
}

export async function listGuides(): Promise<ImsaGuide[]> {
  const ids = (await readdir(root()).catch(() => [])).filter((id) => GUIDE_ID.test(id)).sort();
  const guides = await Promise.all(ids.map((id) => readGuide(id).catch((err) => {
    console.warn(`guide ${id} not listed:`, err.message);
    return null;
  })));
  return guides.filter((guide) => guide !== null);
}

/** Opened rather than read: a PDF can be many megabytes. */
const openIn = (id: string, ...path: string[]) =>
  GUIDE_ID.test(id) ? open(join(root(), id, ...path)).catch(() => null) : Promise.resolve(null);

export const openGuidePdf = (id: string) => openIn(id, 'guide.pdf');
export const openGuideCar = (id: string, number: string) => (CAR.test(number) ? openIn(id, 'cars', `${number}.jpg`) : Promise.resolve(null));
