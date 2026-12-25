import type { PitRoadView } from '../cards/tabs.model';
import { strategy } from '../tokens/tokens';
import { api } from './api';
import { CarCell, NameCell, rowClass } from './DriverCell';
import { DataError } from './NoLive';
import { useSeriesApi } from './useApi';

/** The Strategy tab's stint colors, by the server's name for the stop. */
const KIND_COLOR: Record<string, string> = { '4 tires': strategy.fourTire, '2 tires': strategy.twoTire, 'Fuel only': strategy.fuelOnly };

function AverageTable({ title, rows }: { title: string; rows: PitRoadView['fourTire'] }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>{title}</h2>
      </div>
      {rows.length === 0 ? (
        <p className="muted">No stops of this kind yet.</p>
      ) : (
        <table className="dash-table tower">
          <thead>
            <tr>
              <th className="shrink tower-pos">Pos</th>
              <th className="shrink">Car</th>
              <th className="left">Driver</th>
              <th className="shrink">Avg</th>
              <th className="shrink">Best</th>
              <th className="shrink">Stops</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.carNumber} className={[rowClass(r), r.rank === 1 && 'is-leader'].filter(Boolean).join(' ') || undefined}>
                <td className="num tower-pos">{r.rank}</td>
                <CarCell who={r} />
                <NameCell who={r} short />
                <td className="num tower-gap">{r.average}</td>
                <td className="num">{r.best}</td>
                <td className="num">{r.stops}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** Cars on pit road right now, most positions gained in the pits first. Live races only. */
function OnPitRoad({ rows }: { rows: PitRoadView['onPitRoad'] }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Live pit stops</h2>
      </div>
      {rows === null ? (
        <p className="muted">Shown during a live race.</p>
      ) : rows.length === 0 ? (
        <p className="muted">No one on pit road.</p>
      ) : (
        <div className="table-scroll scroll-y is-tall">
          <table className="dash-table tower">
            <thead>
              <tr>
                <th className="shrink tower-pos" title="Running position now">Pos</th>
                <th className="shrink">Car</th>
                <th className="left">Driver</th>
                <th className="shrink" title="Running position entering pit road">In</th>
                <th className="shrink" title="Positions gained or lost on pit road">±</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.carNumber} className={rowClass(r)}>
                  <td className="num tower-pos">{r.now}</td>
                  <CarCell who={r} />
                  <NameCell who={r} />
                  <td className="num muted">{r.entered}</td>
                  <td className={`num tower-gap change-${r.gainedDir}`}>{r.gained}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function PitRoadTab({ seriesId }: { seriesId: string }) {
  const { data, error } = useSeriesApi(api.pitRoad, seriesId);
  if (error) return <DataError error={error} seriesId={seriesId} />;
  if (!data) return null;
  return (
    <div className="tab-grid is-wide">
      <section className="panel">
        <div className="panel-head">
          <h2>Latest stops</h2>
        </div>
        {/* Every stop so far, newest first; the panel stays the same height and scrolls. */}
        <div className="table-scroll scroll-y is-tall">
          <table className="dash-table tower">
            <thead>
              <tr>
                <th className="shrink">Lap</th>
                <th className="shrink">Car</th>
                <th className="left">Driver</th>
                <th className="shrink">Service</th>
                <th className="shrink" title="Time stopped in the box">Box</th>
                <th className="shrink" title="Pit road entry to exit">Lane</th>
                <th className="shrink" title="Positions gained or lost">±</th>
              </tr>
            </thead>
            <tbody>
              {data.latest.map((r, i) => (
                <tr key={i} className={rowClass(r)}>
                  <td className="num">
                    <span className={`flag-dot flag-${r.flag}`} title={r.flag === 'green' ? 'Under green' : 'Under caution'} />
                    {r.lap}
                  </td>
                  <CarCell who={r} />
                  <NameCell who={r} />
                  <td className="nowrap"><i className="legend-swatch" style={{ background: KIND_COLOR[r.kind] }} aria-hidden />{r.kind}</td>
                  <td className="num tower-gap">{r.box}</td>
                  <td className="num">{r.lane}</td>
                  <td className={`num change-${r.gainedDir}`}>{r.gained}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <OnPitRoad rows={data.onPitRoad} />
      <AverageTable title="Four-tire averages" rows={data.fourTire} />
      <AverageTable title="Two-tire averages" rows={data.twoTire} />
      <ul className="dash-notes span-2">
        {data.notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </div>
  );
}
