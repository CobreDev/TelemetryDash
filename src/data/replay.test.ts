import { describe, expect, it } from 'vitest';
import { firstLapIndex, imsaReplayBuilder, nascarReplay } from './replay';

const head = { seriesId: 'cup', id: '1', name: 'Race', venue: 'Track', date: '2026-10-11' };
const laps = (Number: string, list: [number, number][]) => ({ Number, FullName: `Driver ${Number}`, Laps: list.map(([Lap, RunningPos]) => ({ Lap, RunningPos, LapTime: Lap ? 30 : null })) });
const stop = (vehicle_number: string, lap_count: number) =>
  ({ vehicle_number, lap_count, leader_lap: lap_count, pit_stop_type: 'x', left_front_tire_changed: true, left_rear_tire_changed: true, right_front_tire_changed: true, right_rear_tire_changed: true });
const times = {
  laps: [laps('1', [[0, 1], [1, 2], [2, 2], [3, 2]]), laps('2', [[0, 2], [1, 1], [2, 1], [3, 1], [4, 1]]), laps('3', [[0, 3], [1, 3]])],
  flags: [{ LapsCompleted: 2, FlagState: 2 }],
};

describe('NASCAR replay', () => {
  it('orders each lap by NASCAR’s positions, with cars that didn’t finish the lap below', () => {
    const { frames, official } = nascarReplay(head, times, [stop('1', 2), stop('2', 3)]);
    expect(official).toBe(false);
    expect(frames.map((f) => f.lap)).toEqual([0, 1, 2, 3, 4]);
    expect(frames[2]!.flag).toBe('yellow');
    expect(frames[2]!.rows).toEqual([
      { car: 1, pos: 1, laps: 2, time: '30.000s', stops: 0 },
      { car: 0, pos: 2, laps: 2, time: '30.000s', pit: true, stops: 1 },
      { car: 2, pos: null, laps: 1, stops: 0 },
    ]);
    expect(frames[4]!.rows.map((r) => [r.car, r.pos])).toEqual([[1, 1], [0, null], [2, null]]);
  });

  it('ends on the official result, without the lap back to the pits', () => {
    const result = (car_number: string, finishing_position: number, laps_completed: number, finishing_status: string) =>
      ({ car_number, finishing_position, laps_completed, finishing_status, driver_id: 1, starting_position: 1, driver_fullname: 'x', laps_led: 0, diff_laps: 0, points_earned: 0 });
    const { frames } = nascarReplay(head, times, [], [result('1', 1, 3, 'Running'), result('2', 2, 3, 'Running'), result('3', 3, 1, 'Engine')]);
    expect(frames.at(-1)!.lap).toBe(3);
    expect(frames.at(-1)!.rows.map((r) => [r.car, r.pos, r.status])).toEqual([[0, 1, undefined], [1, 2, undefined], [2, 3, 'Engine']]);
  });
});

