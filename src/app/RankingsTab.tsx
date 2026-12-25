import type { CrewRow, RankingsView, RestartRow } from '../cards/rankings.model';
import { api, ApiError } from './api';
import { CarCell, NameCell, rowClass } from './DriverCell';
import { DataError } from './NoLive';
import { useSeriesApi } from './useApi';

const tableClass = (r: RestartRow | CrewRow) => [rowClass(r), r.rank === 1 && 'is-leader', r.rank === null && 'is-excluded'].filter(Boolean).join(' ') || undefined;

function Notes({ notes }: { notes: string[] }) {
  return (
    <ul className="dash-notes">
      {notes.map((n) => (
        <li key={n}>{n}</li>
      ))}
    </ul>
  );
}

function Restarts({ view }: { view: RankingsView['restarts'] }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Restart rankings</h2>
        {view.laps.length > 0 && <span className="card-sub">Restarts on lap {view.laps.join(', ')}</span>}
      </div>
      {view.rows.length === 0 ? (
        <p className="muted">No restarts yet.</p>
      ) : (
        <div className="table-scroll scroll-y is-tall">
          <table className="dash-table tower">
            <thead>
              <tr>
                <th className="shrink tower-pos">Pos</th>
                <th className="shrink">Car</th>
                <th className="left">Driver</th>
                <th className="shrink" title="Average positions gained per restart">Avg ±</th>
                <th className="shrink" title="Positions gained on all restarts">Total</th>
                <th className="shrink" title="Restarts counted">Restarts</th>
                <th className="shrink" title="Average position lining up">From</th>
              </tr>
            </thead>
            <tbody>
              {view.rows.map((r) => (
                <tr key={r.carNumber} className={tableClass(r)}>
                  <td className="num tower-pos">{r.rank ?? '–'}</td>
                  <CarCell who={r} />
                  <NameCell who={r} />
                  <td className={`num tower-gap change-${r.averageDir}`}>{r.average}</td>
                  <td className="num">{r.total}</td>
                  <td className="num">{r.restarts}</td>
                  <td className="num">{r.spot}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Notes notes={view.notes} />
    </section>
  );
}

function Crews({ view }: { view: RankingsView['crews'] }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Pit crew rankings</h2>
      </div>
      {view.rows.length === 0 ? (
        <p className="muted">No four-tire stops yet.</p>
      ) : (
        <div className="table-scroll scroll-y is-tall">
          <table className="dash-table tower">
            <thead>
              <tr>
                <th className="shrink tower-pos">Pos</th>
                <th className="shrink">Car</th>
                <th className="left">Driver</th>
                <th className="shrink" title="Average time in the box, four tires">Avg</th>
                <th className="shrink">Best</th>
                <th className="shrink">Stops</th>
                <th className="shrink" title="Positions gained or lost on pit road under caution">±</th>
              </tr>
            </thead>
            <tbody>
              {view.rows.map((r) => (
                <tr key={r.carNumber} className={tableClass(r)}>
                  <td className="num tower-pos">{r.rank ?? '–'}</td>
                  <CarCell who={r} />
                  <NameCell who={r} />
                  <td className="num tower-gap">{r.average}</td>
                  <td className="num">{r.best}</td>
                  <td className="num">{r.stops}</td>
                  <td className={`num change-${r.gainedDir}`}>{r.gained}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Notes notes={view.notes} />
    </section>
  );
}

export function RankingsTab({ seriesId }: { seriesId: string }) {
  const { data, error } = useSeriesApi(api.rankings, seriesId);
  // Practice and qualifying have no restarts or stops to rank; timing is fine.
  if (error instanceof ApiError && (error.body as { error?: string } | null)?.error === 'not a race') return <p className="muted">Rankings are for races only.</p>;
  if (error) return <DataError error={error} seriesId={seriesId} />;
  if (!data) return null;
  return (
    <div className="tab-grid is-wide">
      <Restarts view={data.restarts} />
      <Crews view={data.crews} />
    </div>
  );
}
