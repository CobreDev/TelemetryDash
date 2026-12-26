// What's worth waking someone for, worked out from one look at a session to the next.

export const ALERT_KINDS = ['red', 'green', 'pit', 'lead'] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export type AlertFlag = 'green' | 'yellow' | 'red' | 'checkered';

export interface AlertCar {
  number: string;
  /** Empty where there's only one class. */
  classId: string;
  classPosition: number | null;
  inPit: boolean;
}

/** One series' session as it stands now. */
export interface AlertState {
  /** False while this is only what was saved before a restart: no red is sent from it. */
  confirmed?: boolean;
  seriesId: string;
  /** Changes with the session. */
  session: string;
  isRace: boolean;
  /** Null when it isn't known, which keeps the last known flag. */
  flag: AlertFlag | null;
  /** When the feed last changed the running order. */
  asOf: number;
  /** When the feed last changed anything, the flag included; absent counts as now. */
  changedAt?: number;
  cars: AlertCar[];
}

export interface Alert {
  seriesId: string;
  kind: AlertKind;
  /** The pinned car it's about; absent for flags, which go to everyone. */
  car?: string;
  text: string;
}

/** Looks further apart than this may have missed anything, so they are compared to nothing. */
export const LOOK_GAP = 120_000;
/** The same thing again this soon is the feed flickering. */
export const REPEAT = 90_000;
/** Cars drafting can trade the lead every lap, so one car's lead is reported this often at most. */
const LEAD_REPEAT = 5 * 60_000;
/** A lead that changed back within that time is news again once it has held this long. */
export const LEAD_AGAIN = 2 * 60_000;
/** A red flag first seen in data older than this is left over, not happening now. */
const RED_CURRENT = 10 * 60_000;
/**
 * A new class leader has to hold this long, and into a newer feed update: timing lines
 * reorder cars for a few seconds.
 */
export const LEAD_HOLD = 20_000;

interface Memory {
  session: string;
  seenAt: number;
  flag: AlertFlag | null;
  /** A left-over red was seen and not reported: the green that ends it still is. */
  leftRed: boolean;
  inPit: Map<string, boolean>;
  leaders: Map<string, string>;
  rising: Map<string, { number: string; since: number; asOf: number }>;
  sent: Map<string, number>;
  /** The last thing said about each class's lead. */
  told: Map<string, { text: string; at: number }>;
}

const leadersOf = (cars: AlertCar[]) =>
  new Map(cars.filter((car) => car.classPosition === 1).map((car) => [car.classId, car.number]));

/** Keeps the last look at each series. `pins` are the car numbers to report on. */
export function alertDetector() {
  const memory = new Map<string, Memory>();

  return function look(state: AlertState, pins: ReadonlySet<string>, now: number): Alert[] {
    let before = memory.get(state.seriesId);
    const alerts: Alert[] = [];
    const raise = (kind: AlertKind, text: string, car?: string) => {
      const key = `${kind}/${car ?? ''}`;
      // A car's lead has its own guard, below.
      if (kind !== 'lead' && now - (before!.sent.get(key) ?? -Infinity) < REPEAT) return;
      before!.sent.set(key, now);
      alerts.push({ seriesId: state.seriesId, kind, text, ...(car && { car }) });
    };

    const newSession = !before || before.session !== state.session;
    // Cars are compared to nothing after a new session or a long gap: too much may have been missed.
    if (newSession || now - before!.seenAt > LOOK_GAP) {
      before = {
        session: state.session,
        seenAt: now,
        flag: newSession ? null : before!.flag,
        leftRed: !newSession && before!.leftRed,
        inPit: new Map(state.cars.map((car) => [car.number, car.inPit])),
        leaders: leadersOf(state.cars),
        rising: new Map(),
        sent: newSession ? new Map() : before!.sent,
        told: newSession ? new Map() : before!.told,
      };
      memory.set(state.seriesId, before);
    }

    // Left unknown, an old red is still reported if the feed turns out to be showing it now.
    const leftOver = state.flag === 'red' && before!.flag === null && now - (state.changedAt ?? now) > RED_CURRENT;
    const flag = (leftOver ? null : state.flag) ?? before!.flag;
    // A current red flag is reported even on a first look, so a restart can't swallow it.
    if (flag === 'red' && before!.flag !== 'red') raise('red', 'Red flag');
    // Green after yellow or red; not the start of a session.
    if (flag === 'green' && (before!.flag === 'yellow' || before!.flag === 'red' || before!.leftRed)) raise('green', 'Green flag');
    before!.flag = flag;
    before!.leftRed = leftOver || (before!.leftRed && flag === null);
    before!.seenAt = now;

    // Pit stops and the lead only mean something while a race is running.
    const racing = state.isRace && (flag === 'green' || flag === 'yellow');

    for (const car of state.cars) {
      if (racing && car.inPit && before!.inPit.get(car.number) === false && pins.has(car.number)) {
        raise('pit', `#${car.number} is in the pits`, car.number);
      }
      before!.inPit.set(car.number, car.inPit);
    }

    for (const [classId, number] of leadersOf(state.cars)) {
      const held = before!.leaders.get(classId);
      const rising = before!.rising.get(classId);
      const settled = rising?.number === number && now - rising.since >= LEAD_HOLD && state.asOf > rising.asOf;
      // A change that had held when racing stopped is still reported: it may be the finish.
      if (number === held || (!racing && !settled)) {
        before!.leaders.set(classId, number);
        before!.rising.delete(classId);
        continue;
      }
      if (rising?.number !== number) {
        before!.rising.set(classId, { number, since: now, asOf: state.asOf });
      } else if (settled) {
        const lead = classId ? `the ${classId} lead` : 'the lead';
        const car = pins.has(number) ? number : held && pins.has(held) ? held : null;
        if (car) {
          const text = `#${car} ${car === number ? 'took' : 'lost'} ${lead}`;
          const told = before!.told.get(classId);
          const recent = now - (before!.sent.get(`lead/${car}`) ?? -Infinity) < LEAD_REPEAT;
          // What was last said is true again: nothing new.
          const known = told?.text === text && now - told.at < LEAD_REPEAT;
          if (!known) {
            // Not yet recorded as the leader, so it is looked at again while it holds.
            if (recent && racing && now - rising.since < LEAD_AGAIN) continue;
            raise('lead', text, car);
            before!.told.set(classId, { text, at: now });
          }
        }
        before!.leaders.set(classId, number);
        before!.rising.delete(classId);
      }
    }
    return alerts;
  };
}
