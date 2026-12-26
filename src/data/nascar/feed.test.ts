import { describe, expect, it } from 'vitest';
import { easternToEpoch } from './feed';

describe('Eastern schedule times', () => {
  it('takes the offset in force at that time, also just after the clocks change', () => {
    // March 8, 2026: 2:00 EST becomes 3:00 EDT. November 1: 2:00 EDT becomes 1:00 EST.
    expect(new Date(easternToEpoch('2026-03-08T03:30:00')).toISOString()).toBe('2026-03-08T07:30:00.000Z');
    expect(new Date(easternToEpoch('2026-03-08T01:30:00')).toISOString()).toBe('2026-03-08T06:30:00.000Z');
    expect(new Date(easternToEpoch('2026-11-01T03:30:00')).toISOString()).toBe('2026-11-01T08:30:00.000Z');
    expect(new Date(easternToEpoch('2026-11-01T00:30:00')).toISOString()).toBe('2026-11-01T04:30:00.000Z');
    expect(new Date(easternToEpoch('2026-10-11T15:00:00')).toISOString()).toBe('2026-10-11T19:00:00.000Z');
  });
});
