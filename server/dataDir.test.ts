import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from './app';
import { config } from './config';

const disk = vi.hoisted(() => ({ full: false }));
// A full disk still makes files; it just can't put anything in them.
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>();
  return {
    ...fs,
    writeFile: async (...args: Parameters<typeof fs.writeFile>) => {
      if (!disk.full || !args[1].toString().length) return fs.writeFile(...args);
      await fs.writeFile(args[0], '');
      throw Object.assign(new Error('full'), { code: 'ENOSPC' });
    },
  };
});

// A file where a folder should be can't be written to by anyone, root included (the image build).
describe('health', () => {
  const real = config.dataDir;
  let dir = '';
  beforeEach(async () => { config.dataDir = dir = await mkdtemp(join(tmpdir(), 'health-')); });
  afterEach(async () => { config.dataDir = real; await rm(dir, { recursive: true, force: true }); });

  it('is healthy with a writable data folder, also before anything is in it', async () => {
    expect((await app.request('/api/v1/health')).status).toBe(200);
  });

  it('is degraded on a full disk, leaving nothing behind', async () => {
    disk.full = true;
    const res = await app.request('/api/v1/health');
    disk.full = false;
    expect(res.status).toBe(503);
    expect(await readdir(dir)).toEqual([]);
  });

  it('is degraded when the data folder cannot be written', async () => {
    await writeFile(join(dir, 'blocked'), '');
    config.dataDir = join(dir, 'blocked');
    const res = await app.request('/api/v1/health');
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ ok: false });
  });

  it('is degraded when one folder inside it cannot be written, and recovers', async () => {
    await writeFile(join(dir, 'imsa'), '');
    expect((await app.request('/api/v1/health')).status).toBe(503);
    await rm(join(dir, 'imsa'));
    await mkdir(join(dir, 'imsa'));
    expect((await app.request('/api/v1/health')).status).toBe(200);
  });
});
