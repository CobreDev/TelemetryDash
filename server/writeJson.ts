import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

let writes = 0;

/** Write-then-rename so a crash mid-write never leaves a corrupt file. */
export async function writeWhole(path: string, data: string | Buffer) {
  await mkdir(dirname(path), { recursive: true });
  // Its own temporary file, so two writes of one path can't take each other's.
  const tmp = `${path}.${process.pid}.${++writes}.tmp`;
  try {
    await writeFile(tmp, data);
    await rename(tmp, path);
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

export const writeJson = (path: string, value: unknown) => writeWhole(path, JSON.stringify(value));
