import { useState } from 'react';
import type { CautionEntry, CautionRow } from '../cards/cautions.model';
import { api } from './api';
import { CarCell, NameCell, rowClass } from './DriverCell';
import { useSeriesApi } from './useApi';

function Cars({ title, rows, afterLabel }: { title: string; rows: CautionRow[]; afterLabel: string }) {
  return (
    <div>
      <h3>{title}</h3>
      <div className="table-scroll scroll-y is-short" tabIndex={0} role="region" aria-label={title}>
        <table className="dash-table tower">
          <thead>
            <tr>
              <th className="shrink">Car</th>
              <th className="left fit">Driver</th>
              <th className="left">Why</th>
              <th className="shrink" title="Position on the last lap before the caution">Before</th>
              <th className="shrink" title={afterLabel === 'Restart' ? 'Position lining up for the restart' : 'Position'}>{afterLabel}</th>
              <th className="shrink" title="Positions gained or lost">±</th>
              <th className="shrink" title="Changed under this caution, or laps on them">Tires</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.carNumber} className={rowClass(r)}>
                <CarCell who={r} />
                <NameCell who={r} />
                <td className="left caution-why">
                  {r.reasons.map((x) => (
                    <div key={x.kind}>{x.text}</div>
                  ))}
                </td>
                <td className="num">{r.before}</td>
                <td className="num tower-gap">{r.after}</td>
                <td className={`num change-${r.changeDir}`}>{r.change}</td>
                <td className="num">{r.tires}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Entry({ caution: c }: { caution: CautionEntry }) {
  return (
    <>
      <p className="card-sub">
        <strong>{c.when}.</strong> {c.cause && `${c.cause.replace(/[.\s]+$/, '')}. `}
        {c.stops.replace(/\.$/, '')}. {c.fuel}
      </p>
      {c.helped.length + c.hurt.length === 0 && <p className="muted">No car clearly gained or lost from it.</p>}
      <div className="caution-cars">
        {c.helped.length > 0 && <Cars title="Helped" rows={c.helped} afterLabel={c.afterLabel} />}
        {c.hurt.length > 0 && <Cars title="Caught out" rows={c.hurt} afterLabel={c.afterLabel} />}
      </div>
    </>
  );
}

/** Who benefits from the latest caution, or an earlier one. Nothing until there's been one. */
export function CautionCard({ seriesId }: { seriesId: string }) {
  const { data } = useSeriesApi(api.cautions, seriesId);
  // The chosen caution's first lap; the latest until one is picked, and again when a new one comes out.
  const [picked, setPicked] = useState<{ lap: number; latest: number }>();
  const latest = data?.cautions[0];
  if (!data || !latest) return null;
  const shown = (picked?.latest === latest.lap && data.cautions.find((c) => c.lap === picked.lap)) || latest;
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Who benefits from this caution</h2>
        {data.cautions.length > 1 && (
          <label className="caution-picker">
            <span className="visually-hidden">Caution</span>
            <select value={shown.lap} onChange={(e) => setPicked({ lap: Number(e.target.value), latest: latest.lap })}>
              {data.cautions.map((c) => (
                <option key={c.lap} value={c.lap}>{c === latest ? `Latest: lap ${c.lap}` : `Lap ${c.lap}`}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      <Entry caution={shown} />
      <ul className="dash-notes">
        {data.notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </section>
  );
}
