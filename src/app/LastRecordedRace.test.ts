import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './api';
import { lastRecordedRace } from './ImsaDashboard';

describe('last recorded IMSA race', () => {
  afterEach(() => vi.restoreAllMocks());

  it('says there is none only when the server answered so', async () => {
    vi.spyOn(api, 'imsaRecordings').mockResolvedValue([]);
    expect(await lastRecordedRace()).toEqual({ none: true });
  });

  it('claims nothing when the server cannot be read', async () => {
    vi.spyOn(api, 'imsaRecordings').mockRejectedValue(new TypeError('fetch failed'));
    expect(await lastRecordedRace()).toEqual({});
  });
});
