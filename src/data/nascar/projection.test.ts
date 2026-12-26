import { describe, expect, it } from 'vitest';
import { profiles } from '../../series/profiles';
import { buildProjectionView } from '../../cards/projection.model';
import type { FeedLapTimes, FeedRace } from './feed';
import type { OverviewEntry } from './overview';
import { finishRange, noProjection, projectFinish } from './projection';

const TOTAL = 100;
/** Cars by number: lap time, and running position on every lap (or by lap). */
const field = (cars: Record<string, { time: number; pos: number | ((lap: number) => number) }>, laps: number): FeedLapTimes => ({
  flags: Array.from({ length: laps + 1 }, (_, i) => ({ LapsCompleted: i, FlagState: i ? 1 : 8 })),
  laps: Object.entries(cars).map(([Number, c]) => ({
    Number, FullName: `Driver ${Number}`,
    Laps: Array.from({ length: laps }, (_, i) => ({ Lap: i + 1, LapTime: c.time, RunningPos: typeof c.pos === 'function' ? c.pos(i + 1) : c.pos })),
  })),
});
const entry = (carNumber: string, position: number, more: Partial<OverviewEntry> = {}) =>
  ({ carNumber, fullName: `Driver ${carNumber}`, position, lapsCompleted: 80, lapsDown: 0, out: false, ...more }) as OverviewEntry;

describe('projectFinish', () => {
  // Car 1 has led all day and is fastest, but has just pitted under green and shows third.
  const cars = { 1: { time: 30, pos: (lap: number) => (lap < 75 ? 1 : 3) }, 2: { time: 30.2, pos: (lap: number) => (lap < 75 ? 2 : 1) }, 3: { time: 30.4, pos: (lap: number) => (lap < 75 ? 3 : 2) } };
  const order = [entry('2', 1), entry('3', 2), entry('1', 3)];

  it('sees through a round of stops, and gives way to the running order at the end', () => {
    expect(projectFinish(order, field(cars, 75), [], 75, TOTAL)!.map((c) => c.carNumber)).toEqual(['1', '2', '3']);
    const last = { ...cars, 1: { time: 30, pos: 3 }, 2: { time: 30.2, pos: 1 }, 3: { time: 30.4, pos: 2 } };
    expect(projectFinish(order, field(last, 99), [], 99, TOTAL)!.map((c) => c.carNumber)).toEqual(['2', '3', '1']);
  });

  it('uses nothing after the lap asked about', () => {
    const later = field(cars, 100);
    for (const l of later.laps[0]!.Laps) if (l.Lap > 75) Object.assign(l, { LapTime: 45, RunningPos: 40 });
    expect(projectFinish(order, later, [], 75, TOTAL)).toEqual(projectFinish(order, field(cars, 75), [], 75, TOTAL));
  });

  it('leaves out cars that are out, and gives nothing without enough pace figures', () => {
    const out = [entry('2', 1), entry('3', 2), entry('1', 3, { out: true })];
    expect(projectFinish(out, field(cars, 75), [], 75, TOTAL)!.map((c) => c.carNumber)).toEqual(['2', '3']);
    expect(projectFinish(order, field(cars, 8), [], 8, TOTAL)).toBeNull();
  });
});

describe('when it is offered', () => {
  const race = { race_type_id: 1, restrictor_plate: false } as FeedRace;
  it('is late in a points race on a track it works for', () => {
    expect(noProjection(race, 74, TOTAL)).toBe('too-early');
    expect(noProjection(race, 75, TOTAL)).toBeNull();
    expect(noProjection(race, 100, TOTAL)).toBe('finished');
    expect(noProjection({ ...race, restrictor_plate: true }, 90, TOTAL)).toBe('restrictor-plate');
    expect(noProjection({ ...race, race_type_id: 2 }, 90, TOTAL)).toBe('exhibition');
  });

  it('keeps the range inside the field, and has rows only when there is a projection', () => {
    expect(finishRange(1, 80, TOTAL, 38)[0]).toBe(1);
    expect(finishRange(38, 80, TOTAL, 38)[1]).toBe(38);
    const cars = field({ 1: { time: 30, pos: 1 }, 2: { time: 31, pos: 2 } }, 80);
    const input = { profile: profiles.cup, race, lapTimes: cars, pits: [], totalLaps: TOTAL, order: [entry('1', 1), entry('2', 2)] };
    expect(buildProjectionView({ ...input, atLap: 60 })).toMatchObject({ unavailable: 'too-early', rows: [], averageMiss: null });
    expect(buildProjectionView({ ...input, atLap: 80 })).toMatchObject({ unavailable: null, estimate: true, rows: [{ carNumber: '1', projected: 1 }, { carNumber: '2' }] });
  });
});
