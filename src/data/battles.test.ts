import { describe, expect, it } from 'vitest';
import { imsaBattles, nascarBattles, type RunningCar } from './battles';
import type { ImsaLive, ImsaLiveCar } from './imsa/types';

const car = (position: number, gap: number | undefined, more: Partial<RunningCar> = {}): RunningCar =>
  ({ number: String(position), driver: null, position, gap, inPit: false, out: false, ...more });
const pairs = (cars: RunningCar[]) => nascarBattles(cars).map((b) => [b.ahead.number, b.behind.number, b.gap]);

describe('NASCAR battles', () => {
  it('takes the difference of two lead-lap gaps, closest first', () => {
    expect(pairs([car(1, 0), car(2, 0.8), car(3, 1), car(4, 3)])).toEqual([['2', '3', 0.2], ['1', '2', 0.8]]);
  });

  it('claims nothing for lapped, missing, pitting or out cars', () => {
    expect(pairs([car(1, 0), car(2, undefined), car(3, 0.5)])).toEqual([]);
    expect(pairs([car(1, 0), car(2, 0.3, { inPit: true }), car(3, 0.5, { out: true }), car(4, 0.6)])).toEqual([]);
    // Lapped cars carry laps, not seconds, and equal gaps mean there is no figure.
    expect(pairs([car(1, 0), car(2, 0), car(3, -1), car(4, -1)])).toEqual([]);
    // A missing position between two cars isn't bridged.
    expect(pairs([car(1, 0), car(3, 0.4)])).toEqual([]);
  });
});

const imsaCar = (number: string, classPosition: number, gap: string | null, more: Partial<ImsaLiveCar> = {}): ImsaLiveCar => ({
  number, classId: 'GTP', classPosition, position: classPosition, driver: null, vehicle: null, classGap: null, interval: null,
  laps: 10, lastLap: null, bestLap: null, pitStops: 0, inPit: false,
  battle: { ahead: gap === null ? null : { number: '', driver: null, inPit: false, gap, text: gap }, behind: null }, ...more,
});
const live = (more: Partial<ImsaLive> = {}): ImsaLive => ({
  event: 'Rolex', session: 'Race', updatedAt: 100_000, flag: 'Green', flagHeardAt: 100_000, elapsed: null, remaining: null,
  cars: [imsaCar('10', 1, null), imsaCar('31', 2, '0.400s'), imsaCar('7', 3, '2 laps'), imsaCar('6', 4, '0.100s', { inPit: true }),
    imsaCar('9', 1, null, { classId: 'GTD' }), imsaCar('12', 2, '0.900s', { classId: 'GTD' })],
  ...more,
});

describe('IMSA battles', () => {
  it('lists times within a class only, leaving out laps and cars in the pits', () => {
    const board = imsaBattles(live(), 110_000)!;
    expect(board.battles.map((b) => [b.classId, b.ahead.number, b.behind.number, b.gap])).toEqual([['GTP', '10', '31', 0.4], ['GTD', '9', '12', 0.9]]);
  });

  it('lists nothing under a caution or from old timing, and has no board outside a race', () => {
    expect(imsaBattles(live({ flag: 'Full Course Yellow' }), 110_000)).toMatchObject({ paused: 'not-green', battles: [] });
    expect(imsaBattles(live(), 500_000)).toMatchObject({ paused: 'old-timing', battles: [] });
    expect(imsaBattles(live({ flag: null }), 110_000)).toMatchObject({ paused: 'old-timing' });
    expect(imsaBattles(live({ session: 'Qualifying' }), 110_000)).toBeNull();
    expect(imsaBattles(live({ flag: 'Checkered' }), 110_000)).toBeNull();
    expect(imsaBattles(null, 110_000)).toBeNull();
  });
});
