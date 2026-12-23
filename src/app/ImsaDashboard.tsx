import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { ImsaCarReport, ImsaEntry, ImsaResult, ImsaSnapshot, ImsaWeekend } from '../data/imsa/types';
import { weathertech } from '../series/profiles';
import { themeVars } from '../tokens/tokens';
import { api } from './api';
import { CarPicture, guideFor, GuideGrid, guidePdfUrl, useImsaGuides } from './ImsaGuides';
import { ImsaLiveBoard, liveLabel, useImsaLive } from './ImsaLive';
import { SeriesStripes } from './SeriesStripes';
import { useTheme } from './useTheme';
import './imsa.css';

const sessionTime = new Intl.DateTimeFormat('en-US', {
  weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York',
});

/** Lower case without accents, so "muller" finds Müller. */
function fold(text: string) {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

function classNameFor(id: string) {
  return weathertech.classes.find((raceClass) => raceClass.id === id)?.name ?? id;
}

export function ImsaDashboard({ bodySwitch }: { bodySwitch: ReactNode }) {
  const mode = useTheme();
  const { barBg, barFg, barMuted, highlight } = weathertech.brand.dashboard;
  const style = {
    ...themeVars(mode, weathertech.accent[mode]),
    '--bar-bg': barBg, '--bar-fg': barFg, '--bar-muted': barMuted, '--bar-highlight': highlight,
  } as CSSProperties;
  const [weekend, setWeekend] = useState<ImsaWeekend>();
  const [failed, setFailed] = useState(false);
  const live = useImsaLive();
  const [chosenView, setView] = useState<View>();
  // Open on live timing when a session is on, until the user picks a view.
  const view = chosenView ?? (live.data ? 'live' : 'timing');
  const onAir = view === 'live' ? live.data : null;

  useEffect(() => {
    let active = true;
    api.imsaWeekend().then(
      (data) => { if (active) setWeekend(data); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, []);

  return (
    <div className="dash" style={style}>
      <header className="topbar">
        <div className="topbar-row">
          <div className="series-switch"><span>{weathertech.displayName}</span></div>
          <div className="topbar-right">{bodySwitch}</div>
        </div>
        {onAir ? <div className="imsa-race-meta">
          <div className="race-title">
            <h1>{onAir.event}</h1>
            <span className="final-chip">{liveLabel[live.state]}</span>
          </div>
          <p className="race-location">{onAir.session}</p>
        </div> : weekend && view !== 'live' && <div className="imsa-race-meta">
          <div className="race-title">
            <h1>{weekend.name}</h1>
            <span className="final-chip">Archive</span>
          </div>
          <p className="race-location">{weekend.venue} · {weekend.dates}</p>
        </div>}
      </header>
      <SeriesStripes colors={weathertech.brand.stripes} className="topbar-stripes" />
      <main className="imsa-main">
        {weekend ? <ImsaWeekendView weekend={weekend} view={view} setView={setView} live={live} /> :
          <p role="status">{failed ? 'The IMSA archive could not load. Reload to try again.' : 'Loading Daytona archive…'}</p>}
      </main>
    </div>
  );
}

type View = 'live' | 'timing' | 'spotter';

function ImsaWeekendView({ weekend, view, setView, live }: {
  weekend: ImsaWeekend;
  view: View;
  setView: (view: View) => void;
  live: ReturnType<typeof useImsaLive>;
}) {
  const [sessionId, setSessionId] = useState('race');
  const [snapshotId, setSnapshotId] = useState('race-final');
  const [snapshot, setSnapshot] = useState<ImsaSnapshot>();
  const [failedSnapshot, setFailedSnapshot] = useState<string>();
  const [classFilter, setClassFilter] = useState('');
  const [query, setQuery] = useState('');
  const [entry, setEntry] = useState<ImsaEntry>();
  const [audioFailed, setAudioFailed] = useState(false);
  const entries = new Map(weekend.entries.map((car) => [car.number, car]));
  const guides = useImsaGuides();
  const builtIn = guides.find((g) => g.id === weekend.id);
  const liveGuide = live.data ? guideFor(guides, live.data.event) : undefined;
  const otherGuides = guides.filter((g) => g.id !== weekend.id);
  const [chosenGuide, setGuide] = useState<string>();
  // The guide for the track on air, until the user picks one.
  const guideId = chosenGuide ?? liveGuide?.id ?? weekend.id;
  const otherGuide = otherGuides.find((g) => g.id === guideId);
  const selectedSnapshot = snapshot?.id === snapshotId ? snapshot : undefined;
  const results = selectedSnapshot?.results.filter((result) => !classFilter || entries.get(result.number)?.classId === classFilter);
  const search = fold(query.trim());
  // "#4" means car 4 only; a plain "4" searches everything.
  const number = search.startsWith('#') ? search.slice(1).trim() : '';
  const cars = weekend.entries.filter((car) =>
    (!classFilter || car.classId === classFilter) &&
    (number ? car.number === number : [car.number, car.team, car.vehicle, ...car.drivers].some((field) => fold(field).includes(search))),
  );
  const checkpoints = weekend.snapshots.filter((item) => item.sessionId === sessionId);

  useEffect(() => {
    let active = true;
    api.imsaSnapshot(snapshotId).then(
      (data) => { if (active) setSnapshot(data); },
      () => { if (active) setFailedSnapshot(snapshotId); },
    );
    return () => { active = false; };
  }, [snapshotId]);

  function selectSession(id: string) {
    const next = weekend.snapshots.find((item) => item.sessionId === id);
    if (!next) return;
    setSessionId(id);
    setSnapshotId(next.id);
  }

  return (
    <>
      <div className="imsa-resources">
        <div className="imsa-links" aria-label="Timing sources">
          <ExternalLink href={weekend.imsaTimingUrl}>IMSA Live Timing</ExternalLink>
          <ExternalLink href={weekend.alKamelTimingUrl}>Al Kamel Live Timing</ExternalLink>
        </div>
        <section className="imsa-radio" aria-label="IMSA Radio">
          <ExternalLink href={weekend.radio.url}>IMSA Radio</ExternalLink>
          {/* The frequency is Daytona's, so it's hidden during a live session elsewhere. */}
          {(view !== 'live' || /daytona/i.test(live.data?.event ?? '')) &&
            <span className="secondary">Daytona · {weekend.radio.frequency} at track</span>}
          {weekend.radio.streamUrl && !audioFailed &&
            <audio controls preload="none" aria-label="IMSA Radio live stream" src={weekend.radio.streamUrl} onError={() => setAudioFailed(true)} />}
          {audioFailed && <>
            <span role="status">Stream unavailable. Open IMSA Radio to listen.</span>
            <button type="button" onClick={() => setAudioFailed(false)}>Retry</button>
          </>}
        </section>
      </div>
      <nav className="imsa-view-switch" aria-label="IMSA views">
        <button type="button" aria-pressed={view === 'live'} onClick={() => setView('live')}>Live</button>
        <button type="button" aria-pressed={view === 'timing'} onClick={() => setView('timing')}>Daytona 2026</button>
        <button type="button" aria-pressed={view === 'spotter'} onClick={() => setView('spotter')}>Spotter Guide</button>
      </nav>
      <div className="imsa-filters">
        {view === 'timing' && <>
          <label>Session
            <select value={sessionId} onChange={(event) => selectSession(event.target.value)}>
              {weekend.sessions.map((session) => (
                <option value={session.id} key={session.id} disabled={!weekend.snapshots.some((item) => item.sessionId === session.id)}>
                  {session.name} · {sessionTime.format(new Date(session.startsAt))} ET
                </option>
              ))}
            </select>
          </label>
          {checkpoints.length > 1 && <label>Checkpoint
            <select value={snapshotId} onChange={(event) => setSnapshotId(event.target.value)}>
              {checkpoints.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}
            </select>
          </label>}
        </>}
        {view === 'spotter' && otherGuides.length > 0 && <label>Guide
          <select value={otherGuide?.id ?? weekend.id} onChange={(event) => setGuide(event.target.value)}>
            <option value={weekend.id}>2026 Rolex 24</option>
            {otherGuides.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
          </select>
        </label>}
        {view === 'spotter' && <label>Find a car
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={otherGuide ? 'Car number' : 'Number, team, or driver'} />
        </label>}
        {!(view === 'spotter' && otherGuide) && <label>Class
          <select value={classFilter} onChange={(event) => setClassFilter(event.target.value)}>
            <option value="">All classes</option>
            {weathertech.classes.map((raceClass) => <option key={raceClass.id} value={raceClass.id}>{raceClass.name}</option>)}
          </select>
        </label>}
      </div>
      {view === 'live' && <ImsaLiveBoard live={live} classFilter={classFilter} guide={liveGuide} />}
      {view === 'timing' && <>
        {results && selectedSnapshot
          ? <TimingTable label={selectedSnapshot.label} results={results} entries={entries} onSelect={setEntry} />
          : <p role="status">{failedSnapshot === snapshotId ? 'These results could not load. Reload or select another session.' : 'Loading results…'}</p>}
        {selectedSnapshot && <div className="imsa-links imsa-attribution">
          {selectedSnapshot.sources.map((source) => <ExternalLink key={source.url} href={source.url}>{source.label}</ExternalLink>)}
        </div>}
      </>}
      {view === 'spotter' && otherGuide && <>
        {otherGuide.pdf && <ExternalLink href={guidePdfUrl(otherGuide)}>Open the {otherGuide.label} guide</ExternalLink>}
        <GuideGrid guide={otherGuide} query={query} />
      </>}
      {view === 'spotter' && !otherGuide && <>
        <ExternalLink href={weekend.guideUrl}>Open published spotter guide</ExternalLink>
        {cars.length ? <ul className="imsa-entries">
          {cars.map((car) => <li key={car.number}>
            <button type="button" onClick={() => setEntry(car)}>
              <CarPicture guide={builtIn} number={car.number} />
              <span className="imsa-number">#{car.number}</span>
              <span><strong>{car.team}</strong><br /><span className="secondary">{classNameFor(car.classId)} · {car.vehicle}</span></span>
            </button>
          </li>)}
        </ul> : <p role="status">No cars match your search.</p>}
      </>}
      {entry && <CarDetails key={entry.number} entry={entry} picture={<CarPicture guide={builtIn} number={entry.number} />} guideUrl={weekend.guideUrl} onClose={() => setEntry(undefined)} />}
    </>
  );
}

function TimingTable({ label, results, entries, onSelect }: {
  label: string;
  results: ImsaResult[];
  entries: Map<string, ImsaEntry>;
  onSelect: (entry: ImsaEntry) => void;
}) {
  if (!results.length) return <p role="status">No results for this class.</p>;
  const showPits = results.some((result) => result.pitStops !== undefined);
  return (
    <div className="imsa-scroll" tabIndex={0} role="region" aria-label="Timing results">
      <table className="imsa-timing">
        <caption>{label}</caption>
        <thead><tr>
          <th scope="col">Overall</th><th scope="col">Class pos.</th><th scope="col">Entry</th>
          <th scope="col">Class gap</th><th scope="col">Laps</th><th scope="col">Best lap</th>
          {showPits && <th scope="col">Pit stops</th>}
        </tr></thead>
        <tbody>{results.map((result) => {
          const entry = entries.get(result.number);
          return (
            <tr key={result.number}>
              <td>{result.position ?? '—'}</td>
              <td>{result.classPosition ?? '—'}</td>
              <th scope="row">
                {entry ? <button type="button" className="imsa-entry-button" onClick={() => onSelect(entry)}>
                  <span className="imsa-number">#{entry.number}</span>
                  <span><strong>{entry.team}</strong><br /><span className="secondary">{classNameFor(entry.classId)}</span></span>
                </button> : <span>#{result.number}</span>}
              </th>
              <td>{result.classGap ?? '—'}{result.status && <small className="secondary">{result.status}</small>}</td>
              <td>{result.laps}</td>
              <td>{result.bestLap ?? '—'}</td>
              {showPits && <td>{result.pitStops ?? '—'}</td>}
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}

function CarDetails({ entry, picture, guideUrl, onClose }: {
  entry: ImsaEntry; picture: ReactNode; guideUrl: string; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [report, setReport] = useState<ImsaCarReport>();
  const [showGuide, setShowGuide] = useState(false);
  const [reportError, setReportError] = useState(false);
  const guidePage = entry.guidePage ? `${guideUrl}#page=${entry.guidePage}` : guideUrl;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  function loadReport(open: boolean) {
    if (!open || report) return;
    setReportError(false);
    api.imsaCarReport(entry.number).then(setReport, () => setReportError(true));
  }

  return (
    <dialog className="imsa-car-dialog" ref={dialog} onClose={onClose} aria-labelledby="imsa-car-title">
      <div className="imsa-car-heading">
        <div>
          <p className="secondary">{classNameFor(entry.classId)} · {entry.vehicle}</p>
          <h2 id="imsa-car-title">#{entry.number} {entry.team}</h2>
        </div>
        <form method="dialog"><button type="submit">Close</button></form>
      </div>
      {picture}
      <p>{entry.drivers.join(' · ')}</p>
      <div className="imsa-links">
        {entry.guidePage && <button type="button" aria-expanded={showGuide} onClick={() => setShowGuide(!showGuide)}>
          {showGuide ? 'Hide livery guide' : 'View livery guide'}
        </button>}
        <ExternalLink href={guidePage}>{entry.guidePage ? `Open guide on page ${entry.guidePage}` : 'Open spotter guide'}</ExternalLink>
      </div>
      {showGuide && <iframe className="imsa-guide" title={`Published spotter guide for car ${entry.number}`} src={guidePage} />}
      <details onToggle={(event) => loadReport(event.currentTarget.open)}>
        <summary>Race report</summary>
        {report ? <>
          <p>Best sectors · {report.sectors.map((sector, index) => `S${index + 1} ${sector ?? '—'}`).join(' · ')}</p>
          {report.stints.length > 0 && <table className="imsa-timing imsa-report">
            <caption>Driver stints · Eastern time</caption>
            <thead><tr><th scope="col">Driver</th><th scope="col">Start</th><th scope="col">End</th><th scope="col">Duration</th></tr></thead>
            <tbody>{report.stints.map((stint) => <tr key={`${stint.driver}-${stint.start}`}>
              <th scope="row">{stint.driver}</th><td>{stint.start}</td><td>{stint.end}</td><td>{stint.duration}</td>
            </tr>)}</tbody>
          </table>}
          {report.pitStops.length > 0 && <table className="imsa-timing imsa-report">
            <caption>Pit stops · Eastern time</caption>
            <thead><tr><th scope="col">Stop</th><th scope="col">Pit in</th><th scope="col">Pit time</th><th scope="col">Driver out</th></tr></thead>
            <tbody>{report.pitStops.map((stop) => <tr key={stop.number}>
              <td>{stop.number}</td><td>{stop.time}</td><td>{stop.duration}</td><td>{stop.driverOut || '—'}</td>
            </tr>)}</tbody>
          </table>}
        </> : <p role="status">{reportError ? 'Race report unavailable.' : 'Loading race report…'}</p>}
      </details>
    </dialog>
  );
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
}
