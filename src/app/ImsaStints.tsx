// A car's neighbours in class, and its stops and stints.
import { useEffect, useState, type CSSProperties } from 'react';
import { SAME_SESSION, type ImsaBattle, type ImsaCarHistory, type ImsaLiveCar } from '../data/imsa/types';
import { api } from './api';
import { CarNumber, classStyle } from './ImsaLive';
import { driverColor, liveTimeline, Timeline } from './ImsaTimeline';
import { load, store } from './storage';
import { classNameOf } from '../series/profiles';

const REFRESH = 30_000;

/** The session a car's history belongs to; `key` is `event|session`. */
export interface HistorySession { key: string; updatedAt: number }

function kept(number: string): ImsaCarHistory | undefined {
  try {
    const saved: unknown = JSON.parse(load(`td.imsa.history.${number}`) ?? 'null');
    return saved && Array.isArray((saved as ImsaCarHistory).history) ? saved as ImsaCarHistory : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A live car's stint history, fetched while its details are open (again when `changed` moves).
 * The last one fetched is kept for when the server can't be reached.
 */
export function useCarHistory(number: string, session: HistorySession | undefined, changed: string) {
  const [history, setHistory] = useState(() => kept(number));
  const key = session?.key;
  useEffect(() => {
    if (!key) return;
    let active = true;
    const refresh = () => api.imsaCarHistory(number).then(
      (next) => {
        if (!active || `${next.event}|${next.session}` !== key) return;
        store(`td.imsa.history.${number}`, JSON.stringify(next));
        setHistory(next);
      },
      () => {},
    );
    void refresh();
    const timer = setInterval(refresh, REFRESH);
    return () => { active = false; clearInterval(timer); };
  }, [number, key, changed]);
  return session && history && `${history.event}|${history.session}` === session.key
    && Math.abs(history.updatedAt - session.updatedAt) < SAME_SESSION ? history : undefined;
}

const clocks = new Map<string, { time: (at: number) => string; name: string }>();

/** Times at the track, with the zone to label them: "5:22 PM" and "ET". */
export function trackClock(zone: string) {
  let clock = clocks.get(zone);
  if (!clock) {
    const time = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' });
    const name = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'shortGeneric' })
      .formatToParts(Date.now()).find((part) => part.type === 'timeZoneName')!.value;
    clock = { time: (at: number) => time.format(at), name };
    clocks.set(zone, clock);
  }
  return clock;
}

/**
 * The one line saying how old a car page's timing is. The headings under it don't repeat it.
 * `when` is the data's age ("3m ago").
 */
export function CarStatus({ state, when }: { state: 'live' | 'stale' | 'finished'; when: string }) {
  const label = { live: 'Live', stale: 'Out of date', finished: 'Final' }[state];
  return <div className="flag-band imsa-car-status" data-flag={state === 'stale' ? 'stale' : state === 'finished' ? 'checkered' : 'none'}>
    <strong role="status">{label}</strong>
    <span>Updated {when}</span>
  </div>;
}

export function ClassBattle({ car }: { car: ImsaLiveCar }) {
  if (!car.battle) return null;
  const slot = (label: string, rival: ImsaBattle | null, none: string) => <li>
    <span className="imsa-battle-label">{label}</span>
    {rival ? <>
      <span className="imsa-battle-who">
        <CarNumber number={rival.number} classId={car.classId} />
        <span>{rival.driver}{rival.inPit && <span className="tag">In pit</span>}</span>
      </span>
      <strong>{rival.text}</strong>
    </> : <span className="secondary">{none}</span>}
  </li>;
  return <section aria-label="Class battle">
    <h2>Class battle</h2>
    <ol className="imsa-battle" style={classStyle(car.classId)}>
      {slot('Ahead', car.battle.ahead, car.classPosition === 1 ? 'Leads the class' : 'Not known')}
      <li className="imsa-battle-self">
        <span className="imsa-battle-label">This car</span>
        <span className="imsa-battle-who">
          <CarNumber number={car.number} classId={car.classId} />
          <span>{car.driver}{car.inPit && <span className="tag">In pit</span>}</span>
        </span>
        {car.classPosition !== null && <strong>P{car.classPosition} in {classNameOf(car.classId)}</strong>}
      </li>
      {slot('Behind', car.battle.behind, car.battle.behindUnknown ? 'Not known' : 'No car behind')}
    </ol>
  </section>;
}

