import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImsaLive } from '../data/imsa/types';
import { api } from './api';
import { useImsaLive } from './ImsaLive';

// Just enough of React to run the hook without a DOM: state kept by call order, effects run once.
const hook = vi.hoisted(() => ({ state: [] as unknown[], at: 0, cleanup: [] as (() => void)[], ran: false }));
vi.mock('react', async (real) => ({
  ...(await real<typeof import('react')>()),
  useState: (first: unknown) => {
    const at = hook.at++;
    if (at >= hook.state.length) hook.state.push(typeof first === 'function' ? (first as () => unknown)() : first);
    return [hook.state[at], (next: unknown) => { hook.state[at] = next; }];
  },
  useEffect: (effect: () => () => void) => { if (!hook.ran) hook.cleanup.push(effect()); },
}));

const render = () => {
  hook.at = 0;
  const value = useImsaLive();
  hook.ran = true;
  return value;
};
const answer = (flag: string, updatedAt: number) =>
  ({ live: { event: 'E', session: 'Race', updatedAt, flag, cars: [] } as unknown as ImsaLive, now: updatedAt + 1_000 });
type Answer = ReturnType<typeof answer>;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
  Object.assign(hook, { state: [], at: 0, cleanup: [], ran: false });
});
afterEach(() => {
  hook.cleanup.forEach((stop) => stop());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('IMSA live polling', () => {
  it('drops an answer that arrives after a newer one', async () => {
    let release!: (value: Answer) => void;
    vi.spyOn(api, 'imsaLive')
      .mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }))
      .mockImplementation(async () => answer('Red', Date.now()));
    render();
    await vi.advanceTimersByTimeAsync(75_000);
    release(answer('Green', 1_000_000));
    await vi.advanceTimersByTimeAsync(0);
    expect(render().data?.flag).toBe('Red');
  });

  it('counts the time an answer spent on the way in its age', async () => {
    vi.spyOn(api, 'imsaLive').mockImplementationOnce(() => new Promise((resolve) => {
      const made = answer('Green', Date.now());
      setTimeout(() => resolve(made), 4_000);
    })).mockImplementation(() => new Promise(() => {}));
    render();
    await vi.advanceTimersByTimeAsync(4_000);
    // A second old when the server sent it, and four on the way.
    expect(render().age).toBe(5_000);
  });

  it('gives up on a request after a time limit', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
    const limit = vi.spyOn(AbortSignal, 'timeout');
    render();
    expect(limit).toHaveBeenCalledWith(30_000);
    expect(fetch.mock.calls[0]?.[1]?.signal).toBe(limit.mock.results[0]?.value);
  });
});

describe('a board and a flag aged apart', () => {
  const at = (boardAge: number, flagAge: number | undefined, flag = 'Red', changedAge?: number) => {
    vi.spyOn(api, 'imsaLive').mockImplementation(async () => {
      const now = Date.now();
      const live = { event: 'E', session: 'Race', flag, cars: [], updatedAt: now - boardAge, flagHeardAt: flagAge === undefined ? undefined : now - flagAge, feedChangedAt: changedAge === undefined ? undefined : now - changedAge };
      return { live: live as unknown as ImsaLive, now };
    });
    render();
    return vi.advanceTimersByTimeAsync(0).then(render);
  };

  it('keeps a fresh red live while the table stands still, and says how old the table is', async () => {
    expect(await at(5 * 60_000, 2_000)).toMatchObject({ state: 'live', age: 2_000, boardAt: 1_000_000 - 5 * 60_000 });
  });

  it('calls a flag not heard lately out of date, however new the table', async () => {
    expect(await at(2_000, 5 * 60_000)).toMatchObject({ state: 'stale', boardAt: null });
  });

  it('calls a green feed that has stopped changing out of date, though it still answers', async () => {
    expect(await at(5 * 60_000, 2_000, 'Green', 5 * 60_000)).toMatchObject({ state: 'stale', age: 5 * 60_000, boardAt: null });
  });

  it('keeps a green live over a standing table while the feed is still changing', async () => {
    expect(await at(90_000, 2_000, 'Green', 30_000)).toMatchObject({ state: 'live', age: 2_000 });
  });

  it('goes by the table with no flag', async () => {
    expect(await at(5 * 60_000, undefined, '')).toMatchObject({ state: 'stale' });
  });
});
