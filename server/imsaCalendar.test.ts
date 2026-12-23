import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { calendar, matchImsaEvent, trackDate } from '../src/data/imsa/calendar';
import rosters from '../src/data/imsa/daytona-2027-entries.json';
import type { ImsaEntry, ImsaGuide } from '../src/data/imsa/types';
import { guideFor, pictureGuide } from '../src/app/ImsaGuides';
import { app } from './app';
import { config } from './config';

describe('WeatherTech calendar', () => {
  it('uses official fan dates and identifies the Roar and Rolex as separate events', () => {
    expect(calendar).toHaveLength(12);
    expect(calendar.every((event) => event.url.startsWith('https://www.imsa.com/events/'))).toBe(true);
    expect(calendar.find((event) => event.id === 'road-america-2027')).toMatchObject({ starts: '2027-08-05', ends: '2027-08-08' });
    expect(matchImsaEvent('Daytona', Date.parse('2027-01-23T19:00:00Z'))?.id).toBe('roar-2027');
    expect(matchImsaEvent('Rolex 24 at Daytona', Date.parse('2027-01-30T19:00:00Z'))?.id).toBe('daytona-2027');
    expect(matchImsaEvent('Roar Before the Rolex 24', Date.parse('2027-01-30T19:00:00Z'))).toBeUndefined();
    expect(matchImsaEvent('Daytona Preseason Test', Date.parse('2027-01-30T19:00:00Z'))).toBeUndefined();
    expect(matchImsaEvent('Sebring', Date.parse('2027-03-10T19:00:00Z'))).toBeUndefined();
  });

  it('keeps Sebring date-only and the Daytona race finish on the following day', () => {
    const sebring = calendar.find((event) => event.id === 'sebring-2027');
    const daytona = calendar.find((event) => event.id === 'daytona-2027');
    expect(sebring?.sessions).toEqual([{ name: 'Race', date: '2027-03-20', race: true }]);
    expect(daytona?.sessions?.filter(({ name }) => name.startsWith('Qualifying'))).toHaveLength(4);
    expect(daytona?.sessions?.find((session) => session.race)).toMatchObject({
      startsAt: '2027-01-30T13:40:00-05:00',
      endsAt: '2027-01-31T13:40:00-05:00',
    });
  });

  it('matches a non-Daytona event by the track-local day across UTC midnight', () => {
    const at = Date.parse('2027-04-18T02:00:00Z');
    expect(trackDate(at, 'America/Los_Angeles')).toBe('2027-04-17');
    expect(matchImsaEvent('Acura Grand Prix of Long Beach', at)?.id).toBe('long-beach-2027');
    expect(matchImsaEvent('Motul Petit Le Mans', Date.parse('2027-10-09T20:00:00Z'))?.id).toBe('road-atlanta-2027');
  });

  it('keeps each published pre-event roster and its leading-zero numbers', () => {
    for (const entries of Object.values(rosters)) {
      const numbers = entries.map((entry) => entry.number);
      expect(new Set(numbers).size).toBe(61);
      expect(numbers).toEqual(expect.arrayContaining(['03', '3', '023', '23', '04', '4']));
    }
    expect(rosters['daytona-2027'].find(({ number }) => number === '03')?.drivers).toContain('Max Verstappen');
  });

  it('uses an event-specific guide first and requires matching identity before reusing a livery', () => {
    const entry: ImsaEntry = { number: '07', classId: 'GTP', team: 'Example', vehicle: 'Porsche 963', drivers: [] };
    const current: ImsaGuide = { id: 'sebring-program', eventId: 'sebring-2027', label: 'Sebring 2027', cars: ['7'], pdf: true };
    const previous: ImsaGuide = { id: 'daytona-2026', label: 'Daytona 2026', cars: ['07'], pdf: true, entries: [entry] };
    const guides = [previous, current];
    expect(guideFor(guides, 'sebring-2027')).toBe(current);
    expect(pictureGuide(guides, current, '7')).toBe(current);
    expect(pictureGuide(guides, current, '07', entry)).toBe(previous);
    expect(pictureGuide(guides, current, '07', { ...entry, team: 'Different entrant' })).toBeUndefined();
    expect(pictureGuide(guides, current, '07', { ...entry, vehicle: 'Cadillac' })).toBeUndefined();
  });
});

describe('recorded WeatherTech results', () => {
  it('recovers the last complete race frame, ignoring support races and practice', async () => {
    const previousDir = config.dataDir;
    const dir = await mkdtemp(join(tmpdir(), 'td-imsa-recordings-'));
    config.dataDir = dir;
    try {
      const recordings = join(dir, 'imsa');
      await mkdir(recordings);
      const at = Date.parse('2027-10-09T22:00:00Z');
      const frame = (S: string, timestamp: number, L: number) => gzipSync(JSON.stringify({
        at: timestamp, results: { R: 12, E: 'Motul Petit Le Mans', S, B: [{ A: 1, N: '04', C: 'LMP2', PIC: 1, L }] },
        session: { R: 12, F: 'Green' },
      }) + '\n');
      await writeFile(join(recordings, '12-motul-petit-le-mans-weathertech-race-20271009000000.jsonl.gz'), Buffer.concat([
        frame('WeatherTech Race', at - 1000, 12),
        frame('WeatherTech Race', at, 13),
        frame('WeatherTech Race', at + 1000, 14).subarray(0, 24),
      ]));
      await writeFile(join(recordings, '12-motul-petit-le-mans-michelin-pilot-challenge-race-20271009000000.jsonl.gz'),
        frame('Michelin Pilot Challenge Race', at + 5000, 90));
      await writeFile(join(recordings, '12-test-race-track-weathertech-practice-20271009000000.jsonl.gz'),
        frame('WeatherTech Practice', at + 5000, 100));

      const base = '/api/v1/series/weathertech/recordings';
      const list = await app.request(base);
      expect(await list.json()).toEqual([{ id: 'road-atlanta-2027', name: 'Motul Petit Le Mans', updatedAt: at }]);
      const result = await app.request(`${base}/road-atlanta-2027`);
      expect(await result.json()).toMatchObject({ updatedAt: at, cars: [{ number: '04', laps: 13 }] });
      expect((await app.request(`${base}/not-a-race`)).status).toBe(404);
    } finally {
      config.dataDir = previousDir;
      await rm(dir, { recursive: true, force: true });
    }
  });
});
