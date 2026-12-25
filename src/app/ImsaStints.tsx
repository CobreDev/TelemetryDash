// A car's neighbours in class, and its stops and stints.
import { useEffect, useState } from 'react';
import type { ImsaBattle, ImsaCarHistory, ImsaLiveCar } from '../data/imsa/types';
import { api } from './api';
import { CarNumber, classNameOf, classStyle } from './ImsaLive';
import { liveTimeline, Timeline } from './ImsaTimeline';
import { load, store } from './storage';

/** Longer than any race: a kept history further from the table than this is another year's. */
const SAME_SESSION = 36 * 3600_000;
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

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

export function ClassBattle({ car, stale = false }: { car: ImsaLiveCar; stale?: boolean }) {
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
    <h2>{stale ? 'Class battle at last update' : 'Class battle'}</h2>
    <ol className="imsa-battle" style={classStyle(car.classId)}>
      {slot('Ahead', car.battle.ahead, 'Leads the class')}
      <li className="imsa-battle-self">
        <span className="imsa-battle-label">This car</span>
        <span className="imsa-battle-who">
          <CarNumber number={car.number} classId={car.classId} />
          <span>{car.driver}{car.inPit && <span className="tag">In pit</span>}</span>
        </span>
        {car.classPosition !== null && <strong>P{car.classPosition} in {classNameOf(car.classId)}</strong>}
      </li>
      {slot('Behind', car.battle.behind, 'No car behind')}
    </ol>
  </section>;
}

export function Stints({ car, stale = false, session }: { car: ImsaLiveCar; stale?: boolean; session?: HistorySession }) {
  const pit = car.pit;
  const fetched = useCarHistory(car.number, session, `${pit?.stops} ${car.inPit} ${car.driver}`);
  if (!pit) return null;
  // Older servers, and recorded races, send the history with the car.
  const history = pit.history.length ? pit.history : fetched?.history ?? [];
  const asOf = !pit.history.length && fetched && session && session.updatedAt - fetched.updatedAt > 60_000 ? fetched.updatedAt : null;
  const partial = !pit.stint.startSeen && pit.stint.seconds !== null || pit.inCar?.startSeen === false && pit.inCar.seconds !== null;
  return <section aria-label="Pit stops and stints">
    <h2>{stale ? 'Stints at last update' : 'Stints'}</h2>
    <dl className="imsa-figures">
      <div><dt>Pit stops</dt><dd>{pit.stops}</dd></div>
      <div><dt>This stint</dt><dd>{pit.stint.text}</dd></div>
      <div><dt>Driver in car</dt><dd>{pit.inCar ? `${pit.inCar.text}${pit.inCar.driver ? ` · ${pit.inCar.driver}` : ''}` : 'Not confirmed'}</dd></div>
      <div><dt>Driver changes seen</dt><dd>{pit.driverChangesComplete ? pit.driverChanges : pit.driverChanges ? `At least ${pit.driverChanges}` : 'Not known'}</dd></div>
      {pit.nextStop && <div><dt>Next stop (estimate)</dt><dd>{stale
        // A countdown from an old update would be wrong, so give the clock time.
        ? `around ${clock.format(pit.nextStop.estimatedAt)}, from the last update`
        : `${pit.nextStop.text} · around ${clock.format(pit.nextStop.estimatedAt)}`}</dd></div>}
    </dl>
    {partial && <p className="imsa-footnote secondary">“+” means at least that long: the server didn’t see it start.</p>}
    {history.length > 0 && <Timeline {...liveTimeline(history, clock.format)} classId={car.classId} running={stale || asOf !== null ? 'at last update' : 'now'} />}
    {history.length > 0 && <table className="imsa-timing imsa-report">
      <caption>Stint history{asOf !== null && ` as of ${clock.format(asOf)}`}</caption>
      <thead><tr><th scope="col">Stint</th><th scope="col">Driver</th><th scope="col">Started</th><th scope="col">Length</th></tr></thead>
      <tbody>{[...history].reverse().map((s) => <tr key={s.number}>
        <td>{s.number}</td>
        <th scope="row">{s.driver ?? 'Not reported'}</th>
        <td>{s.startedAt === null ? 'Not seen' : clock.format(s.startedAt)}</td>
        <td>{s.text}{s.current && s.seconds !== null && (stale || asOf !== null ? ' · running at last update' : ' so far')}</td>
      </tr>)}</tbody>
    </table>}
    {pit.missedStints > 0 && <p className="imsa-footnote secondary">{pit.missedStints} earlier {pit.missedStints === 1 ? 'stint was' : 'stints were'} not seen.</p>}
  </section>;
}
