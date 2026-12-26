import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from './app';
import { config } from './config';
import { FLAG_GAP, flagTracker } from './sources/imsaFlags';
import { listMaps } from './sources/venueMaps';

const results = { R: 1, S: 'WeatherTech Race', E: 'E', B: [] };
const flag = (F: string) => ({ R: 1, F });

describe('IMSA flag periods', () => {
  it('closes one period as the next is seen', () => {
    const flags = flagTracker();
    flags.observe(results, flag('Green'), 1_000);
    flags.observe(results, flag('Green'), 11_000);
    flags.observe(results, flag('Full Course Yellow'), 21_000);
    flags.observe(results, flag('Red'), 31_000);
    expect(flags.periods()).toEqual([
      { flag: 'green', from: 1_000, to: 21_000, gapBefore: true },
      { flag: 'yellow', from: 21_000, to: 31_000, gapBefore: false },
      { flag: 'red', from: 31_000, to: null, gapBefore: false },
    ]);
  });

  it('says when flags may have been missed, and ignores what it cannot read', () => {
    const flags = flagTracker();
    flags.observe(results, flag('Green'), 0);
    flags.observe(results, null, 10_000);
    flags.observe(results, { R: 2, F: 'Red' }, 20_000);
    flags.observe(results, flag('Yellow'), FLAG_GAP + 1_000);
    expect(flags.periods().map((p) => [p.flag, p.gapBefore])).toEqual([['green', true], ['yellow', true]]);
  });

  it('does not show an outage as one unbroken flag, or claim the unseen time', () => {
    const flags = flagTracker();
    flags.observe(results, flag('Green'), 0);
    flags.observe(results, flag('Green'), 1_000, 10_000);
    flags.observe(results, flag('Green'), 3 * FLAG_GAP);
    expect(flags.periods()).toEqual([
      { flag: 'green', from: 0, to: 10_000, gapBefore: true },
      { flag: 'green', from: 3 * FLAG_GAP, to: null, gapBefore: true },
    ]);
  });

  it('starts an unchanged flag file again from when it was next heard', () => {
    const flags = flagTracker();
    flags.observe(results, flag('Green'), 0);
    flags.observe(results, flag('Green'), 0, 60_000);
    flags.observe(results, flag('Green'), 0, 3 * FLAG_GAP);
    expect(flags.periods().map((p) => [p.from, p.to])).toEqual([[0, 60_000], [3 * FLAG_GAP, null]]);
  });

  it('is served before the IMSA catch-all', async () => {
    const res = await app.request('/api/v1/series/weathertech/flags');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ live: null });
  });
});

describe('venue maps', () => {
  const before = config.dataDir;
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'maps-'));
    config.dataDir = dir;
    for (const [id, file] of [['daytona-2026', 'facility.pdf'], ['notes', 'x.pdf'], ['sebring-2027', 'readme.txt']] as [string, string][]) {
      await mkdir(join(dir, 'imsa', 'maps', id), { recursive: true });
      await writeFile(join(dir, 'imsa', 'maps', id, file), 'pdf bytes %%EOF');
    }
    await writeFile(join(dir, 'secret.pdf'), 'no');
  });
  afterAll(async () => {
    config.dataDir = before;
    await rm(dir, { recursive: true, force: true });
  });

  it('lists maps with their year and serves only those', async () => {
    expect(await listMaps()).toEqual([{ id: 'daytona-2026', track: 'daytona', year: 2026, files: ['facility'] }]);
    const got = await app.request('/api/v1/series/weathertech/maps/daytona-2026/facility.pdf');
    expect([got.status, got.headers.get('content-type'), await got.text()]).toEqual([200, 'application/pdf', 'pdf bytes %%EOF']);
    await writeFile(join(dir, 'imsa', 'maps', 'daytona-2026', 'team-maps.pdf'), 'half a pd');
    expect(await listMaps()).toEqual([]);
    for (const path of ['daytona-2026/other.pdf', 'daytona-2026/..%2F..%2F..%2Fsecret.pdf', '..%2F../secret.pdf']) {
      expect((await app.request(`/api/v1/series/weathertech/maps/${path}`)).status).toBe(404);
    }
  });
});
