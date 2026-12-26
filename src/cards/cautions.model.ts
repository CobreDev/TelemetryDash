// "Who benefits from this caution": every caution of a race, newest first, with the cars it
// helped and caught out. DESIGN.md says what each reason means.
import type { FeedLapNotes } from '../data/nascar/feed';
import { CAUTION_REASONS, cautions, type Caution, type CautionCar, type CautionReason, type CautionReasonKind } from '../data/nascar/cautions';
import { type Direction, direction, EN_DASH, plural, positionChange } from '../format/format';
import { who, type Inputs, type Who } from './tabs.model';

export interface CautionRow extends Who {
  /** The strongest reason first. `text` is ready to show; `kind` is for grouping or icons. */
  reasons: { kind: CautionReasonKind; text: string }[];
  /** Running position on the last lap before the caution, and lining up for the restart (or now). */
  before: string;
  after: string;
  change: string;
  changeDir: Direction;
  /** "4 new", "2 new", or the laps on them. */
  tires: string;
}

export interface CautionEntry {
  /** The first lap under caution; also its id. */
  lap: number;
  /** Still out: positions and stops are as of now. */
  open: boolean;
  /** "Out since lap 125", "Laps 125–132, restart lap 133". */
  when: string;
  /** NASCAR's note on what brought it out, or the stage that ended. */
  cause: string | null;
  /** "15 lead-lap cars pitted, 3 stayed out" */
  stops: string;
  /** Estimate, only when a full tank from here reaches the finish. */
  fuel: string | null;
  /** Heading for `after`: "Now", "Restart" or "Finish". */
  afterLabel: string;
  helped: CautionRow[];
  hurt: CautionRow[];
}

export interface CautionsView {
  cautions: CautionEntry[];
  notes: string[];
}

const HURTS = new Set<CautionReasonKind>(['trapped', 'jumped']);

function reasonText({ kind, count = 0, stopLap }: CautionReason): string {
  switch (kind) {
    case 'free-pass': return 'Free pass: a lap back';
    case 'wave-around': return 'Wave-around: a lap back';
    case 'lap-back': return 'Back on the lead lap';
    case 'already-stopped': return `Stopped under green on lap ${stopLap}, so no need to pit`;
    case 'stop-saved': return 'Hadn’t made its green-flag stop yet';
    case 'stayed-out': return `Stayed out, passing ${count} that pitted`;
    case 'trapped': return `Put ${plural(count, 'lap')} down by its stop on lap ${stopLap}`;
    case 'jumped': return `Still had to pit: passed by ${count} that had stopped`;
  }
}

export function buildCautionsView(inputs: Inputs & { notes?: FeedLapNotes; currentFlag?: number }): CautionsView {
  const { profile, lapTimes, pits, atLap, totalLaps, stageEnds, order, live, notes, currentFlag } = inputs;
  const list = cautions({
    lapTimes, pits, notes, atLap, totalLaps, currentFlag,
    liveOrder: live ? new Map(order.filter((e) => !e.out).map((e) => [e.carNumber, e.position])) : undefined,
  });

  const row = (c: CautionCar): CautionRow => {
    const gained = c.before !== null && c.after !== null ? c.before - c.after : null;
    return {
      ...who(profile, c.carNumber, c.fullName),
      reasons: c.reasons.map((r) => ({ kind: r.kind, text: reasonText(r) })),
      before: c.before === null ? EN_DASH : String(c.before),
      after: c.after === null ? EN_DASH : String(c.after),
      change: gained === null ? EN_DASH : positionChange(gained),
      changeDir: direction(gained ?? 0),
      tires: c.tireLaps === null ? EN_DASH : c.newTires ? `${c.newTires === 'four' ? 4 : 2} new` : plural(c.tireLaps, 'lap'),
    };
  };
  const rank = (c: CautionCar) => CAUTION_REASONS.indexOf(c.reasons[0]!.kind);
  const sorted = (cars: CautionCar[]) => [...cars].sort((a, b) => rank(a) - rank(b) || (a.after ?? Infinity) - (b.after ?? Infinity)).map(row);

  const entry = (c: Caution): CautionEntry => {
    const stage = stageEnds.indexOf(c.lap - 1) + 1;
    const finish = !c.open && c.through >= totalLaps;
    const laps = c.through > c.lap ? `Laps ${c.lap}–${c.through}` : `Lap ${c.lap}`;
    return {
      lap: c.lap,
      open: c.open,
      when: c.open ? `Out since lap ${c.lap}` : `${laps}${c.restart ? `, restart lap ${c.restart}` : ''}`,
      cause: c.cause ?? (stage ? `End of stage ${stage}` : null),
      stops: c.pitted === null
        ? 'Lap times are incomplete, so this uses only NASCAR’s notes.'
        : `${plural(c.pitted, 'lead-lap car')} pitted, ${c.stayedOut} ${!c.open ? 'stayed out' : c.stayedOut === 1 ? 'hasn’t' : 'haven’t'}`,
      fuel: c.fuel && c.fuel.toGo > 0 && c.fuel.tankLaps >= c.fuel.toGo
        ? `Est. fuel: a stop here reaches the finish (${c.fuel.toGo} to go, about ${Math.floor(c.fuel.tankLaps)} green laps a tank).`
        : null,
      afterLabel: c.open ? 'Now' : finish ? 'Finish' : 'Restart',
      // A car trapped a lap down that got the lap back came out of it helped.
      helped: sorted(c.cars.filter((x) => x.reasons.some((r) => !HURTS.has(r.kind)))),
      hurt: sorted(c.cars.filter((x) => x.reasons.every((r) => HURTS.has(r.kind)))),
    };
  };

  return {
    cautions: list.map(entry),
    notes: ['Free passes and most wave-arounds are from NASCAR’s race notes. The rest is worked out from lap times and pit stops.'],
  };
}
