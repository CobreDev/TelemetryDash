import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ImsaLiveCar } from '../data/imsa/types';
import { CarStatus, ClassBattle, Stints } from './ImsaStints';
import { liveTimeline, reportTimeline } from './ImsaTimeline';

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
const page = (stale: boolean) => renderToStaticMarkup(<><ClassBattle car={car} /><Stints car={car} stale={stale} /></>);

describe('IMSA car detail', () => {
  it('counts down to the next stop only while timing is live', () => {
    expect(page(false)).toContain('in about 12 min');
    expect(page(false)).not.toContain('last update');
    const old = page(true);
    expect(old).not.toContain('in about');
    expect(old).toContain('from the last update');
    expect(old).toContain('running at last update');
    // The page's one banner says the data is old, so headings don't.
    expect(old).toContain('<h2>Class battle</h2>');
    expect(old).toContain('<h2>Stints</h2>');
  });

  it('says how old a car page is', () => {
    const old = renderToStaticMarkup(<CarStatus state="stale" when="3m ago" />);
    expect(old).toContain('Out of date');
    expect(old).toContain('Updated 3m ago');
  });

  it('does not count driver changes it cannot know', () => {
    const changes = (driverChanges: number) => renderToStaticMarkup(
      <Stints car={{ ...car, pit: { ...car.pit!, driverChanges, driverChangesComplete: false } }} stale={false} />,
    );
    expect(changes(0)).toContain('<dt>Driver changes seen</dt><dd>Not known</dd>');
    expect(changes(2)).toContain('<dt>Driver changes seen</dt><dd>At least 2</dd>');
  });

  it('says "Leads the class" only for an explicit P1', () => {
    const second = renderToStaticMarkup(<ClassBattle car={{ ...car, classPosition: 2 }} />);
    expect(second).not.toContain('Leads the class');
    expect(second).toContain('Not known');
    const behindUnknown = renderToStaticMarkup(<ClassBattle car={{ ...car, battle: { ahead: null, behind: null, behindUnknown: true } }} />);
    expect(behindUnknown).toContain('Leads the class');
    expect(behindUnknown).not.toContain('No car behind');
  });

  it('does not say a driver in doubt was not reported', () => {
    expect(page(false)).toContain('<dt>In car</dt><dd>Not confirmed</dd>');
  });
});

describe('IMSA stint timeline', () => {
  const stint = (number: number, startedAt: number | null, seconds: number | null, current = false) => ({
    number, driver: 'Ann', startedAt, endedAt: null, seconds, text: seconds === null ? 'Not seen' : `${seconds}s`, current,
  });
  const time = (at: number) => `${at / 1000}`;

  it('draws to scale only what was seen', () => {
    // Stint 1 missed, 2 seen, 3 with no times, 4 seen, 5 running with its start unseen.
    const { parts, from, to } = liveTimeline([
      stint(2, 0, 100), stint(3, null, null), stint(4, 300_000, 50), stint(5, null, null, true),
    ], time);
    expect(parts.map((part) => [part.kind, part.ms])).toEqual([
      ['unseen', undefined], ['stint', 100_000], ['unknown', 200_000], ['stint', 50_000], ['unseen', undefined],
    ]);
    expect([from, to]).toEqual(['0', '350']);
    expect(parts.some((part) => part.current)).toBe(false);
  });

  it('gives no length when nothing was seen', () => {
    expect(liveTimeline([stint(3, null, null, true)], time).parts).toEqual([{ kind: 'unseen' }]);
  });

  it('runs a published report past midnight and hatches long breaks', () => {
    const row = (start: string, end: string) => ({ driver: 'Ann', start, end, duration: '' });
    const { parts } = reportTimeline([row('23:00:00', '23:59:00'), row('00:01:00', '01:00:00'), row('02:00:00', '03:00:00')]);
    expect(parts.map((part) => [part.kind, part.ms! / 60_000])).toEqual([
      ['stint', 59], ['pit', 2], ['stint', 59], ['unknown', 60], ['stint', 60],
    ]);
  });
});
