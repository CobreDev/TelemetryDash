import { describe, expect, it } from 'vitest';
import type { FeedPitStop } from '../data/nascar/feed';
import { cup } from '../series/profiles';
import { buildRankingsView } from './rankings.model';
import type { Inputs } from './tabs.model';

const stop = (vehicle_number: string, lap: number, box: number, gained = 0): FeedPitStop => ({
  vehicle_number, lap_count: lap, leader_lap: lap, pit_stop_type: 'FOUR_WHEEL_CHANGE', driver_name: `Driver ${vehicle_number}`,
  pit_stop_duration: box, positions_gained_lost: gained, pit_in_race_time: lap * 30,
  left_front_tire_changed: true, left_rear_tire_changed: true, right_front_tire_changed: true, right_rear_tire_changed: true,
});

describe('pit crew rankings', () => {
  const lapTimes = { laps: [], flags: [{ LapsCompleted: 20, FlagState: 2 }, { LapsCompleted: 40, FlagState: 1 }] };
  const pits = [stop('1', 20, 10, 3), stop('1', 40, 11, -5), stop('2', 20, 10.5), stop('2', 40, 10.5, 9), stop('3', 40, 9), stop('1', 60, 40)];
  const { crews } = buildRankingsView({ profile: cup, lapTimes, pits, atLap: 60 } as unknown as Inputs);

  it('ranks on normal four-tire box time, ties sharing a rank, one-stop crews unranked', () => {
    expect(crews.rows.map((r) => [r.rank, r.carNumber, r.average, r.stops])).toEqual([
      [1, '1', '10.50s', '2'], // the 40 s repair stop is left out
      [1, '2', '10.50s', '2'],
      [null, '3', '9.00s', '1'],
    ]);
  });

  it('counts positions only on caution stops', () => {
    expect(crews.rows.map((r) => r.gained)).toEqual(['+3', '–', '–']);
  });
});
