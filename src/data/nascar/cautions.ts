// Who each caution helped and who it caught out, from NASCAR's lap times, pit stops and race
// notes. Every reason is either in the notes or measured; DESIGN.md says how. Only `fuel` is an
// estimate.
import { NO_TIME, type FeedDriverLaps, type FeedLap, type FeedLapNotes, type FeedLapTimes, type FeedPitStop } from './feed';
import { fuelModel } from './fuel';
import { restarts } from './restarts';
import { normalStops, stopsUpTo, type Stop, type StopKind } from './stops';

const isCaution = (flag: number | undefined) => flag === 2 || flag === 3; // yellow, red
const UNKNOWN_FLAG = 8;
/** Summed lap times drift by a second or two, so a car this close to a whole lap isn't called. */
const MARGIN = 0.1;
/** A car that hasn't crossed the line for this many of the leader's usual laps is out. */
const OUT_LAPS = 4;
/** Laps after a green-flag stop by which its cost shows. */
const PIT_LAPS = 3;
/** Green-flag stops are under way once this share of the running cars have, and haven't, made theirs. */
const CYCLE_SHARE = 0.25;

/** In order of how directly the caution mattered; the last two are the ones that hurt. */
export const CAUTION_REASONS = ['free-pass', 'wave-around', 'lap-back', 'already-stopped', 'stop-saved', 'stayed-out', 'trapped', 'jumped'] as const;
export type CautionReasonKind = (typeof CAUTION_REASONS)[number];

export interface CautionReason {
  kind: CautionReasonKind;
  /** stayed-out: cars passed because they pitted. jumped: cars that got by. trapped: laps down. */
  count?: number;
  /** already-stopped, trapped: leader's lap of the green-flag stop. */
  stopLap?: number;
}

export interface CautionCar {
  carNumber: string;
  fullName: string;
  /** Running position on the last lap before the caution, and lining up (or now); null if unknown. */
  before: number | null;
  after: number | null;
  /** Laps on its tires at `after`, and what it changed under this caution, if anything. */
  tireLaps: number | null;
  newTires: Exclude<StopKind, 'fuel'> | null;
  reasons: CautionReason[];
}

export interface Caution {
  /** First lap under caution. */
  lap: number;
  /** Lap the "after" figures are from: the last pace lap, or the latest lap while it's out. */
  through: number;
  /** First racing lap after it; null while it's out, or when the next caution cut it short. */
  restart: number | null;
  open: boolean;
  /** NASCAR's note on what brought it out. */
  cause: string | null;
  /** Estimate: green laps a full tank lasts, and those left to run. Null until a tank can be estimated. */
  fuel: { tankLaps: number; toGo: number } | null;
  /** Cars on the lead lap before the caution that have, and haven't, pitted under it; null if unknown. */
  pitted: number | null;
  stayedOut: number | null;
  /** Cars with at least one reason. */
  cars: CautionCar[];
}

