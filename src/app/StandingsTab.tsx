// Championship standings: NASCAR's drivers (as they run during a race), or one of IMSA's tables.
import { useState } from 'react';
import type { StandingsGroup, StandingsView } from '../cards/standings.model';
import { api } from './api';
import { CarNumber } from './CarNumber';
import { DriverName, GapBar } from './DriverCell';
import { CarNumber as ImsaNumber, classNameOf } from './ImsaLive';
import { useSeriesApi } from './useApi';

const KIND: Record<StandingsGroup['kind'], string> = { drivers: 'Drivers', teams: 'Teams', manufacturers: 'Manufacturers' };
const day = (date: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(Date.parse(date));

function subtitle(view: StandingsView, group: StandingsGroup) {
  if (view.mode === 'live') return `As they run in the ${group.after}`;
  if (view.seriesId !== 'weathertech') return `After the ${group.after}, ${day(view.date)}`;
  // A copy kept from before each table carried its own has only the view's.
  const own = group.issued ? { status: group.status, date: group.issued } : view;
  const status = own.status === 'official' ? 'Official' : own.status === 'provisional' ? 'Provisional' : '';
  return [`After ${group.after}`, [status, `issued ${day(own.date)}`].filter(Boolean).join(', ')].join(' · ');
}

const unique = <T,>(list: T[]) => [...new Set(list)];

export function StandingsTab({ seriesId }: { seriesId: string }) {
  const { data: view, error } = useSeriesApi(api.standings, seriesId);
  const [picked, setPicked] = useState<{ classId?: string; kind?: StandingsGroup['kind'] }>({});
  if (!view) return <p className="muted" role="status">{error ? 'The standings couldn’t be loaded.' : 'Loading…'}</p>;

  // The picked class can drop out between reads (a new season).
  const classId = view.groups.some((g) => g.classId === picked.classId) ? picked.classId : view.groups[0]?.classId;
  const kinds = view.groups.filter((g) => g.classId === classId);
  // LMP2 has no manufacturers' championship.
  const group = kinds.find((g) => g.kind === picked.kind) ?? kinds[0];
  if (!group) return <p className="muted">No standings are published.</p>;

  const live = view.mode === 'live';
  const nascar = !group.classId;
  const numbered = group.rows.some((r) => r.carNumber !== null);
  const points = group.rows.map((r) => Number(r.points));
  const trail = Math.max(...points) - Math.min(...points);
  return (
    <section className="panel standings">
      <div className="panel-head">
        <h2>{view.season} standings</h2>
      </div>
      <p className="card-sub">{subtitle(view, group)}</p>
      {!nascar && (
        <div className="standings-pick">
          <div className="imsa-class-filters" role="group" aria-label="Car class">
            {unique(view.groups.map((g) => g.classId)).map((id) => (
              <button key={id} type="button" aria-pressed={id === classId} onClick={() => setPicked({ ...picked, classId: id })}>{classNameOf(id)}</button>
            ))}
          </div>
          <div className="imsa-class-filters" role="group" aria-label="Championship">
            {kinds.map((g) => (
              <button key={g.kind} type="button" aria-pressed={g === group} onClick={() => setPicked({ ...picked, kind: g.kind })}>{KIND[g.kind]}</button>
            ))}
          </div>
        </div>
      )}
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Standings">
        <table className="dash-table tower">
          <thead>
            <tr>
              <th className="shrink tower-pos">Pos</th>
              {nascar && <th className="shrink" title={live ? 'Move from where they entered this race' : 'Move in the last race'}>±</th>}
              {numbered && <th className="shrink">Car</th>}
              <th className="left">{KIND[group.kind].slice(0, -1)}</th>
              <th className="shrink">Pts</th>
              <th className="shrink" title="Points behind the leader">Gap</th>
              <th className="shrink" title="Points behind the place ahead">Next</th>
              <th className="shrink" title={live ? 'Points so far this race' : nascar ? 'Points in the last race' : 'Points in the last race, qualifying included'}>{live ? 'This race' : 'Last race'}</th>
              {live && <th className="shrink" title="Running position">Running</th>}
            </tr>
          </thead>
          <tbody>
            {group.rows.map((r) => (
              <tr key={`${r.carNumber}|${r.firstName}|${r.lastName}`} className={r.inChase ? 'is-highlight' : undefined}>
                <td className="num tower-pos">{r.rank}</td>
                {nascar && <td className={`num change-${r.changeDir}`}>{r.change}</td>}
                {numbered && (
                  <td className="car">
                    {nascar ? <CarNumber number={r.carNumber ?? ''} badge={r.carBadge ?? ''} /> : <ImsaNumber number={r.carNumber ?? ''} classId={group.classId} />}
                  </td>
                )}
                <td className="left tower-name">
                  <DriverName first={r.firstName ?? undefined} last={r.lastName} />
                  <GapBar gap={Math.max(...points) - Number(r.points)} max={trail} />
                </td>
                <td className="num tower-gap">{r.points}</td>
                <td className="num muted">{r.gap}</td>
                <td className="num muted">{r.gapAhead}</td>
                <td className="num">{r.earned}</td>
                {live && <td className="num muted">{r.running}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="dash-notes">
        {view.notes.map((n) => <li key={n}>{n}</li>)}
        <li>Bars show the gap to the leader.</li>
        {(group.source ?? view.source) && <li><a href={group.source ?? view.source!} target="_blank" rel="noreferrer">IMSA’s results</a></li>}
      </ul>
    </section>
  );
}
