import type { ResultsView, ScheduleView } from '../cards/weekend.model';
import { trackDate } from '../data/imsa/calendar';
import { api } from './api';
import { CarNumber } from './CarNumber';
import { DriverName } from './DriverCell';
import { countdown, NextUp, useNow } from './NextUp';
import { NascarNextUp } from './NoLive';
import { clockET } from './time';
import { TvLogo } from './TvLogo';
import { useOnce } from './useOnce';

/** The next race weekend: a countdown, then the on-track sessions by day, in Eastern time. */
export function ScheduleCard({ seriesId }: { seriesId: string }) {
  const { data, failed } = useOnce(api.schedule, seriesId);
  return (
    <section className="schedule-card">
      {failed && <NascarNextUp seriesId={seriesId} />}
      {data && <ScheduleBody view={data} />}
    </section>
  );
}

/** Midnight is the schedule's placeholder for a start time that hasn't been published. */
const startText = (at: number) => {
  const text = clockET(at);
  return /^(12:00 AM|00:00)/.test(text) ? 'Time TBA' : text;
};

function ScheduleBody({ view }: { view: ScheduleView }) {
  const now = useNow();
  // Before the weekend starts the countdown is to the race; after, to the next session.
  const next = view.title === 'Next race'
    ? view.sessions.find((s) => s.kind === 'race')
    : view.sessions.find((s) => !s.cancelled && s.startsAt > now);
  const days = [...new Set(view.sessions.map((s) => s.day))];
  const tba = next && startText(next.startsAt) === 'Time TBA';
  return (
    <>
      <NextUp
        kicker={view.title}
        title={view.raceName}
        detail={<>{view.venue}{next && <><br />{next.name} · {next.day} · {startText(next.startsAt)}</>}</>}
        left={next && countdown(now, trackDate(next.startsAt, 'America/New_York'), tba ? null : next.startsAt)}
        to={next && (next.kind === 'race' ? 'to the race' : `to ${next.name}`)}
      >
        {/* TV and radio right under the race, above the sessions. */}
        {(view.tv || view.radio) && (
          <div className="next-up-foot schedule-broadcast">
            {view.tv && <TvLogo network={view.tv} />}
            {view.radio && <span>Radio: {view.radio}</span>}
          </div>
        )}
      </NextUp>
      {days.map((day) => (
        <div key={day} className="schedule-day">
          <h3>{day}</h3>
          <ul>
            {view.sessions.filter((s) => s.day === day).map((s) => (
              <li key={s.startsAt + s.name} className={[s.kind === 'race' && 'is-race', (s.done || s.cancelled) && 'is-done', s === next && 'is-next'].filter(Boolean).join(' ') || undefined}>
                <span className="schedule-time">{s.cancelled ? 'Cancelled' : s.done ? 'Done' : startText(s.startsAt)}</span>
                <span className="schedule-name">{s.name}</span>
                <span className="schedule-watch" title="Where to watch">{s.watch}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

/** Final results of the series' most recent race. */
export function ResultsCard({ seriesId }: { seriesId: string }) {
  const { data, failed } = useOnce(api.results, seriesId);
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Last race</h2>
      </div>
      {failed && <p className="muted">No result from the last race is available.</p>}
      {data && <ResultsBody view={data} />}
    </section>
  );
}

function ResultsBody({ view }: { view: ResultsView }) {
  const c = view.columns;
  const winner = view.rows.find((r) => r.isWinner);
  return (
    <>
      <p className="card-sub">
        <strong>{view.raceName}</strong> · {view.venue} · {view.date}
        <br />
        {view.summary}
      </p>
      {winner && (
        <div className="winner winner-band">
          <CarNumber number={winner.carNumber} badge={winner.carBadge} />
          <p>
            <span>Winner</span>
            <strong>{winner.firstName} {winner.lastName}</strong>
          </p>
        </div>
      )}
      <div className="table-scroll">
        <table className="dash-table tower">
          <thead>
            <tr>
              <th className="shrink tower-pos">{c.pos}</th>
              <th className="shrink">{c.car}</th>
              <th className="left">{c.name}</th>
              <th className="shrink" title="Starting position">{c.start}</th>
              <th className="shrink" title="Laps led">{c.led}</th>
              <th className="shrink">{c.status}</th>
              <th className="shrink" title="Points earned in this race">{c.points}</th>
            </tr>
          </thead>
          <tbody>
            {view.rows.map((r) => (
              <tr key={r.carNumber} className={[r.isWinner && 'is-leader', r.highlight && 'is-highlight'].filter(Boolean).join(' ') || undefined}>
                <td className="num tower-pos">{r.position}</td>
                <td className="car">
                  <CarNumber number={r.carNumber} badge={r.carBadge} />
                </td>
                <td className="left tower-name">
                  <DriverName first={r.firstName} last={r.lastName} markers={r.markers} />
                </td>
                <td className="num">{r.start}</td>
                <td className="num">{r.led}</td>
                <td className="nowrap">{r.status}</td>
                <td className="num tower-gap">{r.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {view.notes.length > 0 && (
        <ul className="dash-notes">
          {view.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Last race in the narrow right column (qualifying mode): the full field in a ~10-row scroll box. */
export function LastRaceMini({ seriesId }: { seriesId: string }) {
  const { data, failed } = useOnce(api.results, seriesId);
  if (failed) return null;
  return (
    <section className="panel last-race-mini">
      <div className="panel-head">
        <h2>Last race</h2>
      </div>
      {data && (
        <>
          <p className="card-sub">
            <strong>{data.raceName}</strong> · {data.date}
          </p>
          <div className="scroll-y">
            <table className="dash-table tower chase-table">
              <thead>
                <tr>
                  <th className="shrink tower-pos">{data.columns.pos}</th>
                  <th className="shrink">{data.columns.car}</th>
                  <th className="left">{data.columns.name}</th>
                  <th className="shrink" title="Laps led">{data.columns.led}</th>
                  <th className="shrink" title="Points earned in this race">{data.columns.points}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.carNumber} className={[r.isWinner && 'is-leader', r.highlight && 'is-highlight'].filter(Boolean).join(' ') || undefined}>
                    <td className="num tower-pos">{r.position}</td>
                    <td className="car">
                      <CarNumber number={r.carNumber} badge={r.carBadge} />
                    </td>
                    <td className="left tower-name">
                      <span className="tower-last">{r.lastName}</span>
                    </td>
                    <td className="num">{r.led}</td>
                    <td className="num tower-gap">{r.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
