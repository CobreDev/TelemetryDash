import { describe, expect, it } from 'vitest';
import { liveIsStale } from './useLiveStatus';

const now = 1_000_000;

describe('live data staleness', () => {
  it('rides out a single failed poll', () => {
    expect(liveIsStale(now - 1_000, now - 2_000, now)).toBe(false);
  });

  it('is stale once the failures have lasted', () => {
    expect(liveIsStale(now - 1_000, now - 6_000, now)).toBe(true);
  });

  it('is stale at once when the server answers with old data', () => {
    expect(liveIsStale(now - 31_000, null, now)).toBe(true);
    expect(liveIsStale(now - 1_000, null, now)).toBe(false);
  });
});
