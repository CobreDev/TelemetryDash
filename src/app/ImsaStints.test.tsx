import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ImsaLiveCar } from '../data/imsa/types';
import { ClassBattle, Stints } from './ImsaStints';

const car: ImsaLiveCar = {
  number: '7', classId: 'GTP', position: 1, classPosition: 1, driver: 'Ann', vehicle: null, classGap: 'Leader',
  interval: null, laps: 10, lastLap: null, bestLap: null, pitStops: 1, inPit: false,
  battle: { ahead: null, behind: null },
  pit: {
    stops: 1, driverChanges: 0, driverChangesComplete: true, missedStints: 0,
    stint: { driver: 'Ann', since: 0, seconds: 600, startSeen: true, text: '10m' }, inCar: null,
    nextStop: { estimatedAt: 3_600_000, minutes: 12, text: 'in about 12 min', basedOnStints: 2 },
    history: [{ number: 2, driver: 'Ann', startedAt: 0, endedAt: null, seconds: 600, text: '10m', current: true }],
  },
};
const page = (stale: boolean) => renderToStaticMarkup(<><ClassBattle car={car} stale={stale} /><Stints car={car} stale={stale} /></>);

describe('IMSA car detail', () => {
  it('counts down to the next stop only while timing is live', () => {
    expect(page(false)).toContain('in about 12 min');
    expect(page(false)).not.toContain('last update');
    const old = page(true);
    expect(old).not.toContain('in about');
    expect(old).toContain('from the last update');
    expect(old).toContain('Class battle at last update');
    expect(old).toContain('running at last update');
  });

  it('does not say a driver in doubt was not reported', () => {
    expect(page(false)).toContain('<dt>Driver in car</dt><dd>Not confirmed</dd>');
  });
});
