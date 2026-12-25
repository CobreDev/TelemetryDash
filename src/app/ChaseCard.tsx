import type { ChaseView } from '../cards/chase.model';
import { api } from './api';
import { CarNumber } from './CarNumber';
import { GapBar } from './DriverCell';
import { useSeriesApi } from './useApi';
import { usePositionChanges } from './usePositionChanges';
import { useOnce } from './useOnce';

/** Chase standings entering the race and as they run. Hidden for races without Chase data. */
export function ChaseCard({ seriesId }: { seriesId: string }) {
  const { data: view } = useSeriesApi(api.chase, seriesId);
  return view ? <ChasePanel view={view} /> : null;
}

/** Off-week: standings after the last race. Hidden for series without Chase data. */
export function ChaseStandingsCard({ seriesId }: { seriesId: string }) {
  const { data: view, failed } = useOnce(api.chaseStandings, seriesId);
  if (failed) return null;
  // Hold the card's place while loading so the other two cards don't shift when it arrives.
  if (!view) {
    return (
      <section className="panel chase-card is-pending" aria-busy>
        <div className="panel-head">
          <h2>Chase standings</h2>
        </div>
      </section>
    );
  }
  return <ChasePanel view={view} />;
}

function ChasePanel({ view }: { view: ChaseView }) {
  const lead = Math.max(...view.rows.map((r) => Number(r.points)));
  const trail = lead - Math.min(...view.rows.map((r) => Number(r.points)));
  const moved = usePositionChanges(view.mode === 'live' ? view.rows.map((r) => [r.carNumber || r.lastName, r.rank] as const) : [], view.title);
  return (
    <section className="panel chase-card">
      <div className="panel-head">
        <h2>{view.title}</h2>
      </div>
      <div className="table-scroll">
        <table className="dash-table tower chase-table">
          <thead>
            <tr>
              <th className="shrink tower-pos">{view.columns.rank}</th>
              <th className="shrink" title={view.hints.change}>{view.columns.change}</th>
              <th className="shrink">{view.columns.car}</th>
              <th className="left">{view.columns.name}</th>
              {/* Live, the running position is in Running order; off-week this is the last race's finish. */}
              {view.mode !== 'live' && <th className="shrink" title={view.hints.running}>{view.columns.running}</th>}
              <th className="shrink" title={view.hints.points}>{view.columns.points}</th>
              <th className="shrink" title={view.hints.gap}>{view.columns.gap}</th>
              <th className="shrink" title={view.hints.gain}>{view.columns.gain}</th>
            </tr>
          </thead>
          <tbody>
            {view.rows.map((r) => (
              <tr key={r.carNumber || r.lastName} className={moved.has(r.carNumber || r.lastName) ? 'is-moved' : undefined}>
                <td className="num tower-pos">{r.rank}</td>
                <td className={`num change-${r.changeDir}`} title={`P${r.rankBefore} ${view.mode === 'live' ? 'entering this race' : 'before the last race'}`}>
                  {r.change}
                </td>
                <td className="car">
                  <CarNumber number={r.carNumber} badge={r.carBadge} />
                </td>
                <td className="left tower-name">
                  <span className="tower-last">{r.lastName}</span>
                  <GapBar gap={lead - Number(r.points)} max={trail} />
                </td>
                {view.mode !== 'live' && <td className="num muted">{r.running}</td>}
                <td className="num tower-gap" title={`${r.pointsBefore} ${view.mode === 'live' ? 'entering this race' : 'before the last race'}`}>
                  {r.points}
                </td>
                <td className="num muted" title={r.gapAhead === '–' ? undefined : `${r.gapAhead} to the driver ahead`}>
                  {r.gap}
                </td>
                <td className="num chase-gain">{r.earned}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="dash-notes">
        {view.notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
        <li>Bars show the gap to the leader.</li>
      </ul>
    </section>
  );
}
