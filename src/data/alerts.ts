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
  seriesId: string;
  /** Changes with the session. */
  session: string;
  isRace: boolean;
  /** Null when it isn't known, which keeps the last known flag. */
  flag: AlertFlag | null;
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
const REPEAT = 90_000;
/** A new class leader has to hold this long: timing lines reorder cars for a few seconds. */
export const LEAD_HOLD = 20_000;

interface Memory {
  session: string;
  seenAt: number;
  flag: AlertFlag | null;
  inPit: Map<string, boolean>;
  leaders: Map<string, string>;
  rising: Map<string, { number: string; since: number }>;
  sent: Map<string, number>;
}

const leadersOf = (cars: AlertCar[]) =>
  new Map(cars.filter((car) => car.classPosition === 1).map((car) => [car.classId, car.number]));

/** Keeps the last look at each series. `pins` are the car numbers to report on. */
export function alertDetector() {
  const memory = new Map<string, Memory>();

  return function look(state: AlertState, pins: ReadonlySet<string>, now: number): Alert[] {
    const before = memory.get(state.seriesId);
    // A new session, or a long gap: note how things are without reporting it.
    if (!before || before.session !== state.session || now - before.seenAt > LOOK_GAP) {
      memory.set(state.seriesId, {
        session: state.session,
        seenAt: now,
        flag: state.flag,
        inPit: new Map(state.cars.map((car) => [car.number, car.inPit])),
        leaders: leadersOf(state.cars),
        rising: new Map(),
        sent: new Map(),
      });
      return [];
    }

    const alerts: Alert[] = [];
    const raise = (kind: AlertKind, text: string, car?: string) => {
      const key = `${kind}/${car ?? ''}/${text}`;
      if (now - (before.sent.get(key) ?? -Infinity) < REPEAT) return;
      before.sent.set(key, now);
      alerts.push({ seriesId: state.seriesId, kind, text, ...(car && { car }) });
    };

    const flag = state.flag ?? before.flag;
    if (flag !== before.flag && before.flag) {
      if (flag === 'red') raise('red', 'Red flag');
      // Green after yellow or red; not the start of a session.
      if (flag === 'green' && before.flag !== 'checkered') raise('green', 'Green flag');
    }
    before.flag = flag;
    before.seenAt = now;

    // Pit stops and the lead only mean something while a race is running.
    const racing = state.isRace && (flag === 'green' || flag === 'yellow');

    for (const car of state.cars) {
      if (racing && car.inPit && before.inPit.get(car.number) === false && pins.has(car.number)) {
        raise('pit', `#${car.number} is in the pits`, car.number);
      }
      before.inPit.set(car.number, car.inPit);
    }

    for (const [classId, number] of leadersOf(state.cars)) {
      const held = before.leaders.get(classId);
      if (number === held || !racing) {
        before.leaders.set(classId, number);
        before.rising.delete(classId);
        continue;
      }
      const rising = before.rising.get(classId);
      if (rising?.number !== number) {
        before.rising.set(classId, { number, since: now });
      } else if (now - rising.since >= LEAD_HOLD) {
        const lead = classId ? `the ${classId} lead` : 'the lead';
        if (pins.has(number)) raise('lead', `#${number} took ${lead}`, number);
        else if (held && pins.has(held)) raise('lead', `#${held} lost ${lead}`, held);
        before.leaders.set(classId, number);
        before.rising.delete(classId);
      }
    }
    return alerts;
  };
}
