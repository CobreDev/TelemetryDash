import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from './config';
import { cachedJson, carBadge } from './sources/nascarReplay';

let dir: string;
const realDir = config.dataDir;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'td-nascar-')); config.dataDir = dir; });
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  config.dataDir = realDir;
  await rm(dir, { recursive: true, force: true });
});

const stub = (answer: () => Response) => {
  const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => answer());
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
};

describe('NASCAR fetches', () => {
  it('asks once for a badge NASCAR does not have, and again a day later', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fetcher = stub(() => new Response('denied', { status: 403 }));
    expect(await carBadge('cup', '901')).toBeNull();
    vi.setSystemTime(Date.now() + 3600_000);
    expect(await carBadge('cup', '901')).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 24 * 3600_000);
    await carBadge('cup', '901');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('tries a badge again soon after a network failure', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fetcher = stub(() => { throw new Error('offline'); });
    await carBadge('cup', '902');
    await carBadge('cup', '902');
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 3 * 60_000);
    await carBadge('cup', '902');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('puts a time limit on every request', async () => {
    const fetcher = stub(() => new Response('{}'));
    await cachedJson('t.json', 'https://example.test/t.json');
    await carBadge('cup', '903');
    for (const [url, init] of fetcher.mock.calls) expect(init?.signal, url).toBeInstanceOf(AbortSignal);
  });
});
