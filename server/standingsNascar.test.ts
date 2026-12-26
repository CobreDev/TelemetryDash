// Which of NASCAR's points are shown: live ones only while they're being read, and a finished
// race's own as soon as the finish is seen.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StandingsView } from '../src/cards/standings.model';
import { app } from './app';

const driver = (id: number, points: number, earned: number, place = id) => ({
  driver_id: id, first_name: 'Driver', last_name: String(id), car_number: String(id), points,
  points_earned_this_race: earned, points_position: place, is_in_chase: false, is_points_eligible: true,
});
const race = (id: number, name: string) =>
  ({ race_id: id, race_name: name, race_date: '2027-03-07T15:00:00', race_season: 2027, race_type_id: 1, scheduled_laps: 200, actual_laps: null });

const now = vi.hoisted(() => ({ bundle: null as unknown, feed: 'reading' as 'reading' | 'stalled' | 'idle', posted: undefined as unknown, seen: undefined as unknown }));
vi.mock('./sources/nascarLive', () => ({
  liveBundle: async () => now.bundle,
  liveStatus: () => null,
  raceFinishedLive: () => undefined,
  livePointsState: () => now.feed,
  seenFinish: () => now.seen,
}));
vi.mock('./sources/nascarReplay', async (original) => ({
  ...(await original<typeof import('./sources/nascarReplay')>()),
  finishedRaces: async () => [race(1, 'The last race')],
  racePoints: async (_: number, r: { race_id: number }) => (r.race_id === 1 ? [driver(1, 80, 40), driver(2, 70, 30)] : now.posted),
  raceById: async () => ({ ...race(3, 'Seen to finish'), race_date: new Date().toISOString().slice(0, 19) }),
}));

const running = (atLap: number) => ({
  isRace: true, over: atLap >= 200, atLap, race: race(2, 'This race'), livePoints: [driver(1, 90, 10), driver(2, 120, 50)],
  lapTimes: { laps: [], flags: [] }, pits: [],
});
const get = async () => (await (await app.request('/api/v1/series/cup/standings')).json()) as StandingsView;

beforeEach(() => Object.assign(now, { bundle: running(100), feed: 'reading', posted: undefined, seen: undefined }));

describe('NASCAR standings', () => {
  it('shows the running race while its points are being read', async () => {
    expect(await get()).toMatchObject({ mode: 'live', groups: [{ after: 'This race' }] });
  });

  it('falls back to the last race, and says why, when NASCAR stops answering', async () => {
    now.feed = 'stalled';
    const view = await get();
    expect(view).toMatchObject({ mode: 'after-race', groups: [{ after: 'The last race' }] });
    expect(view.notes[0]).toMatch(/can’t be read/);
  });

  it('doesn’t call a saved session live', async () => {
    now.feed = 'idle';
    const view = await get();
    expect(view).toMatchObject({ mode: 'after-race', groups: [{ after: 'The last race' }] });
    expect(view.notes.join()).not.toMatch(/can’t be read/);
  });

  it('takes a finished race’s points from after the finish only', async () => {
    Object.assign(now, { bundle: running(200), feed: 'idle' });
    const waiting = await get();
    expect(waiting).toMatchObject({ mode: 'after-race', groups: [{ after: 'The last race' }] });
    expect(waiting.notes[0]).toMatch(/aren’t in yet/);
    // A cached file may be from mid-race; what the collector read after the finish isn't.
    now.posted = [driver(1, 91, 11)];
    now.seen = { raceId: 3, at: Date.now(), points: [driver(1, 99, 9)] };
    expect(await get()).toMatchObject({ groups: [{ after: 'Seen to finish', rows: [{ points: '99' }] }] });
  });

  it('remembers a finish after another series takes the feed', async () => {
    Object.assign(now, { bundle: null, seen: { raceId: 3, at: Date.now(), points: [driver(1, 99, 9)] } });
    expect(await get()).toMatchObject({ mode: 'after-race', groups: [{ after: 'Seen to finish', rows: [{ points: '99' }] }] });
  });

  it('gives no movement to drivers who came in level', async () => {
    now.bundle = { ...running(100), livePoints: [driver(1, 105, 5, 2), driver(2, 110, 10, 1), driver(3, 50, 0)] };
    const { groups } = await get();
    expect(groups[0]!.rows.map((r) => [r.lastName, r.rankBefore])).toEqual([['2', null], ['1', null], ['3', 3]]);
  });
});
