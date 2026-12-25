import { useState } from 'react';
import { CALENDAR_LABEL } from '../data/calendar';
import type { DriverSeries } from '../data/drivers';
import { weathertech } from '../series/profiles';
import { api } from './api';
import { DRIVER_PINS, usePins } from './pins';
import { clockET } from './time';
import { useOnce } from './useOnce';

const dayFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
const day = (date: string) => dayFmt.format(Date.parse(`${date}T12:00:00Z`));
const classNameOf = (id: string) => weathertech.classes.find((c) => c.id === id)?.name ?? id;
/** Matches listed while searching. */
const SHOWN = 12;
const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[.'’]/g, '').toLowerCase();

const listOnce = () => api.drivers();
const missing = (data: { unavailable: unknown[] }) => data.unavailable.length > 0;

function SeriesFacts({ s }: { s: DriverSeries }) {
  const { standing, last, next } = s;
  return (
    <div className="driver-series">
      <h3>{s.label}{s.number && <span className="secondary"> · #{s.number}</span>}{s.team && <span className="secondary"> · {s.team}</span>}</h3>
      <dl>
        <div>
          <dt>Standing</dt>
          <dd>{standing
            ? <>P{standing.position} · {standing.points} pts<small>After the {standing.after}, {day(standing.date)}</small></>
            : s.seriesId === 'weathertech' ? <span className="muted">No IMSA points here</span> : <span className="muted">Not in the points</span>}</dd>
        </div>
        <div>
          <dt>Last finish</dt>
          <dd>{last
            ? <>P{last.position}{last.classId && ` in ${classNameOf(last.classId)}`}{last.status && ` · ${last.status}`}<small>{last.race}, {day(last.date)}{!last.official && ' · Unofficial'}</small></>
            : <span className="muted">None found</span>}</dd>
        </div>
        <div>
          <dt>{next?.entered ? 'Next race' : 'Series’ next race'}</dt>
          <dd>{next
            ? <>{next.name}<small>{day(next.date)} · {next.startsAt === null ? 'Time TBA' : clockET(next.startsAt)} · {next.venue}
              {next.entered && ' · On the entry list'}{next.entered === false && ' · Not on the entry list'}</small></>
            : <span className="muted">Not published</span>}</dd>
        </div>
      </dl>
    </div>
  );
}

/** The followed drivers. Keyed by the list, so a change loads afresh. */
function Followed({ ids, onRemove }: { ids: string[]; onRemove: (id: string) => void }) {
  const { data, failed } = useOnce(api.followedDrivers, ids.join(','), missing);
  if (!data) return <p className="muted" role="status">{failed ? 'Drivers are unavailable.' : 'Loading…'}</p>;
  return (
    <>
      {data.drivers.map((driver) => (
        <article key={driver.id} className="driver-card">
          <header>
            <h2>{driver.name}</h2>
            <button type="button" className="pin-star" aria-pressed="true" aria-label={`Stop following ${driver.name}`} onClick={() => onRemove(driver.id)}>★</button>
          </header>
          {driver.series.map((s) => <SeriesFacts key={s.seriesId} s={s} />)}
        </article>
      ))}
      {data.unknown.map((id) => (
        <p key={id} className="muted">No current data for {id.replace(/-/g, ' ')}. <button type="button" className="driver-remove" onClick={() => onRemove(id)}>Remove</button></p>
      ))}
      {!!data.unavailable.length && <p className="muted">Unavailable: {data.unavailable.map((id) => CALENDAR_LABEL[id]).join(', ')}.</p>}
    </>
  );
}

/** Drivers followed in this browser, across the NASCAR series and IMSA. */
export function MyDriversTab() {
  const [ids, toggle] = usePins(DRIVER_PINS);
  const [query, setQuery] = useState('');
  const { data, failed } = useOnce(listOnce, '', missing);
  const search = fold(query.trim());
  const matches = search
    ? (data?.drivers ?? []).filter((d) => fold(d.name).includes(search) || d.series.some((s) => s.number === search.replace(/^#/, '')))
    : [];

  return (
    <div className="race-day">
      <section className="panel">
        <div className="panel-head"><h2>My drivers</h2></div>
        <label className="driver-search">
          <span>Follow a driver</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or car number" />
        </label>
        {failed && <p className="muted">The driver list is unavailable.</p>}
        {search && data && (matches.length ? (
          <ul className="driver-matches">
            {matches.slice(0, SHOWN).map((d) => (
              <li key={d.id}>
                <button type="button" aria-pressed={ids.includes(d.id)} onClick={() => toggle(d.id)}>
                  <span aria-hidden="true">{ids.includes(d.id) ? '★' : '☆'}</span>
                  <span>{d.name}<small>{d.series.map((s) => `${CALENDAR_LABEL[s.seriesId]}${s.number ? ` #${s.number}` : ''}`).join(' · ')}</small></span>
                </button>
              </li>
            ))}
            {matches.length > SHOWN && <li className="muted">{matches.length - SHOWN} more. Type more of the name.</li>}
          </ul>
        ) : <p className="muted" role="status">No driver found.</p>)}
        {!ids.length && !search && <p className="muted">Search for a driver to follow.</p>}
        {!!ids.length && <Followed key={ids.join(',')} ids={ids} onRemove={toggle} />}
        <ul className="dash-notes">
          <li>NASCAR’s official results and points files; IMSA’s entry lists, the 2026 Rolex 24 results and this server’s recordings. NASCAR publishes no entry list ahead, so its next race is the series’.</li>
        </ul>
      </section>
    </div>
  );
}
