import { describe, expect, it } from 'vitest';
import type { ImsaCarReport, ImsaSnapshot, ImsaWeekend } from '../src/data/imsa/types';
import timing from './data/imsa/daytona-timing.json';
import { app } from './app';

const get = async <T>(path: string) => (await app.request(`/api/v1/series/weathertech${path}`)).json() as Promise<T>;

const snapshots = timing as Record<string, ImsaSnapshot>;

describe('IMSA Daytona archive', () => {
  it('serves 60 entries with text car numbers and a guide page each', async () => {
    const { entries } = await get<ImsaWeekend>('/weekend');
    expect(entries).toHaveLength(60);
    expect(new Set(entries.map((e) => e.number)).size).toBe(60);
    expect(entries.map((e) => e.number)).toEqual(expect.arrayContaining(['023', '23', '04', '4']));
    expect(entries.every((e) => e.guidePage === 1 || e.guidePage === 2)).toBe(true);
  });

  it('serves every listed snapshot, with one leader per class and only known cars', async () => {
    const { entries, snapshots: listed, sessions } = await get<ImsaWeekend>('/weekend');
    const classOf = new Map(entries.map((e) => [e.number, e.classId]));
    for (const s of sessions) expect(listed.some((x) => x.sessionId === s.id)).toBe(true);
    for (const { id } of listed) {
      const { results } = snapshots[id]!;
      expect(results.every((r) => classOf.has(r.number))).toBe(true);
      for (const classId of ['GTP', 'LMP2', 'GTDPRO', 'GTD']) {
        const inClass = results.filter((r) => classOf.get(r.number) === classId);
        expect(inClass.filter((r) => r.classPosition === 1).map((r) => r.classGap)).toEqual(['Leader']);
      }
    }
  });

  it('matches the published finish: overall order and class gaps in seconds and laps', async () => {
    const { results } = snapshots['race-final']!;
    expect(results.slice(0, 3).map((r) => [r.number, r.classGap, r.laps])).toEqual([
      ['7', 'Leader', 705], ['31', '+1.569', 705], ['24', '+21.386', 705],
    ]);
    expect(results.some((r) => / Laps?$/.test(r.classGap ?? ''))).toBe(true);
  });

  it('serves a car report with driver changes', async () => {
    const report = await get<ImsaCarReport>('/race-report/7');
    expect(new Set(report.stints.map((s) => s.driver)).size).toBeGreaterThan(1);
    expect(report.pitStops.length).toBeGreaterThan(0);
  });

  it('keeps every pit stop, numbered 1 to n', async () => {
    const { entries } = await get<ImsaWeekend>('/weekend');
    for (const { number } of entries) {
      const { pitStops } = await get<ImsaCarReport>(`/race-report/${number}`);
      expect(pitStops.map((s) => Number(s.number))).toEqual(pitStops.map((_, i) => i + 1));
    }
  });

  it('marks the cars that did not finish', async () => {
    const { results } = snapshots['race-final']!;
    expect(results.filter((r) => r.status === 'Not running')).toHaveLength(11);
  });

  it('404s unknown ids and the NASCAR-only views', async () => {
    for (const path of ['/race-report/999', '/race-report/constructor', '/overview', '/results', '/cards/pace-rankings', '/chase/season'])
      expect((await app.request(`/api/v1/series/weathertech${path}`)).status).toBe(404);
  });
});

describe('IMSA season feed', () => {
  it('lists the archive and calendar with entry lists and exact car numbers', async () => {
    const { events } = await get<{ events: { id: string; entries: { number: string }[] }[] }>('/events');
    const byId = new Map(events.map((event) => [event.id, event]));
    expect(events[0]?.id).toBe('daytona-2026');
    expect(byId.get('daytona-2027')?.entries.map((car) => car.number)).toEqual(expect.arrayContaining(['4', '04']));
    expect(byId.get('sebring-2027')?.entries).toEqual([]);
  });
});
