// IMSA's standings from made-up copies of its results pages.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { StandingsView } from '../src/cards/standings.model';
import { app } from './app';
import { config } from './config';
import { pointsLinks } from './sources/imsaStandings';

const link = (season: number, event: string, folder: string, name: string) =>
  `<a href="${`Results/${String(season).slice(2)}_${season}/${event}/01_IMSA WeatherTech SportsCar Championship/${folder}/${name}.json`.replaceAll(' ', '%20')}">`;
const table = (year: string, key: string) => JSON.stringify({
  championship: { year, creation_date: '09-10-2026 10:00:00', sessions: [{ session_index: 1, event_name: 'Daytona' }] },
  classification: [{ position: 1, key, total_net_points: 350, points_by_session: [{ session_index: 1, total_points: 350 }] }],
});

const dataDir = config.dataDir;
const asked: string[] = [];
beforeAll(async () => {
  config.dataDir = await mkdtemp(join(tmpdir(), 'standings-'));
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2027-01-10T17:00:00Z') });
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input);
    asked.push(input);
    if (url.pathname.endsWith('.json')) return new Response(`\uFEFF${table('2026', 'Jack Aitken')}`);
    const event = url.searchParams.get('evvent');
    // A test with results but no points is all 2027 has.
    if (url.searchParams.get('season') === '27_2027') return new Response('<option Value="00_Daytona Test"><a href="Results/27_2027/x.json">');
    if (event === '21_Road Atlanta') return new Response(link(2026, '21_Road Atlanta', 'POINTS DATA - Official', 'IWSC 01 GTP Drivers'));
    return new Response('<option Value="26_2026"><option Value="21_Road Atlanta"><option Value="23_Support race"><a href="Results/26_2026/23_x/y.json">');
  });
});
afterAll(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await rm(config.dataDir, { recursive: true, force: true });
  config.dataDir = dataDir;
});

describe('IMSA standings', () => {
  it('takes official tables over provisional, for the season asked, and no other championship', () => {
    const html = [
      link(2026, '21_X', 'POINTS DATA - Provisional', 'IWSC 01 GTP Drivers'),
      link(2026, '21_X', 'POINTS DATA - Official', 'IWSC 08 GTDPRO Teams'),
      link(2026, '21_X', 'POINTS DATA - Official', '02 IMEC GTP Teams Standings Overall'),
      link(2026, '21_X', 'POINTS DATA - Official', 'VP Fuels Front Runner Award - IWSC 01 GTP'),
    ].join('');
    expect(pointsLinks(html, 2026)).toMatchObject({ status: 'official', links: [{ classId: 'GTDPRO', kind: 'teams' }] });
    expect(pointsLinks(html, 2027).links).toEqual([]);
  });

  it('doesn’t take “Unofficial” for official', () => {
    const html = [
      link(2026, '21_X', 'POINTS DATA - Unofficial', 'IWSC 01 GTP Drivers'),
      link(2026, '21_X', 'POINTS DATA - Official', 'IWSC 01 GTD Drivers'),
    ].join('');
    expect(pointsLinks(html, 2026)).toMatchObject({ status: 'official', links: [{ classId: 'GTD' }] });
    expect(pointsLinks(link(2026, '21_X', 'POINTS DATA - Unofficial', 'IWSC 01 GTP Drivers'), 2026)).toMatchObject({ status: 'provisional' });
  });

  it('keeps a class that skipped the newest round, with that table’s own round', async () => {
    vi.resetModules();
    const { imsaStandings } = await import('./sources/imsaStandings');
    const { config: fresh } = await import('./config');
    fresh.dataDir = await mkdtemp(join(tmpdir(), 'standings-classes-'));
    const before = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: string) => {
      const url = new URL(input);
      if (url.pathname.endsWith('.json')) return new Response(table('2026', url.pathname.includes('GTD') ? 'Robby Foley' : 'Jack Aitken'));
      const event = url.searchParams.get('evvent');
      if (event === '21_Road Atlanta') return new Response(link(2026, '21_Road Atlanta', 'POINTS DATA - Official', 'IWSC 01 GTD Drivers'));
      if (event === '19_Indianapolis') return new Response([
        link(2026, '19_Indianapolis', 'POINTS DATA - Official', 'IWSC 01 GTP Drivers'),
        link(2026, '19_Indianapolis', 'POINTS DATA - Official', 'IWSC 01 GTD Drivers'),
      ].join(''));
      if (url.searchParams.get('season') === '27_2027') return new Response('');
      return new Response('<option Value="26_2026"><option Value="21_Road Atlanta"><option Value="19_Indianapolis"><a href="Results/26_2026/x.json">');
    });
    const view = await imsaStandings();
    vi.stubGlobal('fetch', before);
    await rm(fresh.dataDir, { recursive: true, force: true });
    expect(view.groups.map((g) => [g.id, g.rows[0]!.lastName, g.source!.includes('Atlanta')])).toEqual([['GTP-drivers', 'Aitken', false], ['GTD-drivers', 'Foley', true]]);
  });

  it('serves last season’s until this one has points, and asks IMSA once', async () => {
    const get = async () => (await (await app.request('/api/v1/series/weathertech/standings')).json()) as StandingsView;
    const view = await get();
    expect(view).toMatchObject({ season: 2026, status: 'official', date: '2026-10-09', mode: 'after-race', groups: [{ id: 'GTP-drivers', after: 'Daytona', rows: [{ lastName: 'Aitken', points: '350' }] }] });
    const count = asked.length;
    expect(await get()).toEqual(view);
    expect(asked.length).toBe(count);
  });
});
