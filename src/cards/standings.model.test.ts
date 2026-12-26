import { describe, expect, it } from 'vitest';
import type { FeedLivePoints } from '../data/nascar/points';
import { profiles } from '../series/profiles';
import { imsaStandingsGroup, issuedOn, nascarStandings, type ImsaPointsFile } from './standings.model';

const d = (o: Partial<FeedLivePoints>) => ({
  driver_id: 0, car_number: '0', first_name: 'A', last_name: 'B', is_in_chase: false, is_points_eligible: true, points: 0, points_position: 0, points_earned_this_race: 0, ...o,
}) as FeedLivePoints;
const race = { race_name: 'Made-up 400 ', race_date: '2026-03-01T15:00:00', race_season: 2026 };

describe('NASCAR standings', () => {
  const points = [
    d({ driver_id: 1, car_number: '5', last_name: 'Larson', points: 140, points_earned_this_race: 20, points_position: 2 }),
    d({ driver_id: 2, car_number: '11', last_name: 'Hamlin', points: 150, points_earned_this_race: 55, points_position: 1 }),
    d({ driver_id: 3, car_number: '99', last_name: 'Guest(i)', points: 500, is_points_eligible: false }),
    d({ driver_id: 4, car_number: '66', last_name: 'New', points: 5, points_earned_this_race: 5, points_position: 3 }),
    d({ driver_id: 5, car_number: '78', last_name: 'None', points_position: 4 }),
  ];

  it('ranks as they run, with the move since the start and no place for a guest', () => {
    const view = nascarStandings({ profile: profiles.cup, race, points, running: new Map([['11', 1]]) });
    expect(view).toMatchObject({ mode: 'live', season: 2026, date: '2026-03-01' });
    expect(view.groups[0]!.rows.map((r) => [r.rank, r.carNumber, r.rankBefore, r.change, r.points, r.gap, r.gapAhead, r.earned, r.running])).toEqual([
      [1, '11', 2, '+1', '150', '–', '–', '+55', 'P1'],
      [2, '5', 1, '−1', '140', '−10', '−10', '+20', '–'],
      [3, '66', null, '–', '5', '−145', '−135', '+5', '–'],
    ]);
  });

  it('keeps the Chase field on top, and a tie in NASCAR’s order', () => {
    const rows = nascarStandings({
      profile: profiles.cup, race,
      points: [d({ driver_id: 1, car_number: '1', points: 900, points_position: 3 }), d({ driver_id: 2, car_number: '2', points: 800, points_position: 2, is_in_chase: true }), d({ driver_id: 3, car_number: '3', points: 800, points_position: 1, is_in_chase: true })],
    }).groups[0]!.rows;
    expect(rows.map((r) => r.carNumber)).toEqual(['3', '2', '1']);
    expect(rows.every((r) => r.running === null)).toBe(true);
  });
});

describe('IMSA standings', () => {
  const row = (position: number, key: string, total: number, sessions: number[], team?: string) =>
    ({ position, key, team, total_net_points: total, points_by_session: sessions.map((total_points, i) => ({ session_index: i + 1, total_points })) });
  const file = (classification: ImsaPointsFile['classification']): ImsaPointsFile => ({
    championship: {
      year: '2026', creation_date: '09-10-2026 10:43:15',
      sessions: ['Daytona', 'Daytona', 'Sebring', 'Sebring', 'Long Beach'].map((event_name, i) => ({ session_index: i + 1, event_name })),
    },
    classification,
  });

  it('keeps shared places, and adds qualifying and race for the latest event with points', () => {
    const group = imsaStandingsGroup(file([
      row(1, 'Jack Aitken', 700, [20, 320, 30, 330, 0]),
      row(2, 'Nick Yelloly', 600, [10, 290, 0, 300, 0]),
      row(2, 'Renger van der Zande', 600, [10, 290, 0, 300, 0]),
      row(3, 'Kevin Estre', 590, [10, 280, 0, 300, 0]),
    ]), 'GTP', 'drivers');
    expect(group).toMatchObject({ id: 'GTP-drivers', after: 'Sebring' });
    expect(group.rows.map((r) => [r.rank, r.firstName, r.lastName, r.points, r.gap, r.gapAhead, r.earned])).toEqual([
      [1, 'Jack', 'Aitken', '700', '–', '–', '+360'],
      [2, 'Nick', 'Yelloly', '600', '−100', '−100', '+300'],
      [2, 'Renger', 'van der Zande', '600', '−100', '−100', '+300'],
      [3, 'Kevin', 'Estre', '590', '−110', '−10', '+300'],
    ]);
  });

  it('names teams by car number, and refuses a table that isn’t in order', () => {
    expect(imsaStandingsGroup(file([row(1, '31', 100, [100], 'Whelen')]), 'GTP', 'teams').rows[0]).toMatchObject({ carNumber: '31', firstName: null, lastName: 'Whelen' });
    expect(() => imsaStandingsGroup(file([row(2, 'A B', 1, [1]), row(1, 'C D', 2, [2])]), 'GTP', 'drivers')).toThrow();
    expect(() => imsaStandingsGroup(file([]), 'GTP', 'drivers')).toThrow();
  });

  it('reads the issue date day first', () => expect(issuedOn('09-10-2026 10:43:15')).toBe('2026-10-09'));
});
