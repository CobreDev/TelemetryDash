import { expect, test } from 'vitest';
import { sessionLabel, type Bundle } from './bundle';
import type { LiveStatus } from './sources/nascarLive';

const bundle = (over: Partial<{ isRace: boolean; currentFlag: number }>) =>
  ({ live: true, isRace: false, over: false, runName: 'Practice 1', currentFlag: 3, updatedAt: 1_000, race: { race_name: 'R' }, ...over }) as unknown as Bundle;
const quiet = { active: false, dataAt: 1_000, polledAt: 700_000 } as LiveStatus;
const state = (b: Bundle, status = quiet) => sessionLabel(b, status, 701_000).state;

test('a quiet practice has only ended if it showed the checkered flag', () => {
  // Held under red for longer than the 10 quiet minutes: not over.
  expect(state(bundle({ currentFlag: 3 }))).toBe('stopped');
  expect(state(bundle({ currentFlag: 1 }))).toBe('stopped');
  expect(state(bundle({ currentFlag: 9 }))).toBe('ended');
  expect(state(bundle({ currentFlag: 9 }), { ...quiet, active: true })).toBe('live');
  expect(state(bundle({ isRace: true, currentFlag: 9 }))).toBe('stopped');
});
