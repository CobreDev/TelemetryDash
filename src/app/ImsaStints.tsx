// A car's neighbours in class, and its stops and stints.
import type { ImsaBattle, ImsaLiveCar } from '../data/imsa/types';

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

export function ClassBattle({ car }: { car: ImsaLiveCar }) {
  if (!car.battle) return null;
  const line = (label: string, rival: ImsaBattle | null, none: string) => <div>
    <dt>{label}</dt>
    <dd>{rival ? <><strong>{rival.text}</strong> · #{rival.number}{rival.driver && ` ${rival.driver}`}{rival.inPit && ' · In pit'}</> : none}</dd>
  </div>;
  return <section aria-label="Class battle">
    <h2>Class battle</h2>
    <dl className="imsa-battle">
      {line('Ahead', car.battle.ahead, 'Leads the class')}
      {line('Behind', car.battle.behind, 'No car behind')}
    </dl>
  </section>;
}

export function Stints({ car }: { car: ImsaLiveCar }) {
  const pit = car.pit;
  if (!pit) return null;
  const partial = !pit.stint.startSeen && pit.stint.seconds !== null || pit.inCar?.startSeen === false && pit.inCar.seconds !== null;
  return <section aria-label="Pit stops and stints">
    <h2>Stints</h2>
    <dl className="imsa-battle">
      <div><dt>Pit stops</dt><dd>{pit.stops}</dd></div>
      <div><dt>This stint</dt><dd>{pit.stint.text}</dd></div>
      <div><dt>Driver in car</dt><dd>{pit.inCar ? `${pit.inCar.text}${pit.inCar.driver ? ` · ${pit.inCar.driver}` : ''}` : 'Driver not reported'}</dd></div>
      <div><dt>Driver changes seen</dt><dd>{pit.driverChangesComplete ? pit.driverChanges : `At least ${pit.driverChanges}`}</dd></div>
      {pit.nextStop && <div><dt>Next stop (estimate)</dt><dd>{pit.nextStop.text} · around {clock.format(pit.nextStop.estimatedAt)}</dd></div>}
    </dl>
    {partial && <p className="imsa-footnote secondary">“+” means at least that long: the server didn’t see it start.</p>}
    {pit.history.length > 0 && <table className="imsa-timing imsa-report">
      <caption>Stint history</caption>
      <thead><tr><th scope="col">Stint</th><th scope="col">Driver</th><th scope="col">Started</th><th scope="col">Length</th></tr></thead>
      <tbody>{[...pit.history].reverse().map((s) => <tr key={s.number}>
        <td>{s.number}</td>
        <th scope="row">{s.driver ?? 'Not reported'}</th>
        <td>{s.startedAt === null ? 'Not seen' : clock.format(s.startedAt)}</td>
        <td>{s.text}{s.current && s.seconds !== null && ' so far'}</td>
      </tr>)}</tbody>
    </table>}
    {pit.missedStints > 0 && <p className="imsa-footnote secondary">{pit.missedStints} earlier {pit.missedStints === 1 ? 'stint was' : 'stints were'} not seen.</p>}
  </section>;
}
