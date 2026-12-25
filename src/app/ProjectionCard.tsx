import { api } from './api';
import { CarCell, NameCell, rowClass } from './DriverCell';
import { useSeriesApi } from './useApi';

/** The projected finish, late in a race it can be estimated for. Hidden the rest of the time. */
export function ProjectionCard({ seriesId }: { seriesId: string }) {
  const { data } = useSeriesApi(api.projection, seriesId);
  // Timing that has stopped moving can't say how the race will end.
  if (!data?.rows.length || data.session.state !== 'live') return null;
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Projected finish</h2>
        <span className="panel-meta">Estimate</span>
      </div>
      <div className="table-scroll scroll-y is-short" tabIndex={0} role="region" aria-label="Projected finish, an estimate">
        <table className="dash-table tower">
          <thead>
            <tr>
              <th className="shrink tower-pos" title="Projected finish">Pos</th>
              <th className="shrink">Car</th>
              <th className="left">Driver</th>
              <th className="shrink" title="Running position">Now</th>
              <th className="shrink" title="Positions from now to the projected finish">±</th>
              <th className="shrink" title="Where about 4 in 5 cars with this projection finish">Likely</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.carNumber} className={rowClass(r)}>
                <td className="num tower-pos">{r.projected}</td>
                <CarCell who={r} />
                <NameCell who={r} short />
                <td className="num">{r.position}</td>
                <td className={`num change-${r.changeDir}`}>{r.change}</td>
                <td className="num">{r.range}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="dash-notes">
        {data.notes.map((n) => <li key={n}>{n}</li>)}
      </ul>
    </section>
  );
}