export function Stints({ car, stale = false, session, zone = 'America/New_York' }: {
  car: ImsaLiveCar; stale?: boolean; session?: HistorySession; zone?: string;
}) {
  const pit = car.pit;
  const fetched = useCarHistory(car.number, session, `${pit?.stops} ${car.inPit} ${car.driver}`);
  if (!pit) return null;
  const clock = trackClock(zone);
  // Older servers, and recorded races, send the history with the car.
  const history = pit.history.length ? pit.history : fetched?.history ?? [];
  const asOf = !pit.history.length && fetched && session && session.updatedAt - fetched.updatedAt > 60_000 ? fetched.updatedAt : null;
  const partial = !pit.stint.startSeen && pit.stint.seconds !== null || pit.inCar?.startSeen === false && pit.inCar.seconds !== null;
  const timeline = history.length ? liveTimeline(history, clock.time) : undefined;
  return <section aria-label="Pit stops and stints">
    <h2>Stints</h2>
    <dl className="imsa-figures">
      <div><dt>This stint</dt><dd>{pit.stint.text}</dd></div>
      <div><dt>In car</dt><dd>{pit.inCar ? `${pit.inCar.text}${pit.inCar.driver ? ` · ${pit.inCar.driver}` : ''}` : 'Not confirmed'}</dd></div>
      <div><dt>Driver changes seen</dt><dd>{pit.driverChangesComplete ? pit.driverChanges : pit.driverChanges ? `At least ${pit.driverChanges}` : 'Not known'}</dd></div>
      {pit.nextStop && <div><dt>Next stop (estimate)</dt><dd>{stale
        // A countdown from an old update would be wrong, so give the clock time.
        ? `around ${clock.time(pit.nextStop.estimatedAt)} ${clock.name}, from the last update`
        : `${pit.nextStop.text} · around ${clock.time(pit.nextStop.estimatedAt)} ${clock.name}`}</dd></div>}
    </dl>
    {pit.nextStop && <p className="imsa-footnote secondary">From this car’s last {pit.nextStop.basedOnStints} stints.</p>}
    {partial && <p className="imsa-footnote secondary">“+” means at least that long. The start wasn’t seen.</p>}
    {timeline && <Timeline {...timeline} to={timeline.to && `${timeline.to} ${clock.name}`} classId={car.classId} running={stale || asOf !== null ? 'at last update' : 'now'} />}
    {timeline && <table className="imsa-timing imsa-report">
      <caption>Stint history{asOf !== null && ` as of ${clock.time(asOf)} ${clock.name}`}</caption>
      <thead><tr><th scope="col">Stint</th><th scope="col">Driver</th><th scope="col">Started ({clock.name})</th><th scope="col">Length</th></tr></thead>
      <tbody>{[...history].reverse().map((s) => <tr key={s.number} style={{ '--driver': driverColor(s.driver, timeline.drivers) } as CSSProperties}>
        <td>{s.number}</td>
        <th scope="row">{s.driver ?? 'Driver not named'}</th>
        <td>{s.startedAt === null ? 'Not seen' : clock.time(s.startedAt)}</td>
        <td>{s.text}{s.current && s.seconds !== null && (stale || asOf !== null ? ' · running at last update' : ' so far')}</td>
      </tr>)}</tbody>
    </table>}
    {pit.missedStints > 0 && <p className="imsa-footnote secondary">{pit.missedStints} earlier {pit.missedStints === 1 ? 'stint was' : 'stints were'} not seen.</p>}
  </section>;
}
