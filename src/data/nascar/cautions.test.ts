import { describe, expect, it } from 'vitest';
import { cautions, lapsGivenBack, type CautionInputs } from './cautions';
import type { FeedLapNotes, FeedPitStop } from './feed';

const LAPS = 24;
const CAUTION = 13; // laps 13-16, restart on 17
const flagOf = (lap: number) => (lap === 0 ? 8 : lap >= CAUTION && lap <= 16 ? 2 : 1);
const stop = (vehicle_number: string, lap: number, ownLap = lap, tires = 4): FeedPitStop => ({
  vehicle_number, lap_count: ownLap, leader_lap: lap, pit_stop_type: 'FOUR_WHEEL_CHANGE', driver_name: '', pit_stop_duration: 10,
  left_front_tire_changed: tires === 4, left_rear_tire_changed: tires === 4, right_front_tire_changed: tires > 0, right_rear_tire_changed: tires > 0,
});

/**
 * A 24-lap race of 30 s laps, 60 s under caution. A car's `slow` adds seconds to its own laps;
 * `positions` are its running position by lap (the last one given holds).
 */
function race(cars: Record<string, { slow?: Record<number, number>; laps?: number; positions: Record<number, number> }>, more: Partial<CautionInputs> = {}): CautionInputs {
  return {
    atLap: LAPS, totalLaps: 200, pits: [], ...more,
    lapTimes: {
      flags: Array.from({ length: LAPS + 1 }, (_, lap) => ({ LapsCompleted: lap, FlagState: flagOf(lap) })),
      laps: Object.entries(cars).map(([Number, { slow = {}, laps = LAPS, positions }]) => {
        let RunningPos = 0;
        return {
          Number, FullName: `Driver ${Number}`,
          Laps: Array.from({ length: laps + 1 }, (_, Lap) => ({
            Lap, LapTime: Lap ? (Lap >= CAUTION && Lap <= 16 ? 60 : 30) + (slow[Lap] ?? 0) : null, RunningPos: (RunningPos = positions[Lap] ?? RunningPos),
          })),
        };
      }),
    },
  };
}
const reasons = (input: CautionInputs) => {
  const c = cautions(input)[0]!;
  return Object.fromEntries(c.cars.map((x) => [x.carNumber, x.reasons]));
};
const notes = (lap: number, ...texts: string[]): FeedLapNotes => ({ laps: { [lap]: texts.map((Note, NoteID) => ({ FlagState: 2, Note, NoteID })) } });

describe('laps given back, from the notes', () => {
  const read = (...t: string[]) => {
    const { freePass, wave } = lapsGivenBack(t);
    return { freePass: [...freePass], wave: [...wave] };
  };
  it('reads the ways NASCAR writes them', () => {
    expect(read('#35 free pass', 'Free pass #12', '#54, running 3rd, is the free pass').freePass).toEqual(['35', '12', '54']);
    expect(read('#42, #97, #34, #10 and #51 take the wave around to get back on the lead lap.').wave).toEqual(['42', '97', '34', '10', '51']);
    expect(read('#96, #51 and #21 all take the  wave around', '#41 takes the wave').wave).toEqual(['96', '51', '21', '41']);
  });
  it('leaves out laps not given, or given another time', () => {
    for (const text of [
      '#71 free pass, but will not be awarded the lap because of being involved in the caution',
      '#11 penalized for speeding on pit road and was not eligible for the free pass',
      '#24 passes #41 to put him one lap down, taking #5 out of the free pass position',
      '#12 came back down pit road, #67 also pit as the free pass',
      '#7 pits, he had taken the wave around at the stage break',
      'By pitting, #11 is allowing #5 to take the wave and not be trapped 1 lap down',
      '22 cars in total take the wave around to return to the lead lap',
    ]) expect(read(text), text).toEqual({ freePass: [], wave: [] });
  });
});

