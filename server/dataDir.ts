// Whether the server can save what it has to: recordings, cached files and alert settings.
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from './config';

/** Folders the server writes into; files copied in by hand can leave one owned by someone else. */
const INSIDE = ['live', 'nascar', 'imsa'];

/** An empty file can be made on a full disk, so the check writes something. */
const PROBE = Buffer.alloc(16 * 1024);

async function probe(dir: string) {
  const file = join(dir, `.write-check-${process.pid}-${Math.random().toString(36).slice(2)}`);
  try {
    await writeFile(file, PROBE);
  } finally {
    await rm(file, { force: true });
  }
}

/** Null when everything can be written, else what can't. */
export async function dataDirProblem(): Promise<string | null> {
  let name = 'The data folder';
  try {
    await mkdir(config.dataDir, { recursive: true });
    await probe(config.dataDir);
    for (const sub of INSIDE) {
      name = `The ${sub} folder in the data folder`;
      const dir = join(config.dataDir, sub);
      // One that isn't there yet gets made when it's needed.
      if (await stat(dir).then(() => true, (e: NodeJS.ErrnoException) => e.code !== 'ENOENT')) await probe(dir);
    }
    return null;
  } catch (e) {
    return `${name} can't be written to (${(e as NodeJS.ErrnoException).code ?? 'error'})`;
  }
}
