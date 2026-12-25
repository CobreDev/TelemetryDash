// Venue maps kept in DATA_DIR/imsa/maps/<track>-<year>/<name>.pdf. They aren't ours, so like
// the spotter guides they live only there: never in git or the image.
import { open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config';

const MAP_ID = /^([a-z0-9-]+)-(20[0-9]{2})$/;
const NAME = /^[a-z0-9-]+$/;
const root = () => join(config.dataDir, 'imsa', 'maps');

export interface VenueMap {
  /** `<track>-<year>`, e.g. "daytona-2026". The year is the map's, not the race's. */
  id: string;
  track: string;
  year: number;
  /** PDF names without ".pdf", e.g. "facility". */
  files: string[];
}

export async function listMaps(): Promise<VenueMap[]> {
  const ids = (await readdir(root()).catch(() => [])).sort();
  const maps = await Promise.all(ids.map(async (id) => {
    const [, track, year] = MAP_ID.exec(id) ?? [];
    if (!track) return null;
    const files = (await readdir(join(root(), id)).catch(() => []))
      .filter((file) => file.endsWith('.pdf')).map((file) => file.slice(0, -4)).filter((name) => NAME.test(name)).sort();
    return files.length ? { id, track, year: Number(year), files } : null;
  }));
  return maps.filter((map): map is VenueMap => !!map);
}

export const openMap = (id: string, name: string) =>
  MAP_ID.test(id) && NAME.test(name) ? open(join(root(), id, `${name}.pdf`)).catch(() => null) : Promise.resolve(null);