describe('IMSA replay', () => {
  const update = (L: number, A1: string, flag = 'Green') => ({
    at: L * 1000,
    results: { R: 1, S: 'WeatherTech Championship - Race', B: [{ A: 1, N: A1, C: 'GTP', PIC: 1, L, F: 'Ann', PS: 0, P: 0 }, { N: 'SC', L: 99 }] },
    session: { R: 1, F: flag, TT: '00:10:00' },
  });

  it('shows the tracker’s checked stop count, not one bad update', () => {
    const builder = imsaReplayBuilder();
    for (const [L, PS] of [[1, 1], [2, 1], [3, 8], [4, 1]]) {
      const next = update(L!, '10');
      builder.add({ ...next, results: { ...next.results, B: [{ ...next.results.B[0]!, PS }] } });
    }
    expect(builder.build({ ...head, seriesId: 'weathertech' }).frames.map((f) => f.rows[0]!.stops)).toEqual([1, 1, 1, 1]);
  });

  it('keeps every lap when the final board comes without lap counts', () => {
    const builder = imsaReplayBuilder();
    for (let lap = 1; lap <= 50; lap++) builder.add(update(lap, '10'));
    const last = update(51, '10', 'Checkered');
    builder.add({ ...last, results: { ...last.results, B: [{ A: 1, N: '10', C: 'GTP', PIC: 1 }] as typeof last.results.B } });
    const { frames } = builder.build({ ...head, seriesId: 'weathertech' });
    expect(frames).toHaveLength(50);
    expect(frames.at(-1)).toMatchObject({ lap: 50, flag: 'checkered', rows: [{ laps: 50 }] });
  });

  it('keeps the cars a part board at the end leaves out', () => {
    const builder = imsaReplayBuilder();
    const full = update(1, '10');
    const [first] = full.results.B!;
    builder.add({ ...full, results: { ...full.results, B: [first!, { ...first!, A: 2, N: '99', PIC: 2 }] } });
    builder.add({ ...full, at: full.at + 1000, results: { ...full.results, B: [first!] } });
    expect(builder.build({ ...head, seriesId: 'weathertech' }).frames.at(-1)!.rows.map((row) => row.pos)).toEqual([1, 2]);
  });

  it('shows one leader when the part board at the end has a new one', () => {
    const builder = imsaReplayBuilder();
    const full = update(1, '10');
    const [first] = full.results.B!;
    builder.add({ ...full, results: { ...full.results, B: [first!, { ...first!, A: 2, N: '99', PIC: 2 }] } });
    builder.add({ ...full, at: full.at + 1000, results: { ...full.results, B: [{ ...first!, N: '99' }] } });
    const { rows } = builder.build({ ...head, seriesId: 'weathertech' }).frames.at(-1)!;
    expect(rows.map((row) => [row.pos, row.classPos])).toEqual([[1, 1], [null, undefined]]);
  });

  it('keeps a left-out car’s class lead when other cars have no overall place', () => {
    const builder = imsaReplayBuilder();
    const full = update(1, '10');
    const [first] = full.results.B!;
    const unplaced = (N: string, C: string, PIC: number) => ({ ...first!, A: undefined as unknown as number, N, C, PIC });
    builder.add({ ...full, results: { ...full.results, B: [first!, unplaced('99', 'GTD', 1)] } });
    builder.add({ ...full, at: full.at + 1000, results: { ...full.results, B: [first!, unplaced('7', 'GTP', 2)] } });
    const replay = builder.build({ ...head, seriesId: 'weathertech' });
    const left = replay.frames.at(-1)!.rows.find((row) => replay.cars[row.car]!.number === '99');
    expect(left).toMatchObject({ classPos: 1 });
  });

  it('deletes no laps when only the leader’s count is missing', () => {
    const builder = imsaReplayBuilder();
    for (let lap = 1; lap <= 50; lap++) builder.add(update(lap, '10'));
    const last = update(51, '10', 'Checkered');
    builder.add({ ...last, results: { ...last.results, B: [{ A: 1, N: '10', C: 'GTP' }, { A: 2, N: '31', C: 'GTP', L: 49 }] as unknown as typeof last.results.B } });
    expect(builder.build({ ...head, seriesId: 'weathertech' }).frames).toHaveLength(50);
  });

  it('keeps each lap as first seen and the last one as last seen, and says what’s missing', () => {
    const builder = imsaReplayBuilder();
    for (const next of [update(2, '10'), update(2, '31'), update(900, '10'), update(4, '10'), update(4, '31', 'Checkered')]) builder.add(next);
    const replay = builder.build({ ...head, seriesId: 'weathertech' }, [{ number: '10', classId: 'GTP', team: 'Team Ten', vehicle: 'x', drivers: [] }]);
    expect(replay.frames.map((f) => [f.lap, replay.cars[f.rows[0]!.car]!.number, f.flag])).toEqual([[2, '10', 'green'], [4, '31', 'checkered']]);
    expect(replay.cars[0]).toMatchObject({ number: '10', name: 'Team Ten' });
    expect(replay.notes).toContain('The recording starts at lap 2.');
    expect(replay.notes).toContain('1 lap wasn’t recorded.');
  });
});

describe('where a replay opens', () => {
  it('skips lap 0, and takes the first frame when no lap is past it', () => {
    expect(firstLapIndex([{ lap: 0 }, { lap: 1 }, { lap: 2 }])).toBe(1);
    expect(firstLapIndex([{ lap: 4 }])).toBe(0);
    expect(firstLapIndex([{ lap: 0 }])).toBe(0);
  });
});
