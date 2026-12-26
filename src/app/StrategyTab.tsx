import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { Stint } from '../data/nascar/stops';
import { strategy } from '../tokens/tokens';
import { api } from './api';
import { CautionCard } from './CautionCard';
import { CarCell, NameCell, rowClass } from './DriverCell';
import { DataError } from './NoLive';
import { useSeriesApi } from './useApi';

const STINT_COLOR: Record<Stint['start'], string> = {
  start: strategy.start,
  four: strategy.fourTire,
  two: strategy.twoTire,
  fuel: strategy.fuelOnly,
};
const STINT_LABEL: Record<Stint['start'], string> = { start: 'Start', four: '4 tires', two: '2 tires', fuel: 'Fuel only' };

function StintBar({ stints, totalLaps, stageEnds }: { stints: Stint[]; totalLaps: number; stageEnds: number[] }) {
  const pct = (lap: number) => `${(lap / totalLaps) * 100}%`;
  return (
    <div className="stint-bar">
      {stints.map((s) => (
        <span
          key={s.fromLap}
          className={`stint is-${s.start}`}
          style={{ left: pct(s.fromLap - 1), width: `calc(${pct(s.toLap - s.fromLap + 1)} - 2px)`, background: STINT_COLOR[s.start] }}
          title={`Laps ${s.fromLap}–${s.toLap} (${s.toLap - s.fromLap + 1}) · ${s.start === 'start' ? 'from the start' : `after ${STINT_LABEL[s.start].toLowerCase()}`}`}
        >
          <b>{s.toLap - s.fromLap + 1}</b>
        </span>
      ))}
      {stageEnds.map((lap) => (
        <span key={lap} className="stint-notch" style={{ left: pct(lap) }} title={`Stage end, lap ${lap}`} />
      ))}
    </div>
  );
}

/**
 * One red line at the current lap down the whole stint column, placed from the bars' measured
 * position (so it follows resizes and name wrapping). Null once the race is over.
 */
function useNowLine(tableRef: RefObject<HTMLTableElement | null>, atLap: number, totalLaps: number, deps: unknown[]) {
  const [line, setLine] = useState<{ left: number; top: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const table = tableRef.current;
    const box = table?.parentElement;
    if (!table || !box || atLap <= 0 || atLap >= totalLaps) return setLine(null);
    const measure = () => {
      const bars = table.querySelectorAll<HTMLElement>('.stint-bar');
      const first = bars[0];
      const last = bars[bars.length - 1];
      if (!first || !last) return setLine(null);
      const o = box.getBoundingClientRect();
      const a = first.getBoundingClientRect();
      const b = last.getBoundingClientRect();
      setLine({ left: a.left - o.left + box.scrollLeft + (a.width * atLap) / totalLaps, top: a.top - o.top - 6, height: b.bottom - a.top + 12 });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(table);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atLap, totalLaps, ...deps]);
  return line;
}

export function StrategyTab({ seriesId }: { seriesId: string }) {
  const { data, error } = useSeriesApi(api.strategy, seriesId);
  const tableRef = useRef<HTMLTableElement>(null);
  const now = useNowLine(tableRef, data?.atLap ?? 0, data?.totalLaps ?? 0, [data]);
  if (error) return <DataError error={error} seriesId={seriesId} />;
  if (!data) return null;
  return (
    <div className="overview-view">
      <div className="overview-main">
        <CautionCard seriesId={seriesId} />
        <section className="panel">
          <div className="panel-head">
            <h2>Strategy</h2>
            <div className="legend" aria-label="Stint colors">
              {(Object.keys(STINT_LABEL) as Stint['start'][]).map((k) => (
                <span key={k}>
                  <i style={{ background: STINT_COLOR[k] }} />
                  {STINT_LABEL[k]}
                </span>
              ))}
            </div>
          </div>
          <div className="table-scroll strategy-scroll">
            {now && <div className="stint-now" style={{ left: now.left, top: now.top, height: now.height }} title={`Lap ${data.atLap}: now`} />}
            <table ref={tableRef} className="dash-table tower strategy-table">
              <thead>
                <tr>
                  <th className="shrink tower-pos">Pos</th>
                  <th className="shrink">Car</th>
                  <th className="left fit">Driver</th>
                  <th className="left stint-head">
                    Stints · lap {data.atLap} of {data.totalLaps}
                  </th>
                  <th className="shrink">Stops</th>
                  <th className="shrink" title="Total time on pit road">Lane</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.carNumber} className={rowClass(r)}>
                    <td className="num tower-pos">{r.position}</td>
                    <CarCell who={r} />
                    <NameCell who={r} />
                    <td className="stint-cell">
                      <StintBar stints={r.stints} totalLaps={data.totalLaps} stageEnds={data.stageEnds} />
                    </td>
                    <td className="num">{r.stops}</td>
                    <td className="num">{r.laneTotal}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="dash-notes">
            <li>Numbers on the bars are laps in the stint.</li>
            {data.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
