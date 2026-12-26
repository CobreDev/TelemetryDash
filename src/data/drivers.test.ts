import { describe, expect, it } from 'vitest';
import type { FeedRace } from './nascar/feed';
import { buildDriverCards, driverId, type ImsaDriverData, type NascarSeriesData } from './drivers';

const race = (race_id: number, race_name: string, race_date: string) =>
  ({ race_id, race_name, race_date, series_id: 1, track_name: 'Track', race_season: 2026, scheduled_laps: 100, actual_laps: 100 });
const result = (driver_fullname: string, finishing_position: number, car_number: string, finishing_status = 'Running') =>
  ({ driver_id: finishing_position, finishing_position, starting_position: 1, car_number, driver_fullname, laps_led: 0, laps_completed: 100, finishing_status, diff_laps: 0, points_earned: 1 });
const points = (first_name: string, last_name: string, points_position: number) =>
  ({ driver_id: 1, car_number: '16', first_name, last_name, is_in_chase: false, is_points_eligible: true, is_fastest_lap_point: false, points: 900, points_position, points_earned_this_race: 1, bonus_points: 0, stage_1_points: 0, stage_2_points: 0, stage_3_points: 0 });

const cup: NascarSeriesData = {
  seriesId: 'cup',
  results: [
    { race: race(2, 'Finale', '2026-11-08T15:00:00'), results: [result('Other Driver', 1, '5')] },
    { race: race(1, 'Before', '2026-11-01T14:00:00'), results: [result('A.J. Allmendinger (i)', 7, '16', 'Accident')] },
  ],
  points: { race: race(2, 'Finale', '2026-11-08T15:00:00'), livePoints: [points('AJ', 'Allmendinger', 14), { ...points('Not', 'Eligible', 68), points: 0, is_points_eligible: false }] },
  next: race(3, 'Opener', '2027-02-21T00:00:00'),
};
const entry = (number: string, drivers: string[]) => ({ number, classId: 'GTD', team: 'Team', vehicle: 'Car', drivers });
const imsa: ImsaDriverData = {
  entries: { 'daytona-2027': [entry('80', ['AJ Allmendinger'])] },
  races: [{ eventId: 'daytona-2026', name: '2026 Rolex 24', date: '2026-01-25', official: true, entries: [entry('31', ['Jack Aitken'])], results: [{ number: '31', classPosition: 2 }] }],
  nextEventId: 'daytona-2027',
};

describe('my drivers', () => {
  it('joins one driver across spellings and series', () => {
    expect(driverId('A.J. Allmendinger (i)')).toBe('aj-allmendinger');
    const card = buildDriverCards([cup], imsa).get('aj-allmendinger')!;
    expect(card.series.map((s) => s.seriesId)).toEqual(['cup', 'weathertech']);
    expect(card.series[0]).toMatchObject({
      number: '16',
      standing: { position: 14, points: 900, after: 'Finale' },
      // The last race he was in, not the series' last race.
      last: { race: 'Before', position: 7, status: 'Accident' },
      next: { name: 'Opener', startsAt: null, entered: null },
    });
    expect(card.series[1]).toMatchObject({ number: '80', standing: null, last: null, next: { name: 'Rolex 24 at Daytona', entered: true } });
  });

  it('leaves out a points-file name with no points and no finish', () => {
    expect(buildDriverCards([cup], imsa).has('not-eligible')).toBe(false);
  });

  it('gives an IMSA finish from the car the driver was entered in, and says who isn’t entered', () => {
    const [s] = buildDriverCards([], imsa).get('jack-aitken')!.series;
    expect(s).toMatchObject({ number: '31', standing: null, last: { position: 2, classId: 'GTD', official: true }, next: { entered: false } });
  });

  it('uses the driver at the finish only when the race has no lineup', () => {
    const cards = buildDriverCards([], {
      entries: {},
      races: [{ eventId: 'x', name: 'Recorded', date: '2027-03-20', official: false, entries: [], results: [{ number: '10', classPosition: 3 }], drivers: new Map([['10', 'Jo Driver']]) }],
    });
    expect(cards.get('jo-driver')!.series[0]).toMatchObject({ number: '10', last: { position: 3, official: false }, next: null });
  });
});

describe('a NASCAR driver’s team', () => {
  it('comes from the last official result, and stays empty without one', () => {
    const rows = [{ ...result('Jo Driver', 1, '5'), team_name: 'Some Racing' }, result('No Team', 2, '6')];
    const cards = buildDriverCards(
      [{ seriesId: 'cup', results: [{ race: { race_name: 'Race', race_date: '2026-11-08T15:00:00' } as FeedRace, results: rows }] }],
      { entries: {}, races: [] },
    );
    expect(cards.get('jo-driver')!.series[0]!.team).toBe('Some Racing');
    expect(cards.get('no-team')!.series[0]!.team).toBeNull();
  });
});
