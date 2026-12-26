import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { app } from './app';
import { config } from './config';

// A file where a folder should be can't be written to by anyone, root included (the image build).
describe('health', () => {
  const real = config.dataDir;
  let dir = '';
  beforeEach(async () => { config.dataDir = dir = await mkdtemp(join(tmpdir(), 'health-')); });
  afterEach(async () => { config.dataDir = real; await rm(dir, { recursive: true, force: true }); });

  it('is healthy with a writable data folder, also before anything is in it', async () => {
    expect((await app.request('/api/v1/health')).status).toBe(200);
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
