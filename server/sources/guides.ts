// Spotter guides kept in DATA_DIR/imsa/guides/<id>/ (guide.json, guide.pdf, cars/<number>.jpg).
// The artwork isn't ours, so it lives only there: never in git or the image.
// scripts/cut-spotter-guide.swift makes these folders.
import { open, readdir, readFile, stat } from 'node:fs/promises';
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

const exists = (path: string) => stat(path).then(() => true, () => false);

export async function listGuides(): Promise<ImsaGuide[]> {
  const ids = (await readdir(root()).catch(() => [])).filter((id) => GUIDE_ID.test(id)).sort();
  return Promise.all(ids.map(async (id) => {
    const dir = join(root(), id);
    const meta: { label?: unknown; eventId?: unknown; entries?: unknown; sourceUrl?: unknown } = await readFile(join(dir, 'guide.json'), 'utf8')
      .then((s) => JSON.parse(s) ?? {}).catch(() => ({}));
    const files = await readdir(join(dir, 'cars')).catch(() => []);
    return {
      id,
      label: typeof meta.label === 'string' ? meta.label : id,
      cars: files.filter((f) => f.endsWith('.jpg')).map((f) => f.slice(0, -4)).filter((n) => CAR.test(n)),
      pdf: await exists(join(dir, 'guide.pdf')),
      eventId: typeof meta.eventId === 'string' && GUIDE_ID.test(meta.eventId) ? meta.eventId : undefined,
      entries: Array.isArray(meta.entries) ? meta.entries.filter(isEntry) : undefined,
      sourceUrl: typeof meta.sourceUrl === 'string' && /^https:\/\//.test(meta.sourceUrl) ? meta.sourceUrl : undefined,
    };
  }));
}

const read = (id: string, ...path: string[]) =>
  GUIDE_ID.test(id) ? readFile(join(root(), id, ...path)).catch(() => null) : Promise.resolve(null);

/** Opened rather than read: it can be many megabytes. */
export const openGuidePdf = (id: string) =>
  GUIDE_ID.test(id) ? open(join(root(), id, 'guide.pdf')).catch(() => null) : Promise.resolve(null);
export const guideCar = (id: string, number: string) => (CAR.test(number) ? read(id, 'cars', `${number}.jpg`) : Promise.resolve(null));
