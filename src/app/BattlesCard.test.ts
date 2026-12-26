import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BattlesView } from '../data/battles';
import { api } from './api';
import { BattlesCard } from './BattlesCard';

// Just enough of React to run the card without a DOM: one piece of state, its effect run once.
const hook = vi.hoisted(() => ({ view: undefined as unknown, stop: undefined as undefined | (() => void) }));
vi.mock('react', async (real) => ({
  ...(await real<typeof import('react')>()),
  useState: () => [hook.view, (next: unknown) => { hook.view = next; }],
  useEffect: (effect: () => () => void) => { hook.stop = effect(); },
}));

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  hook.stop?.();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const answer = (now: number) => ({ now, within: 1, nascar: null, imsa: null }) satisfies BattlesView;

describe('battle list polling', () => {
  it.each(['answer', 'failure'])('ignores an older %s that arrives after a newer answer', async (kind) => {
    let settle!: () => void;
    vi.spyOn(api, 'battles')
      .mockImplementationOnce(() => new Promise((resolve, reject) => {
        settle = () => (kind === 'answer' ? resolve(answer(1)) : reject(new Error('timed out')));
      }))
      .mockImplementation(async () => answer(2));
    BattlesCard({ seriesId: 'cup' });
    await vi.advanceTimersByTimeAsync(10_000);
    settle();
    await vi.advanceTimersByTimeAsync(0);
    expect(hook.view).toEqual(answer(2));
  });
});
