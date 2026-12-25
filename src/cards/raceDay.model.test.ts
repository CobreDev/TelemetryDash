import { describe, expect, it } from 'vitest';
import type { ImsaLive, ImsaLiveCar } from '../data/imsa/types';
import type { FeedRace, FeedRaceResult } from '../data/nascar/feed';
import type { FeedLivePoints } from '../data/nascar/points';
import { imsaPreview, imsaRecap, nascarPreview, nascarRecap, nextImsaRace } from './raceDay.model';

const race: FeedRace = {
  race_id: 1, series_id: 1, race_season: 2026, race_name: 'Test 400', track_name: 'Test Speedway', race_date: '2026-10-11T15:00:00',
  scheduled_laps: 200, actual_laps: 200,
};
const result = (car_number: string, finishing_position: number, starting_position: number, more: Partial<FeedRaceResult> = {}): FeedRaceResult => ({
  driver_id: finishing_position, car_number, finishing_position, starting_position, driver_fullname: `Driver ${car_number}`, laps_led: 0,
  laps_completed: 200, finishing_status: 'Running', diff_laps: 0, points_earned: 0, ...more,
});

describe('recap', () => {
  it('reads the official finish: most led, biggest mover, stage winners and points', () => {
    const points = { car_number: '5', first_name: 'Driver', last_name: '5 (C)', points: 100, points_position: 1, stage_1_winner: true } as FeedLivePoints;
    const recap = nascarRecap({
      seriesId: 'cup', race, order: [], livePoints: [points],
      results: [result('5', 2, 1, { laps_led: 120 }), result('7', 1, 30), result('9', 3, 2, { finishing_status: 'Engine' })],
    });
    expect(recap.official).toBe(true);
    expect(recap.groups[0]!.rows.map((r) => r.number)).toEqual(['7', '5', '9']);
    expect(Object.fromEntries(recap.facts.map((f) => [f.label, f.value]))).toMatchObject({
      'Stage 1': '#5 Driver 5', 'Most laps led': '#5 Driver 5, 120', 'Most places gained': '#7 Driver 7, 29',
      'Started first': '#5 Driver 5, finished 2', 'Not running at the end': '1 car',
    });
    expect(recap.groups[1]!.rows[0]).toMatchObject({ name: 'Driver 5', value: '100 pts' });
  });

  it('claims no results before NASCAR posts them', () => {
    const recap = nascarRecap({ seriesId: 'cup', race, order: [{ position: 1, carNumber: '5', fullName: 'Driver 5', out: false } as never] });
    expect(recap).toMatchObject({ official: false, facts: [] });
    expect(recap.groups[0]!.title).toBe('Order at the last lap');
  });

  it('recaps a recorded IMSA race only if it saw the finish', () => {
    const car = { number: '7', classId: 'GTP', classPosition: 1, laps: 700, classGap: null } as ImsaLiveCar;
    const board: ImsaLive = { event: 'Rolex', session: 'Race', updatedAt: 0, flag: 'Checkered', elapsed: null, remaining: null, cars: [car] };
    const recorded = { name: 'Rolex', updatedAt: Date.UTC(2027, 0, 31, 19), board };
    expect(imsaRecap(recorded, [{ number: '7', classId: 'GTP', team: 'Penske', vehicle: '', drivers: [] }])!.groups[0]!.rows[0])
      .toEqual({ label: '1', number: '7', name: 'Penske', value: '700 laps' });
    expect(imsaRecap({ ...recorded, board: { ...board, flag: 'Green' } })).toBeUndefined();
  });
});

describe('preview', () => {
  it('leaves an unpublished start time unknown and says when no past winner was found', () => {
    const preview = nascarPreview({ seriesId: 'cup', race: { ...race, race_date: '2027-02-21T00:00:00' }, now: 0, winners: [] });
    expect(preview).toMatchObject({ startsAt: null, date: '2027-02-21', sessions: [], groups: [], notes: ['No earlier winner at this track was found.'] });
  });

  it('picks the Rolex 24 rather than the Roar, until it has finished', () => {
    expect(nextImsaRace(Date.parse('2026-12-25T12:00:00Z'))!.id).toBe('daytona-2027');
    expect(nextImsaRace(Date.parse('2027-01-31T12:00:00-05:00'))!.id).toBe('daytona-2027');
    expect(nextImsaRace(Date.parse('2027-01-31T14:00:00-05:00'))!.id).toBe('sebring-2027');
  });

  it('gives last year’s class winners only where they were imported', () => {
    const event = nextImsaRace(Date.parse('2026-12-25T12:00:00Z'))!;
    const preview = imsaPreview(event, {
      previous: {
        year: '2026',
        entries: [{ number: '7', classId: 'GTP', team: 'Penske', vehicle: '', drivers: [] }],
        results: { id: 'race-final', label: '', sources: [], results: [{ number: '7', position: 1, classPosition: 1, classGap: null, laps: 1, bestLap: null }] },
      },
    });
    expect(preview.groups[0]!.rows).toEqual([{ label: '2026', number: '7', name: 'Penske', value: 'GTP' }]);
    expect(preview.facts).toContainEqual({ label: 'Length', value: '24 hours' });
    expect(imsaPreview(event, {}).groups).toEqual([]);
  });
});