describe('cautions', () => {
  // 1 and 2 hadn't stopped; 3 and 4 stopped on lap 10 and lost a lap; 4 gets it back. A car a
  // lap down is on lap 12 when the caution slows everyone, and on lap 16 when it ends.
  const oval = {
    '1': { positions: { 0: 1 } },
    '2': { slow: { 1: 1 }, positions: { 0: 2 } },
    '3': { slow: { 1: 2, 11: 35, 12: 30, 16: -30 }, laps: LAPS - 1, positions: { 0: 3 } },
    '4': { slow: { 1: 3, 11: 35, 12: 30, 15: -32, 16: -30 }, positions: { 0: 4 } },
  };
  const pits = [stop('3', 10), stop('4', 10), stop('1', 14), stop('2', 14, 14, 2)];

  it('on an oval, helps those yet to stop and catches out those who stopped first', () => {
    expect(reasons(race(oval, { pits }))).toEqual({
      '1': [{ kind: 'stop-saved' }],
      '2': [{ kind: 'stop-saved' }],
      '3': [{ kind: 'trapped', count: 1, stopLap: 10 }],
      '4': [{ kind: 'lap-back' }, { kind: 'trapped', count: 1, stopLap: 10 }],
    });
  });

  it('takes the note over the lap count for how a lap came back', () => {
    expect(reasons(race(oval, { pits, notes: notes(16, '#4 takes the wave around') }))['4']![0]).toEqual({ kind: 'wave-around' });
    // A note after the restart belongs to the next caution.
    expect(reasons(race(oval, { pits, notes: notes(18, '#4 free pass') }))['4']![0]).toEqual({ kind: 'lap-back' });
  });

  it('gives tires and counts as of the restart', () => {
    const c = cautions(race(oval, { pits }))[0]!;
    expect(c).toMatchObject({ lap: 13, through: 16, restart: 17, open: false, pitted: 2, stayedOut: 0 });
    expect(c.cars.map((x) => [x.carNumber, x.tireLaps, x.newTires])).toEqual([['1', 2, 'four'], ['2', 2, 'two'], ['3', 5, null], ['4', 6, null]]);
  });

  // Nobody loses a lap stopping: 3 and 4 stopped, stay out, and get by 1 and 2.
  const road = {
    '1': { positions: { 0: 1, 15: 3 } },
    '2': { slow: { 1: 1 }, positions: { 0: 2, 15: 4 } },
    '3': { slow: { 1: 2, 11: 10, 16: -10 }, positions: { 0: 3, 15: 1 } },
    '4': { slow: { 1: 3, 11: 10, 16: -10 }, positions: { 0: 4, 15: 2 } },
  };
  it('on a road course, it is the other way round', () => {
    const already = [{ kind: 'already-stopped', stopLap: 10 }, { kind: 'stayed-out', count: 2 }];
    expect(reasons(race(road, { pits }))).toEqual({ '1': [{ kind: 'jumped', count: 2 }], '2': [{ kind: 'jumped', count: 2 }], '3': already, '4': already });
  });

  it('ignores drive-throughs and cars named in the note on the caution', () => {
    const through = { ...stop('3', 10, 10, 0), pit_stop_duration: -1 };
    expect(reasons(race(oval, { pits: [through, ...pits.slice(1)] }))['3']).toBeUndefined();
    expect(reasons(race(oval, { pits, notes: notes(13, 'Caution: #2 spins in turn 4') }))['2']).toBeUndefined();
  });

  it('says nothing about laps after a lap NASCAR has no time for (a red flag)', () => {
    const input = race(oval, { pits });
    for (const car of input.lapTimes.laps) car.Laps[5]!.LapTime = 9999.999;
    expect(cautions(input)[0]).toMatchObject({ pitted: null, stayedOut: null, cars: [] });
  });

  it("leaves out a car long parked, though its own last lap was slow", () => {
    // Laps down by its stop on lap 5, then five minutes to limp round lap 6 and into the garage.
    const parked = { '5': { slow: { 1: 4, 5: 35, 6: 90 }, laps: 6, positions: { 0: 5 } } };
    const all = [...pits, stop('5', 4)];
    expect(reasons(race({ ...oval, ...parked }, { pits: all }))).toEqual(reasons(race(oval, { pits })));
    // The same car back on track for the restart was still in the garage at the caution.
    const back = { '5': { slow: { 1: 4, 5: 35, 6: 300 }, laps: 12, positions: { 0: 5 } } };
    expect(reasons(race({ ...oval, ...back }, { pits: all }))['5']).toBeUndefined();
    expect(reasons(race({ ...oval, ...back }, { pits: all, notes: notes(16, '#5 free pass') }))['5']![0]).toEqual({ kind: 'free-pass' });
  });

  it('shows a caution the moment it is out, with live positions', () => {
    const c = cautions(race(oval, { pits, atLap: 12, currentFlag: 2, liveOrder: new Map([['1', 1], ['2', 2], ['3', 4]]) }))[0]!;
    expect(c).toMatchObject({ lap: 13, open: true, restart: null, through: 12, pitted: 0, stayedOut: 2 });
    expect(c.cars.map((x) => [x.carNumber, x.after])).toEqual([['1', 1], ['2', 2], ['3', 4]]); // 4 is out
  });

  it('never changes a caution once it is over', () => {
    const at = (atLap: number) => cautions(race(oval, { pits: [...pits, stop('1', 20)], atLap }))[0];
    expect(at(17)).toEqual(at(24));
  });

  it('skips a caution that came out during a recording gap', () => {
    const input = race(oval, { pits });
    input.lapTimes.flags[CAUTION - 1]!.FlagState = 8;
    expect(cautions(input)).toEqual([]);
  });
});
