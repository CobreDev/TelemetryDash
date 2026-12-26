import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './api';

afterEach(() => vi.restoreAllMocks());

describe('request time limits', () => {
  it('gives the first load longer than a refresh, also after a failed one', async () => {
    const limits = vi.spyOn(AbortSignal, 'timeout');
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('timed out'))
      .mockImplementation(async () => Response.json({}));
    await expect(api.overview('cup')).rejects.toThrow();
    await api.overview('cup');
    await api.overview('cup');
    await api.overview('truck');
    expect(limits.mock.calls.map(([ms]) => ms)).toEqual([30_000, 30_000, 10_000, 30_000]);
    expect(fetch).toHaveBeenCalledTimes(4);
  });
});