/** Cars NASCAR's notes give the free pass and the wave-around, from the notes of one caution. */
export function lapsGivenBack(texts: string[]): { freePass: Set<string>; wave: Set<string> } {
  const freePass = new Set<string>();
  const wave = new Set<string>();
  for (const sentence of texts.flatMap((t) => t.replace(/\s+/g, ' ').split(/\.\s|;/))) {
    // "#71 free pass, but will not be awarded the lap because of being involved in the caution"
    if (/free pass/i.test(sentence) && !/\bnot\b/i.test(sentence)) {
      for (const re of [/#(\w+)(?:,[^#]*,)?(?: is the)? free pass(?! position)/gi, /free pass:? #(\w+)/gi])
        for (const m of sentence.matchAll(re)) freePass.add(m[1]!);
    }
    // Only a list right before "take the wave": "allowing #5 to take the wave" hasn't happened yet.
    for (const m of sentence.matchAll(/((?:#\w+(?:,? and |, )?)+) (?:all )?takes? the wave/gi))
      for (const n of m[1]!.matchAll(/#(\w+)/g)) wave.add(n[1]!);
  }
  return { freePass, wave };
}

interface Car {
  car: FeedDriverLaps;
  byLap: Map<number, FeedLap>;
  /** Time from the green flag to the end of each lap; a lap without a time ends what's known. */
  elapsed: number[];
}

/** Where everyone was as the leader completed `lap`. Laps down are unknown without lap times. */
function snapshot(cars: Car[], lap: number) {
  const leader = cars.find((c) => c.byLap.get(lap)?.RunningPos === 1 && !c.byLap.get(lap)!.Estimated);
  const now = leader?.elapsed[lap];
  // Not the car's own last lap, which is often a slow one back to the pits.
  const usual = [...(leader?.byLap.values() ?? [])].filter((l) => l.Lap >= 1 && l.Lap <= lap && l.LapTime).map((l) => l.LapTime!).sort((a, b) => a - b);
  const outAfter = OUT_LAPS * (usual[Math.floor(usual.length / 2)] ?? Infinity);
  return (c: Car): { position: number | null; behind: number | null; laps: number; out: boolean } => {
    if (now === undefined) {
      // Same lap number as the leader: right for the lead lap, all that's known for the rest.
      const l = c.byLap.get(lap);
      return { position: leader && l && !l.Estimated ? l.RunningPos : null, behind: null, laps: l ? lap : 0, out: !l };
    }
    let done = 0;
    while (c.elapsed[done + 1] !== undefined && c.elapsed[done + 1]! <= now) done++;
    const since = now - c.elapsed[done]!;
    // How far round it is: by the lap it's on once that's finished (an out lap is slow), else its last.
    const next = c.elapsed[done + 1];
    const lapTime = (next !== undefined ? next - c.elapsed[done]! : c.byLap.get(done)?.LapTime) || leader!.byLap.get(lap)?.LapTime || 0;
    const behind = done >= lap ? 0 : lap - done - (lapTime ? Math.min(0.999, since / lapTime) : 0);
    const laps = Math.max(done, lap - Math.floor(behind + MARGIN));
    // The crossing that ends the leader's lap for this car, or its last one if that's still to come.
    const at = c.byLap.get(laps) ?? c.byLap.get(done);
    // A car that crosses again later was in the garage if the leader kept lapping; if not, it was
    // waiting out a red flag like everyone else.
    const out = since > outAfter && (next === undefined || leader!.elapsed[lap - OUT_LAPS]! > c.elapsed[done]!);
    return { position: at && !at.Estimated ? at.RunningPos : null, behind, laps, out };
  };
}

export interface CautionInputs {
  lapTimes: FeedLapTimes;
  pits: FeedPitStop[];
  notes?: FeedLapNotes;
  atLap: number;
  totalLaps: number;
  /** Live: the flag now, so a caution shows on the lap it comes out. */
  currentFlag?: number;
  /** Live: NASCAR's running position now, for cars still running. */
  liveOrder?: ReadonlyMap<string, number>;
}

/** Every caution through `atLap`, newest first. Each uses only what was known by its restart. */
export function cautions({ lapTimes, pits, notes, atLap, totalLaps, currentFlag, liveOrder }: CautionInputs): Caution[] {
  const flags = new Map(lapTimes.flags.filter((f) => f.LapsCompleted <= atLap).map((f) => [f.LapsCompleted, f.FlagState]));
  if (currentFlag !== undefined && atLap < totalLaps) flags.set(atLap + 1, currentFlag);
  const lastLap = Math.max(0, ...flags.keys());

  const periods: { lap: number; last: number }[] = [];
  for (let lap = 1; lap <= lastLap; lap++) {
    if (!isCaution(flags.get(lap))) continue;
    const start = lap;
    // Unknown laps (a recording gap) don't end a caution.
    let last = lap;
    for (; lap < lastLap && (isCaution(flags.get(lap + 1)) || flags.get(lap + 1) === UNKNOWN_FLAG); lap++) if (isCaution(flags.get(lap + 1))) last = lap + 1;
    // Straight after a gap, when it came out isn't known, so neither is what it changed.
    if (start === 1 || flags.get(start - 1) !== UNKNOWN_FLAG) periods.push({ lap: start, last });
  }
  if (!periods.length) return [];

  const cars: Car[] = lapTimes.laps.map((car) => {
    const byLap = new Map(car.Laps.filter((l) => l.Lap <= atLap).map((l) => [l.Lap, l]));
    const elapsed = [0];
    for (let lap = 1; lap <= atLap; lap++) {
      const time = byLap.get(lap)?.LapTime;
      if (!time || time >= NO_TIME) break;
      elapsed.push(elapsed[lap - 1]! + time);
    }
    return { car, byLap, elapsed };
  });
  const restartLaps = restarts(lapTimes, pits, atLap).laps;
  // The race's last lap brings everyone onto pit road; those aren't stops.
  const visits = stopsUpTo(lapTimes, pits, Math.min(atLap, totalLaps - 1));

  return periods
    .map(({ lap: start, last }, i): Caution => {
      // Still out: nothing after it is green yet.
      const open = last === lastLap;
      const restart = open ? null : (restartLaps.find((l) => l === last + 1 || l === last + 2) ?? null);
      const through = open ? atLap : restart ? restart - 1 : last;
      const runStart = i ? periods[i - 1]!.last + 1 : 1;

      // What was known by the end of this caution.
      const known = visits.filter((s) => s.leaderLap <= through);
      const under = known.filter((s) => s.leaderLap >= start);
      const greenRun = known.filter((s) => s.leaderLap >= runStart && s.leaderLap < start && s.underGreen);
      // Real stops only: no drive-throughs, repairs or long penalties.
      const service = (['four', 'two', 'fuel'] as const).flatMap((kind) => normalStops(known, kind));
      const { tankLaps } = fuelModel(lapTimes, pits.filter((p) => (p.leader_lap ?? p.lap_count) <= through), through);

      const noted = Object.entries(notes?.laps ?? {})
        .filter(([lap]) => Number(lap) >= start && Number(lap) <= Math.min(restart ?? through + 1, atLap + 1))
        .flatMap(([lap, list]) => list.map((n) => ({ lap: Number(lap), text: n.Note.replace(/\s+/g, ' ').trim() })));
      const given = lapsGivenBack(noted.map((n) => n.text));
      // "Caution: #38 spins…", "Pre-planned competition caution waves…"
      const cause = noted.find((n) => n.lap <= start + 1 && /^(?:[\w-]+ ){0,2}caution\b/i.test(n.text))?.text ?? null;
      const involved = new Set([...(cause ?? '').matchAll(/#(\w+)/g)].map((m) => m[1]!));

      const before = snapshot(cars, start - 1);
      const after = snapshot(cars, through);
      const field = cars
        .map((c) => {
          const number = c.car.Number;
          const was = before(c);
          const is = after(c);
          const position = open && liveOrder ? (liveOrder.get(number) ?? null) : is.position;
          const stops = under.filter((s) => s.carNumber === number);
          return { c, number, was, is: { ...is, position, out: is.out || (open && !!liveOrder && !liveOrder.has(number)) }, stops, green: greenRun.filter((s) => s.carNumber === number) };
        })
        // One the notes give a lap to was in the race, however long it had been in the garage.
        .filter((x) => !x.is.out && (!x.was.out || given.freePass.has(x.number) || given.wave.has(x.number)));
      const leadLap = (x: (typeof field)[number]) => x.was.behind !== null && x.was.behind < 1 - MARGIN;
      const hasStopped = (x: (typeof field)[number]) => x.green.some((s) => service.includes(s));
      const stopped = field.filter(hasStopped);
      const underWay = stopped.length >= field.length * CYCLE_SHARE && field.length - stopped.length >= field.length * CYCLE_SHARE;
      // On most ovals a green-flag stop costs a lap, so stopping first loses out to a caution.
      // Where it doesn't (road courses), stopping first is what pays.
      const stopCostsLap = stopped.filter(leadLap).length < stopped.length / 2;
      const leaderStopped = field.some((x) => x.was.position === 1 && x.green.length > 0);
      const alreadyStopped = (x: (typeof field)[number]) =>
        leadLap(x) && hasStopped(x) && !x.stops.length && !given.wave.has(x.number) && !given.freePass.has(x.number) && (x.is.behind ?? 1) < 1 - MARGIN &&
        x.was.position !== null && x.is.position !== null && x.is.position <= x.was.position;

      const result = field.map((x): CautionCar => {
        const { number, was, is, stops, green } = x;
        const reasons: CautionReason[] = [];
        const add = (kind: CautionReasonKind, more: Omit<CautionReason, 'kind'> = {}) => reasons.push({ kind, ...more });
        const pittedNow = stops.length > 0;

        if (given.freePass.has(number)) add('free-pass');
        else if (given.wave.has(number)) add('wave-around');
        // Laps regained that the notes don't mention; only a full field lined up shows it.
        else if (restart && was.behind !== null && is.behind !== null && was.behind >= 1 + MARGIN && is.behind < 1 - MARGIN) add('lap-back');

        const stop = green.filter((s) => service.includes(s)).at(-1);
        // Trapped: the stop itself put it a lap down, and the leader hadn't stopped to give it back.
        if (stop && !leaderStopped) {
          const at = (lap: number) => snapshot(cars, lap)(x.c).behind;
          const prior = at(Math.max(0, stop.leaderLap - 1));
          const settled = at(Math.min(through, stop.leaderLap + PIT_LAPS));
          const since = at(Math.max(start - 1, Math.min(through, stop.leaderLap + PIT_LAPS)));
          if (prior !== null && settled !== null && since !== null && prior < 1 - MARGIN && settled >= 1 + MARGIN && since >= 1 + MARGIN) add('trapped', { count: Math.floor(since), stopLap: stop.leaderLap });
        }
        if (leadLap(x) && !involved.has(number)) {
          if (underWay && stop && alreadyStopped(x)) add('already-stopped', { stopLap: stop.leaderLap });
          if (underWay && stopCostsLap && !green.length && (pittedNow || open)) add('stop-saved');
          else if (!green.length && pittedNow && was.position !== null && is.position !== null && is.position > was.position) {
            const by = field.filter((o) => alreadyStopped(o) && o.was.position! > was.position! && o.is.position! < is.position!).length;
            if (by) add('jumped', { count: by });
          }
        }
        if (leadLap(x) && !pittedNow && was.position !== null && is.position !== null) {
          const passed = field.filter((o) => o.stops.length && o.was.position !== null && o.is.position !== null && o.was.position < was.position! && o.is.position > is.position!).length;
          if (passed && is.position < was.position) add('stayed-out', { count: passed });
        }

        const tires = known.filter((s): s is Stop & { kind: 'four' | 'two' } => s.carNumber === number && s.kind !== 'fuel').sort((a, b) => a.ownLap - b.ownLap).at(-1);
        return {
          carNumber: number,
          fullName: x.c.car.FullName,
          before: was.position,
          after: is.position,
          tireLaps: visits.length ? Math.max(0, is.laps - (tires?.ownLap ?? 0)) : null,
          newTires: tires && tires.leaderLap >= start ? tires.kind : null,
          reasons: reasons.sort((a, b) => CAUTION_REASONS.indexOf(a.kind) - CAUTION_REASONS.indexOf(b.kind)),
        };
      });

      const lead = field.filter(leadLap);
      const pitted = lead.length ? lead.filter((x) => x.stops.length).length : null;
      return { lap: start, through, restart, open, cause, fuel: tankLaps > 0 ? { tankLaps, toGo: totalLaps - through } : null, pitted, stayedOut: pitted === null ? null : lead.length - pitted, cars: result.filter((c) => c.reasons.length) };
    })
    .reverse();
}
