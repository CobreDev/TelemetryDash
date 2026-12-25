import { describe, expect, it } from 'vitest';
import { AWAY, catchUp, track, type Look, type SeenCar } from './catchUp';

const car = (number: string, position: number | null, more: Partial<SeenCar> = {}): SeenCar =>
  ({ number, classId: 'GTP', position, driver: 'Ann', inPit: false, stops: 2, driverChanges: 1, changesComplete: true, ...more });
const look = (at: number, cars: SeenCar[], more: Partial<Look> = {}): Look => ({ session: 'Rolex|Race', at, dataAt: at, flag: 'Green', cars, ...more });

describe('what counts as the last look', () => {
  it('has nothing to compare on a first visit or while watching', () => {
    const first = track({}, look(0, []));
    expect(first.since).toBeUndefined();
    expect(track(first, look(AWAY, [])).since).toBeUndefined();
  });

  it('keeps the look from before an absence until dismissed, through later updates', () => {
    const left = look(1000, [car('10', 1)]);
    const back = track({ seen: left }, look(1000 + AWAY + 1, [car('10', 2)]));
    expect(back.since).toBe(left);
    expect(track(back, look(back.seen!.at + 5000, [car('10', 3)])).since).toBe(left);
  });

  it('keeps an old session to say so after an absence, and drops it on a change seen live', () => {
    const old = look(0, [], { session: 'Rolex|Qualifying' });
    const back = track({ seen: old }, look(AWAY + 1, []));
    expect(track(back, look(AWAY + 5000, [])).since).toBe(old);
    expect(catchUp(back.since!, back.seen!, []).newSession).toBe(true);
    expect(track(back, look(AWAY + 5000, [], { session: 'Rolex|Warmup' })).since).toBeUndefined();
  });
});

describe('catch me up', () => {
  it('reports pinned cars first by position, with stops, driver changes and class leaders', () => {
    const since = look(0, [car('10', 1), car('31', 2), car('7', 3)]);
    const now = look(1, [
      car('31', 1, { stops: 3 }),
      car('10', 4, { stops: 4, driver: 'Bo', driverChanges: 3, changesComplete: false, inPit: true }),
      car('7', 2, { stops: 3, driverChanges: 2 }),
    ], { flag: 'Full course yellow' });
    const summary = catchUp(since, now, ['10', '99']);
    expect(summary.pinned).toEqual([{ number: '10', classId: 'GTP', lines: [
      'P4 in GTP, down 3 from P1.', '2 pit stops (4 in all).', 'In the pits now.',
      'At least 2 driver changes; Bo is in now (was Ann).',
    ] }]);
    expect(summary.leaders).toEqual(['GTP leader: #31 (was #10).']);
    expect(summary.flags).toEqual(['Green flag when you last looked, yellow now.']);
    expect(summary.field).toEqual(['2 pit stops by 2 other cars.', '1 driver change by 1 other car.']);
  });

  it('claims nothing for counts that are missing or went down', () => {
    const since = look(0, [car('10', 1, { stops: 5, driverChanges: 4 }), car('31', 2, { stops: null })]);
    const now = look(1, [car('10', 1, { stops: 1, driverChanges: 0 }), car('31', 2, { stops: 6 })]);
    const summary = catchUp(since, now, ['10']);
    expect(summary.pinned[0]!.lines).toEqual(['P1 in GTP, as before.']);
    expect(summary.field).toEqual([]);
  });

  it('treats the same session name days apart as a new session', () => {
    expect(catchUp(look(0, []), look(40 * 3600_000, []), []).newSession).toBe(true);
    expect(catchUp(look(0, []), look(20 * 3600_000, []), []).newSession).toBe(false);
  });

  it('lists only NASCAR flags and stops that are new since the last look', () => {
    const flag = (id: string, lap: number, text: string) => ({ key: `${id}|${text}`, lap, label: `Lap ${lap}`, text });
    const nascar = (lap: number, stopLaps: number[], flags: Look['flags']): Look =>
      ({ session: 'race', at: lap, lap, flags, cars: [car('5', 1, { classId: '', stops: undefined, driverChanges: undefined, stopLaps })] });
    const since = nascar(50, [30, 50], [flag('f50', 50, 'Caution')]);
    const now = nascar(90, [30, 50, 52, 80], [
      flag('f80', 80, 'Caution'), flag('f50', 50, 'Red flag'), flag('f50', 50, 'Caution'),
      // Filled in late from before the last look.
      flag('f20', 20, 'Caution'),
    ]);
    const summary = catchUp(since, now, ['5']);
    expect(summary.flags).toEqual(['Lap 50: Red flag', 'Lap 80: Caution']);
    expect(summary.pinned[0]!.lines).toEqual(['P1, as before.', '2 pit stops, on lap 52 and 80.']);
  });
});

describe('IMSA flag history', () => {
  const MIN = 60_000;
  // The server's clock is an hour ahead of this browser's.
  const SKEW = 60 * MIN;
  const period = (flag: string, from: number, to: number | null, gapBefore = false) =>
    ({ flag, from: from * MIN + SKEW, to: to === null ? null : to * MIN + SKEW, gapBefore });
  const news = (periods: ReturnType<typeof period>[], session = 'Race') =>
    ({ history: { live: { event: 'Rolex', session, periods }, now: 100 * MIN + SKEW }, received: 100 * MIN, time: (at: number) => `${at / MIN}` });
  const since = look(20 * MIN, []);
  const now = look(100 * MIN, []);
  const flags = (n: Parameters<typeof catchUp>[4]) => catchUp(since, now, [], undefined, n).flags;

  it('lists the periods running or begun since the look, on this browser’s clock', () => {
    expect(flags(news([period('green', 0, 10), period('yellow', 10, 30), period('red', 30, 45), period('green', 45, null, true)]))).toEqual([
      'Caution: 10 to 30, 20 min · was already out',
      'Red flag: 30 to 45, 15 min',
      'Green flag: since 45 · may have begun earlier',
    ]);
  });

  it('words a hole as unseen, not as the old flag', () => {
    expect(flags(news([period('yellow', 10, 30), period('green', 80, null, true)]))).toEqual([
      'Caution: 10 to 30, at least 20 min · was already out · not seen from 30 to 80',
      'Green flag: since 80 · may have begun earlier',
    ]);
    // Last heard before the look, with the hole running past it.
    expect(flags(news([period('green', 0, 10), period('green', 80, null, true)]))).toEqual([
      'Green flag: 0 to 10, at least 10 min · was already out · not seen from 10 to 80',
      'Green flag: since 80 · may have begun earlier',
    ]);
  });

  it('says when the history starts after the look', () => {
    expect(flags(news([period('green', 50, null, true)]))).toEqual(['Flags weren’t seen before 50.', 'Green flag: since 50 · may have begun earlier']);
  });

  it('falls back to then and now without a history for this session', () => {
    expect(flags(undefined)).toEqual(['Green flag then and now.']);
    expect(flags(news([period('red', 30, null)], 'Qualifying'))).toEqual(['Green flag then and now.']);
    expect(flags(news([]))).toEqual(['Green flag then and now.']);
  });
});
