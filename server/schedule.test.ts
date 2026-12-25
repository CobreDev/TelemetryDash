// A schedule that couldn't be read is a failure; only a real "no race" says so.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { app } from './app';
import { config } from './config';

vi.mock('./sources/nascarLive', () => ({ liveBundle: async () => null, liveStatus: () => null, raceFinishedLive: () => undefined }));

const dataDir = config.dataDir;
beforeEach(async () => { config.dataDir = await mkdtemp(join(tmpdir(), 'schedule-')); });
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await rm(config.dataDir, { recursive: true, force: true });
  config.dataDir = dataDir;
});

const PATHS = ['upcoming', 'schedule', 'watch', 'weather', 'qualifying'];
const answers = () => Promise.all(PATHS.map(async (path) => {
  const res = await app.request(`/api/v1/series/cup/${path}`);
  return [res.status, ((await res.json()) as { code?: string }).code];
}));
/** A day in `year`, so each test asks for schedule files no other has failed on. */
const at = (year: number) => vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(`${year}-12-25T17:00:00Z`) });

it('answers 503 when NASCAR cannot be reached', async () => {
  at(2031);
  vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
  expect(await answers()).toEqual(PATHS.map(() => [503, 'schedule-unavailable']));
});

it('answers 503 when only next season cannot be reached', async () => {
  at(2033);
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('2034')) throw new Error('offline');
    return new Response('{}');
  });
  expect(await answers()).toEqual(PATHS.map(() => [503, 'schedule-unavailable']));
});

it('answers 404 with a code when there is no race, next season unpublished included', async () => {
  at(2035);
  vi.stubGlobal('fetch', async (url: string) => (url.includes('2036') ? new Response('', { status: 403 }) : new Response('{}')));
  expect(await answers()).toEqual(PATHS.map((path) => [404, path === 'qualifying' ? undefined : 'no-race']));
});
