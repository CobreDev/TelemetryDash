import { api, isNoLive } from './api';
import { BattlesCard } from './BattlesCard';
import { CarNumber } from './CarNumber';
import { ChaseCard, ChaseStandingsCard } from './ChaseCard';
import { PenaltiesCard } from './PenaltiesCard';
import { ProjectionCard } from './ProjectionCard';
import { RaceControlCard } from './RaceControlCard';
import { nascarPins, usePins } from './pins';
import { DataError } from './NoLive';
import { useSeriesApi } from './useApi';
import { usePositionChanges } from './usePositionChanges';
import { LastRaceMini, ResultsCard, ScheduleCard } from './WeekendCards';
import { QualifyingCard } from './QualifyingCard';
import { WeatherCard } from './WeatherCard';

/**
 * `showNextRace`: a finished race seen from the next day on also gets the Next Race card on top.
 * `final`: the race is over, so the running order is titled Results.
 */
export function OverviewTab({ seriesId, showNextRace, final }: { seriesId: string; showNextRace?: boolean; final?: boolean }) {
  const { data: view, error } = useSeriesApi(api.overview, seriesId);
  const practice = view?.mode === 'practice';
  const moved = usePositionChanges((view?.rows ?? []).map((r) => [r.carNumber, r.position] as const), `${seriesId}|${view?.mode}`);
  // Qualifying for the next race (live, final, or a rulebook lineup); 404 means none yet.
  const { data: qualifying } = useSeriesApi(api.qualifying, seriesId);
  const [pins, togglePin] = usePins(nascarPins(seriesId));

  // Qualifying mode (no race running, qualifying live or done): the schedule, a large
  // Qualifying card, and on the right Chase standings over a slim Last Race.
  if (qualifying && (isNoLive(error) || view?.mode === 'practice')) {
    return (
      <div className="overview-view is-overview is-offweek">
        <div className="overview-main">
          <ScheduleCard seriesId={seriesId} />
          <WeatherCard seriesId={seriesId} />
        </div>
        <QualifyingCard view={qualifying} />
        <div className="offweek-side">
          <ChaseStandingsCard seriesId={seriesId} />
          <LastRaceMini seriesId={seriesId} />
        </div>
      </div>
    );
  }

  // Nothing live for this series: the coming weekend's schedule and last race's results.
  if (isNoLive(error)) {
    return (
      <div className="overview-view is-overview is-offweek">
        <div className="overview-main">
          <ScheduleCard seriesId={seriesId} />
          <WeatherCard seriesId={seriesId} />
        </div>
        <ResultsCard seriesId={seriesId} />
        <div className="offweek-side">
          <ChaseStandingsCard seriesId={seriesId} />
        </div>
      </div>
    );
  }

  return (
    <div className="overview-view is-overview">
      <div className="overview-main">
        {showNextRace && <ScheduleCard seriesId={seriesId} />}
        <section className="panel">
          <div className="panel-head">
            <h2>{view?.mode === 'practice' ? 'Practice timing' : final ? 'Results' : 'Running order'}</h2>
          </div>
          {error != null && <DataError error={error} seriesId={seriesId} />}
          {view && (
            <>
              <div className="table-scroll" tabIndex={0} role="region" aria-label={final ? 'Results' : practice ? 'Practice timing' : 'Running order'}>
                <table className="dash-table tower">
                  <thead>
                    <tr>
                      <th className="shrink pin-cell">
                        <span className="visually-hidden">Pin</span>
                      </th>
                      <th className="shrink tower-pos" title="Position">{view.columns.pos}</th>
                      <th className="shrink">{view.columns.car}</th>
                      <th className="left">{view.columns.name}</th>
                      <th className="shrink">{view.columns.gap}</th>
                      <th className="shrink" title="Gap to the car ahead">{view.columns.interval}</th>
                      <th className="shrink">{view.columns.lastLap}</th>
                      <th className="shrink" title="Laps since last pit stop">{view.columns.pit}</th>
                      {!practice && <th className="shrink" title="Estimate">{view.columns.fuel}</th>}
                      {!practice && <th className="shrink" title="Average lap time over the last 10 laps">{view.columns.avgLap}</th>}
                    </tr>
                  </thead>
                  {/* Pinned cars come first, then everyone else, each in running order. */}
                  {[true, false].map((pinned) => {
                    const rows = view.rows.filter((r) => pins.includes(r.carNumber) === pinned);
                    if (!rows.length) return null;
                    return (
                      <tbody key={String(pinned)} className={pinned ? 'pinned' : undefined}>
                        {pinned && (
                          <tr className="pinned-head">
                            <th scope="rowgroup" colSpan={practice ? 8 : 10}>
                              <span aria-hidden="true">★ </span>Pinned
                            </th>
                          </tr>
                        )}
                        {rows.map((r) => (
                          <tr
                            key={r.carNumber}
                            className={[r.isLeader && 'is-leader', r.out && 'is-excluded', r.highlight && 'is-highlight', moved.has(r.carNumber) && 'is-moved'].filter(Boolean).join(' ') || undefined}
                          >
                            <td className="pin-cell">
                              <button type="button" className="pin-star" aria-pressed={pinned} aria-label={`Pin car ${r.carNumber}`} onClick={() => togglePin(r.carNumber)}>
                                {pinned ? '★' : '☆'}
                              </button>
                            </td>
                            <td className="num tower-pos">{r.position}</td>
                            <td className="car">
                              <CarNumber number={r.carNumber} badge={r.carBadge} />
                            </td>
                            <th scope="row" className="left tower-name">
                              <span className="tower-sub">
                                {r.make?.logo && <img className="make-logo" src={r.make.logo} alt={r.make.name} title={r.make.name} />}
                                {r.make && !r.make.logo && <span className="make-name">{r.make.name}</span>}
                                {r.firstName}
                                {r.pit && (
                                  <span className="tag" title="On pit road">
                                    Pit
                                  </span>
                                )}
                                {r.dvp && (
                                  <span className="tag is-alert" title="On the damaged vehicle policy clock">
                                    DVP
                                  </span>
                                )}
                              </span>{' '}
                              <span className="tower-last">
                                {r.lastName}
                                {r.markers.length > 0 && <span className="dash-marker"> {r.markers.join(' ')}</span>}
                              </span>
                            </th>
                            <td className="num tower-gap">{r.gapToLeader}</td>
                            <td className="num">{r.interval}</td>
                            <td className="num">{r.lastLap}</td>
                            <td className="num">{r.lapsSincePit}</td>
                            {!practice && <td className="num">{r.fuel}</td>}
                            {!practice && <td className="num">{r.avgLap}</td>}
                          </tr>
                        ))}
                      </tbody>
                    );
                  })}
                </table>
              </div>
              <ul className="dash-notes">
                {view.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>
      {/* Right column, the same 420px as off-week: race control above the Chase standings. */}
      <div className="overview-side">
        {!practice && <BattlesCard seriesId={seriesId} />}
        {!practice && <ProjectionCard seriesId={seriesId} />}
        {!practice && <RaceControlCard seriesId={seriesId} />}
        {!practice && <PenaltiesCard seriesId={seriesId} />}
        <ChaseCard seriesId={seriesId} />
        <WeatherCard seriesId={seriesId} />
      </div>
    </div>
  );
}
