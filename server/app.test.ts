import { describe, expect, it, vi } from 'vitest';
import { app } from './app';

// Never hit NASCAR from tests: nothing is live.
vi.mock('./sources/nascarReplay', () => ({
  FEED_SERIES: { cup: 1, oreilly: 2, craftsman: 3 },
  nextRace: async () => ({
    race_name: 'Bank of America 400', track_name: 'Charlotte Motor Speedway', track_id: 162, race_date: '2026-10-11T15:00:00',
    scheduled_laps: 267, scheduled_distance: 400.5, stage_1_laps: 80, stage_2_laps: 85, stage_3_laps: 102, television_broadcaster: 'USA',
  }),
  trackInfo: async () => ({ track_id: 162, track_name: 'Charlotte Motor Speedway', city: 'Concord', state: 'NC', track_logo: 'https://example/logo.png' }),
  carBadge: async () => null,
  finishedRaceBundle: async () => undefined,
  nextStarts: async () => [{ seriesId: 'oreilly', startsAt: Date.UTC(2099, 0, 1) }],
  chaseRaces: async () => [],
}));
vi.mock('./sources/nascarLive', () => ({ liveBundle: async () => null, liveStatus: () => null, raceFinishedLive: () => undefined }));

describe('api v1', () => {
  it('lists the three NASCAR series and WeatherTech', async () => {
    const res = await app.request('/api/v1/series');
    expect((await res.json()).map((s: { id: string }) => s.id)).toEqual(['cup', 'oreilly', 'craftsman', 'weathertech']);
  });

  it('says when nothing is live, with the next race', async () => {
    const res = await app.request('/api/v1/series/cup/overview');
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'no-live-session', next: { raceName: 'Bank of America 400', startsET: '2026-10-11T15:00:00' } });
  });

  it('names a series to open to', async () => {
    const home = await (await app.request('/api/v1/home')).json();
    expect(['cup', 'oreilly']).toContain(home.seriesId); // Cup on weekdays, the next race's series Fri-Sun
    expect(['next-race', 'weekday']).toContain(home.reason);
  });

  it('only serves live data: the pace card says nothing is live, and ?source=sample changes nothing', async () => {
    expect((await app.request('/api/v1/series/oreilly/cards/pace-rankings')).status).toBe(409);
    expect((await app.request('/api/v1/series/cup/overview?source=sample')).status).toBe(409);
  });

  it('404s unknown series', async () => {
    expect((await app.request('/api/v1/series/f1')).status).toBe(404);
  });
  it('describes the next race for the header when nothing is live', async () => {
    const up = await (await app.request('/api/v1/series/cup/upcoming')).json();
    expect(up).toMatchObject({ raceName: 'Bank of America 400', location: 'Concord, NC', laps: 267, miles: 400.5, stageLaps: [80, 85, 102], tv: { name: 'USA' } });
  });
});
