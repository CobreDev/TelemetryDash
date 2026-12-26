import type { PaceRankingsCard as Model } from '../cards/paceRankings.model';
import { CarNumber } from './CarNumber';
import { TopSpeedCard } from './TopSpeedCard';
import { DriverName, GapBar } from './DriverCell';

export function PaceView({ card }: { card: Model }) {
  // Bars are scaled to the slowest ranked car.
  const slowest = Math.max(0, ...card.rows.filter((r) => !r.excluded).map((r) => parseFloat(r.gapPercent) || 0));
  return (
    <div className="pace-view">
      <section className="panel">
        <div className="panel-head">
          <h2>Pace rankings</h2>
        </div>
        <table className="dash-table tower">
          <thead>
            <tr>
              <th className="shrink tower-pos" title="Position">
                {card.columns.pos}
              </th>
              <th className="shrink">{card.columns.car}</th>
              <th className="left">{card.columns.name}</th>
              <th className="shrink">{card.columns.score}</th>
              <th className="shrink">{card.columns.gap}</th>
            </tr>
          </thead>
          <tbody>
            {card.rows.map((r) => (
              <tr
                key={r.carNumber}
                className={[r.isLeader && 'is-leader', r.excluded && 'is-excluded', r.highlight && 'is-highlight'].filter(Boolean).join(' ') || undefined}
                title={r.excluded ? `Not ranked: ${r.excluded}` : undefined}
              >
                <td className="num tower-pos">{r.rank ?? '\u2013'}</td>
                <td className="car">
                  <CarNumber number={r.carNumber} badge={r.carBadge} />
                </td>
                <td className="left tower-name">
                  <DriverName first={r.firstName} last={r.lastName} markers={r.markers} />
                </td>
                <td className="num tower-gap">{r.score}</td>
                <td className={`num pace-gap${r.isLeader ? ' good' : ''}`}>
                  {r.gapPercent}
                  {!r.excluded && <GapBar gap={parseFloat(r.gapPercent) || 0} max={slowest} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="dash-notes">
          {card.footer.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </section>
      <TopSpeedCard seriesId={card.seriesId} />
    </div>
  );
}
