import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from './config';
import { cachedJson } from './sources/nascarReplay';

describe('saved NASCAR files', () => {
  const real = config.dataDir;
  let dir = '';
  beforeEach(async () => { config.dataDir = dir = await mkdtemp(join(tmpdir(), 'cache-')); });
  afterEach(async () => {
    vi.unstubAllGlobals();
    config.dataDir = real;
    await rm(dir, { recursive: true, force: true });
  });

  const answer = (body: string) => vi.stubGlobal('fetch', async () => new Response(body));
  async function saved(name: string, text: string) {
    const file = join(dir, 'nascar', name);
    await mkdir(join(dir, 'nascar'), { recursive: true });
    await writeFile(file, text);
    await utimes(file, new Date(0), new Date(0));
    return file;
  }

  it('keeps the good copy when a download is cut off', async () => {
    const file = await saved('half.json', '{"laps":1}');
    answer('{"laps":');
    await expect(cachedJson('half.json', 'https://example/half', 1000)).resolves.toEqual({ laps: 1 });
    expect(await readFile(file, 'utf8')).toBe('{"laps":1}');
  });

  it('saves nothing when the first download is cut off', async () => {
    answer('{"laps":');
    await expect(cachedJson('first.json', 'https://example/first')).rejects.toThrow();
    await expect(readdir(join(dir, 'nascar'))).rejects.toThrow();
  });

  it('replaces the copy with a whole download, also asked for twice at once', async () => {
    await saved('new.json', '{"laps":1}');
    answer('{"laps":2}');
    const ask = () => cachedJson('new.json', 'https://example/new', 1000);
    await expect(Promise.all([ask(), ask()])).resolves.toEqual([{ laps: 2 }, { laps: 2 }]);
    expect(await readdir(join(dir, 'nascar'))).toEqual(['new.json']);
  });

  it('still answers when the copy cannot be saved', async () => {
    await writeFile(join(dir, 'nascar'), '');
    answer('{"laps":3}');
    await expect(cachedJson('full.json', 'https://example/full')).resolves.toEqual({ laps: 3 });
  });
});
