import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  archiveId, archiveResultsUrl, calendar, calendarSource, calendarVerified, matchImsaEvent,
  radioUrl, resultsUrl, trackDate, type ImsaEvent, type ImsaScheduledSession,
} from '../data/imsa/calendar';
import rosters from '../data/imsa/daytona-2027-entries.json';
import type { ImsaEntry, ImsaGuide, ImsaLive, ImsaLiveCar, ImsaRecordedRace, ImsaResult, ImsaSnapshot, ImsaWeekend } from '../data/imsa/types';
import { nextImsaRace } from '../cards/raceDay.model';
import { weathertech } from '../series/profiles';
import { themeVars } from '../tokens/tokens';
import { api, calendarFile } from './api';
import { BattlesCard } from './BattlesCard';
import { useImsaCatchUp } from './CatchUp';
import { CarPicture, guideFor, guideLink, pictureGuide, useImsaGuides } from './ImsaGuides';
import { CarStatus, ClassBattle, Stints, trackClock, type HistorySession } from './ImsaStints';
import { CarNumber, ClassFilters, classNameOf, classStyle, ImsaLiveBoard, ImsaTimingStatus, sectorText, useImsaLive } from './ImsaLive';
import { driverColor, reportTimeline, Timeline } from './ImsaTimeline';
import { mayLeave } from './leave';
import { MyDriversTab } from './MyDriversTab';
import { countdown, NextUp } from './NextUp';
import { RacePreviewView, RaceRecapView } from './RaceDay';
import { ReplayTab } from './ReplayTab';
import { ScannerView } from './ScannerView';
import { StandingsTab } from './StandingsTab';
import { SeriesStripes } from './SeriesStripes';
import { ago } from './time';
import { useTheme } from './useTheme';
import { VenueMaps } from './VenueMaps';
import { WeatherCard } from './WeatherCard';
import { imsaFlag } from '../data/imsa/live';
import { imsaWatch, watchSource } from '../data/imsa/watch';
import './imsa.css';
import { RETRY, useOnce } from './useOnce';

const officialEntries: Record<string, ImsaEntry[]> = rosters;
const timingUrl = 'https://scoring.imsa.com/';
const alKamelUrl = 'https://livetiming.alkamelsystems.com/IMSA';
const streamUrl = 'https://direct-radioshow.sharp-stream.com/radioshow2.mp3';
const imsaLogo = 'https://res.cloudinary.com/nascarnextgen/image/upload/c_scale,w_150/q_auto/f_auto/v1/688503726780c9ca9b3a881d_IMSA_4C_imsa';
const views = ['Timing', 'Cars', 'Schedule', 'Preview', 'Recap', 'Replay', 'Standings', 'My drivers', 'Scanner'] as const;
type View = typeof views[number];
type CarSelection = {
  number: string;
  eventId?: string;
  source: 'live' | 'recorded' | 'entry';
  guide?: ImsaGuide;
  lastTiming?: ImsaLiveCar;
  liveSession?: string;
  updatedAt?: number;
  /** How old `lastTiming` was when the car was opened, and when that was. */
  opened?: { age: number; at: number };
};
const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

function weekendDates(event: ImsaEvent) {
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
  return formatter.formatRange(new Date(event.starts), new Date(event.ends));
}

/** "Sat, Jan 23, 9:55 AM ET": a start at the track. */
function localTime(at: number, zone: string) {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: zone, timeZoneName: 'shortGeneric',
  }).format(at);
}

/** "Sat, Jan 23" for a calendar date such as "2027-01-23". */
const shortDate = (date: string) => new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(date));

export function ImsaDashboard({ bodySwitch }: { bodySwitch: ReactNode }) {
  const mode = useTheme();
  const { barBg, barFg, barMuted, highlight } = weathertech.brand.dashboard;
  const style: CSSProperties & Record<`--${string}`, string | undefined> = {
    ...themeVars(mode, weathertech.accent[mode]),
    '--font-sans': 'Paralucent, system-ui, sans-serif',
    '--imsa-red': weathertech.brand.stripes[0],
    '--accent': weathertech.accent[mode],
    ...(mode === 'light' ? {
      '--bg': '#f4f4f4', '--surface-2': '#eee', '--border': '#cbcbcb',
      '--text-primary': '#050708', '--text-secondary': '#535355',
    } : {
      '--bg': '#050708', '--surface-1': '#111', '--surface-2': '#202022',
      '--border': '#363638', '--text-primary': '#fff', '--text-secondary': '#cbcbcb',
    }),
    '--bar-bg': barBg, '--bar-fg': barFg, '--bar-muted': barMuted, '--bar-highlight': highlight,
  };
  const live = useImsaLive();
  const guides = useImsaGuides();
  const catchUpCard = useImsaCatchUp(live.data);
  const [weekend, setWeekend] = useState<ImsaWeekend>();
  const [archiveFailed, setArchiveFailed] = useState(false);
  const [view, setView] = useState<View>('Timing');
  const [classFilter, setClassFilter] = useState('');
  const [carEventId, setCarEventId] = useState<string>();
  const [pastId, setPastId] = useState<string>();
  const [car, setCar] = useState<CarSelection>();
  const returnFocus = useRef<HTMLElement | null>(null);

  const liveEvent = live.data ? matchImsaEvent(live.data.event, live.data.updatedAt) : undefined;
  const isPast = (event: ImsaEvent) => event.ends < trackDate(live.now, event.zone);
  const upcoming = calendar.filter((event) => !isPast(event));
  const nextEvent = upcoming[0];
  const carContextId = carEventId ?? (live.data ? liveEvent?.id : nextEvent?.id) ?? '';
  const carEvent = calendar.find((event) => event.id === carContextId);
  const installed = guideFor(guides, carContextId);
  const withArchiveEntries = guides.map((guide) => guide.id === archiveId && weekend ? { ...guide, entries: weekend.entries } : guide);

  useEffect(() => {
    let active = true;
    api.imsaWeekend().then(
      (data) => { if (active) setWeekend(data); },
      () => { if (active) setArchiveFailed(true); },
    );
    return () => { active = false; };
  }, []);

  function switchView(next: View) {
    if (next === view && next === 'Scanner' || !mayLeave()) return;
    setView(next);
    setCar(undefined);
    setPastId(undefined);
    window.scrollTo(0, 0);
  }

  const recorded = useRecordedBoard(pastId);
  const liveEntries = (liveEvent && officialEntries[liveEvent.id]) ?? guideFor(guides, liveEvent?.id)?.entries;
  const liveBoard = live.data && liveEntries ? {
    ...live.data,
    cars: live.data.cars.map((row) => {
      const entry = liveEntries.find(({ number, classId }) => number === row.number && classId === row.classId);
      return entry ? { ...row, team: row.team ?? entry.team, vehicle: row.vehicle ?? entry.vehicle } : row;
    }),
  } : live.data;
  const liveSession = liveBoard && `${liveBoard.event}|${liveBoard.session}`;

  function openCar(selection: CarSelection) {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const fromLive = selection.source !== 'recorded' && liveBoard && selection.eventId === liveEvent?.id;
    const board = selection.source === 'recorded' ? recorded.data : fromLive ? liveBoard : undefined;
    setCar({
      ...selection,
      lastTiming: board?.cars.find(({ number }) => number === selection.number),
      liveSession: fromLive ? liveSession ?? undefined : undefined,
      updatedAt: fromLive ? liveBoard.updatedAt : undefined,
      opened: fromLive ? { age: live.age, at: live.now } : undefined,
    });
  }

  function closeCar() {
    setCar(undefined);
    requestAnimationFrame(() => returnFocus.current?.focus());
  }

  const onAir = car?.liveSession && car.liveSession === liveSession && car.eventId === liveEvent?.id
    ? liveBoard?.cars.find(({ number }) => number === car.number) : undefined;
  const carTiming = onAir ?? car?.lastTiming;
  const carStale = !onAir || live.failed || live.state !== 'live';
  // A recorded race is dated; anything else says how long ago its figures changed.
  const carStatus = !car || !carTiming ? undefined
    : car.source === 'recorded' && recorded.data ? { state: 'recorded' as const, when: recordedAt.format(recorded.data.updatedAt) }
      : onAir ? { state: live.failed && live.state === 'live' ? 'stale' as const : live.state, when: ago(live.age) }
        : car.opened ? { state: 'stale' as const, when: ago(car.opened.age + Math.max(0, live.now - car.opened.at)) }
          : undefined;
  const carSession = car?.liveSession
    ? { key: car.liveSession, updatedAt: (onAir ? liveBoard?.updatedAt : car.updatedAt) ?? 0 } : undefined;
  const currentGuide = car && (guideFor(withArchiveEntries, car.eventId) ?? car.guide);
  const selectedEntry = car?.eventId === archiveId
    ? weekend?.entries.find(({ number }) => number === car.number)
    : (officialEntries[car?.eventId ?? ''] ?? currentGuide?.entries)?.find(({ number }) => number === car?.number);
  const carArtwork = car && pictureGuide(withArchiveEntries, currentGuide, car.number, selectedEntry ?? (
    carTiming?.team && carTiming.vehicle ? { team: carTiming.team, vehicle: carTiming.vehicle } : undefined
  ));
  const nextRace = nextImsaRace(live.now);
  const raceEntries = (nextRace && officialEntries[nextRace.id]) ?? guideFor(guides, nextRace?.id)?.entries;
  const radioEvent = live.data ? liveEvent : view === 'Cars' ? carEvent : nextEvent;

  return <div className="dash imsa-dash" style={style}>
    <header className="topbar imsa-header">
      <div className="imsa-header-inner">
        <div className="topbar-row">
          <div className="imsa-brand"><img src={imsaLogo} width="150" height="31" alt="IMSA" />WeatherTech</div>
          <div className="topbar-right">{bodySwitch}</div>
        </div>
        <nav className="imsa-view-switch" aria-label="IMSA views">
          {views.map((item) => <button type="button" key={item} aria-current={view === item ? 'page' : undefined}
            onClick={() => switchView(item)}>{item}</button>)}
        </nav>
      </div>
    </header>
    <SeriesStripes colors={weathertech.brand.stripes} className="topbar-stripes imsa-stripes" />

    <main className="imsa-main">
      <div hidden={!!car}>
        {catchUpCard}
        {view === 'Timing' && <div className={liveBoard ? 'imsa-split' : 'imsa-split is-off'}>
          <div className="imsa-split-main">
            {liveBoard ? <>
              <ImsaTimingStatus data={liveBoard} age={live.age} state={live.state}
                title={liveEvent?.name ?? (liveBoard.event || 'WeatherTech timing')} track={liveEvent?.track} />
              <ClassFilters value={classFilter} onChange={setClassFilter} />
              <BattlesCard seriesId="weathertech" classId={classFilter} />
              <ImsaLiveBoard data={liveBoard} classFilter={classFilter}
                onOpen={(number) => openCar({ number, source: 'live', eventId: liveEvent?.id })} />
            </> : <>
              {nextEvent ? <NextEvent event={nextEvent} now={live.now} /> : <EventHeader title="WeatherTech timing" />}
              <div className="imsa-empty">
                <p role="status">{live.failed ? 'Live timing unavailable.' : live.loaded ? 'No session on track.' : 'Checking for live timing…'}</p>
                <button type="button" onClick={() => switchView('Schedule')}>View schedule</button>
              </div>
              <LastRecordedRace />
            </>}
            <div className="imsa-links imsa-attribution">
              <ExternalLink href={timingUrl}>IMSA Live Timing</ExternalLink>
            </div>
          </div>
          <div className="imsa-weather"><WeatherCard seriesId="weathertech" /></div>
        </div>}

        {view === 'Preview' && <RacePreviewView seriesId="weathertech" />}
        {view === 'Recap' && <RaceRecapView seriesId="weathertech" />}
        {view === 'Replay' && <ReplayTab seriesId="weathertech" />}
        {view === 'Standings' && <StandingsTab seriesId="weathertech" />}
        {view === 'My drivers' && <MyDriversTab />}
        {view === 'Scanner' && <ScannerView
          entryList={nextRace && raceEntries?.length ? { name: `${nextRace.name} ${nextRace.starts.slice(0, 4)}`, entries: raceEntries } : undefined} />}

        {view === 'Cars' && <CarsView
          contextId={carContextId} setContextId={setCarEventId} event={carEvent} installed={installed}
          guides={guides} weekend={weekend} hasLiveSession={!!liveBoard}
          live={liveBoard && carContextId === (liveEvent?.id ?? '') ? liveBoard : null}
          classFilter={classFilter} setClassFilter={setClassFilter} onOpen={openCar} />}

        {view === 'Schedule' && (pastId ? <>
          <button type="button" className="imsa-back" onClick={() => setPastId(undefined)}>‹ Schedule</button>
          {pastId === archiveId ? <>
            <EventHeader title={weekend?.name ?? '2026 Rolex 24 at Daytona'} subtitle={weekend && `${weekend.venue} · ${weekend.dates}`} />
            {weekend ? <Archive weekend={weekend} onOpen={(number) => openCar({ number, source: 'entry', eventId: archiveId })} />
              : <p role="status">{archiveFailed ? 'The Daytona archive could not load.' : 'Loading Daytona archive…'}</p>}
            <ExternalLink href={archiveResultsUrl}>Official IMSA results</ExternalLink>
          </> : <>
            <EventHeader title={recorded.data?.event ?? calendar.find((event) => event.id === pastId)?.name ?? 'Race results'}
              subtitle={recorded.data && `Recorded timing · ${recordedAt.format(recorded.data.updatedAt)}`} />
            {recorded.data ? <>
              <ClassFilters value={classFilter} onChange={setClassFilter} />
              <ImsaLiveBoard data={recorded.data} classFilter={classFilter} recorded
                onOpen={(number) => openCar({ number, source: 'recorded', eventId: pastId })} />
            </> : <p role="status">{recorded.failed ? 'No recorded timing is available.' : 'Loading recorded timing…'}</p>}
            <ExternalLink href={resultsUrl}>Official IMSA results</ExternalLink>
          </>}
        </> : <Schedule now={live.now} upcoming={upcoming} past={calendar.filter(isPast)} onPast={(id) => { setPastId(id); window.scrollTo(0, 0); }}
          onCars={(id) => { setCarEventId(id); switchView('Cars'); }} />)}
      </div>

      {car && <CarDetails key={`${car.eventId}:${car.number}`} number={car.number} entry={selectedEntry} timing={carTiming}
        stale={carStale} status={carStatus} session={carSession}
        picture={<CarPicture guide={carArtwork} number={car.number} caption />}
        guideUrl={guideLink(currentGuide) ?? (car.eventId === archiveId ? weekend?.guideUrl : undefined)}
        zone={calendar.find(({ id }) => id === car.eventId)?.zone}
        archive={car.eventId === archiveId} onClose={closeCar} />}
    </main>
    <Radio frequency={radioEvent?.frequency} track={radioEvent?.track} />
  </div>;
}

function EventHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return <header className="imsa-event-header">
    {children}
    <h1>{title || 'WeatherTech timing'}</h1>
    {subtitle && <p className="secondary">{subtitle}</p>}
  </header>;
}

const recordedAt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'shortGeneric',
});

/** The next event with a countdown to its race, its next timed session, or its first day. */
export function NextEvent({ event, now }: { event: ImsaEvent; now: number }) {
  const day = trackDate(now, event.zone);
  const sessions = event.sessions ?? [];
  const startOf = (session: ImsaScheduledSession) => 'startsAt' in session ? Date.parse(session.startsAt) : null;
  const ahead = (session: ImsaScheduledSession) => {
    const at = startOf(session);
    return at === null ? 'date' in session && session.date >= day : at > now;
  };
  const target = sessions.find((session) => session.race && ahead(session)) ?? sessions.find(ahead);
  const at = target ? startOf(target) : null;
  const date = target && 'date' in target ? target.date : event.starts;
  const left = countdown(now, date, at, event.zone);
  return <div className="imsa-next">
    <NextUp heading="h1"
      kicker={day >= event.starts ? 'This weekend' : event.id === 'roar-2027' ? 'Next event' : 'Next race'}
      title={event.name}
      detail={<>{event.track}<br />{weekendDates(event)}{target && ` · ${target.race ? 'Race' : target.name} ${at === null ? `${shortDate(date)}, time TBA` : localTime(at, event.zone)}`}</>}
      left={left} to={!target ? 'to the weekend' : target.race ? 'to the race' : `to ${target.name}`} />
  </div>;
}

type LastRace = { race?: ImsaLive & { id: string; name: string }; none?: boolean };

/** Empty if the server can't be read: that is not the same as having no recording. */
export async function lastRecordedRace(): Promise<LastRace> {
  try {
    const last = [...await api.imsaRecordings()].sort((a, b) => b.updatedAt - a.updatedAt)[0];
    const board = last && await api.imsaRecording(last.id);
    return board && imsaFlag(board.flag) === 'checkered' ? { race: { ...board, id: last.id, name: last.name } } : { none: true };
  } catch {
    return {};
  }
}

/** Class winners of the most recent race this server recorded, if it saw the finish. */
export function LastRecordedRace() {
  const [state, setState] = useState<LastRace>({});
  useEffect(() => {
    let active = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const load = () => void lastRecordedRace().then((next) => {
      if (!active) return;
      setState(next);
      // Empty means the server couldn't be read.
      if (!next.race && !next.none) retry = setTimeout(load, RETRY);
    });
    load();
    return () => { active = false; clearTimeout(retry); };
  }, []);
  const { race, none } = state;
  if (none) return <p className="secondary imsa-no-winner">No last winner to show. This server has no recording of the last race’s finish.</p>;
  if (!race) return null;
  const winners = weathertech.classes.flatMap(({ id }) => race.cars.find((car) => car.classId === id && car.classPosition === 1) ?? []);
  return <section className="imsa-winners" aria-label="Last recorded race">
    <h2>Last recorded race</h2>
    <p className="secondary">{race.name} · {recordedAt.format(race.updatedAt)} · Unofficial</p>
    <ul>{winners.map((car) => {
      const entry = officialEntries[race.id]?.find(({ number, classId }) => number === car.number && classId === car.classId);
      return <li key={car.number} style={classStyle(car.classId)}>
        <span className="imsa-winner-class">{classNameOf(car.classId)} winner</span>
        <CarNumber number={car.number} classId={car.classId} />
        <strong>{entry?.team ?? car.team ?? car.vehicle ?? `Car ${car.number}`}</strong>
      </li>;
    })}</ul>
  </section>;
}

function Radio({ frequency, track }: { frequency?: string; track?: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState(false);

  async function toggle() {
    const player = audio.current;
    if (!player) return;
    if (!player.paused) {
      player.pause();
      return;
    }
    if (error) player.load();
    setError(false);
    setConnecting(true);
    try {
      await player.play();
    } catch (reason) {
      if (!(reason instanceof DOMException && reason.name === 'AbortError')) setError(true);
    } finally {
      setConnecting(false);
    }
  }

  return <footer className="imsa-radio" aria-label="IMSA Radio">
    <div className="imsa-radio-inner">
      <audio ref={audio} preload="none" src={streamUrl} onPlaying={() => setPlaying(true)}
        onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} onError={() => { setPlaying(false); setError(true); }} />
      <button type="button" className="imsa-play" aria-label={playing ? 'Pause IMSA Radio' : 'Play IMSA Radio'}
        onClick={toggle} disabled={connecting}>{playing ? 'Ⅱ' : '▶'}</button>
      <div className="imsa-radio-meta">
        <ExternalLink href={radioUrl}>IMSA Radio ↗</ExternalLink>
        <small role="status">{error ? 'Stream unavailable' : connecting ? 'Connecting…' : playing ? 'Playing' : 'Live commentary'}</small>
      </div>
      {frequency && <p className="imsa-frequency"><b>{frequency}</b> {track?.replace(/ International (?:Speedway|Raceway)$/, '')} at track</p>}
      <ExternalLink href={alKamelUrl}>Al Kamel ↗</ExternalLink>
    </div>
  </footer>;
}

function CarsView({ contextId, setContextId, event, installed, guides, weekend, hasLiveSession, live, classFilter, setClassFilter, onOpen }: {
  contextId: string;
  setContextId: (id: string | undefined) => void;
  event?: ImsaEvent;
  installed?: ImsaGuide;
  guides: ImsaGuide[];
  weekend?: ImsaWeekend;
  hasLiveSession: boolean;
  live: ImsaLive | null;
  classFilter: string;
  setClassFilter: (value: string) => void;
  onOpen: (selection: CarSelection) => void;
}) {
  const [query, setQuery] = useState('');
  const custom = guides.find(({ id }) => id === contextId);
  const guide = installed ?? custom;
  const archive = contextId === archiveId;
  const roster = (archive ? weekend?.entries : officialEntries[contextId]) ?? guide?.entries ?? [];
  const entries = new Map(roster.map((entry) => [entry.number, entry]));
  const liveEntries = new Map(live?.cars.map((car) => [car.number, car]));
  const numbers = [...new Set([...entries.keys(), ...liveEntries.keys(), ...guide?.cars ?? []])]
    .sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
  const supportsClasses = entries.size > 0 || liveEntries.size > 0;
  const search = fold(query.trim());
  const numberOnly = search.startsWith('#');
  const matches = numbers.filter((number) => {
    const entry = entries.get(number);
    const row = liveEntries.get(number);
    return (!supportsClasses || !classFilter || (entry?.classId ?? row?.classId) === classFilter)
      && (numberOnly ? number === search.slice(1).trim()
        : [number, entry?.team, entry?.vehicle, ...entry?.drivers ?? [], row?.driver, row?.team, row?.vehicle]
          .some((field) => field && fold(field).includes(search)));
  });
  const link = guideLink(guide) ?? (archive ? weekend?.guideUrl : undefined);
  const customGuides = guides.filter((item) => item.id !== archiveId && !calendar.some((e) => e.id === (item.eventId ?? item.id)));

  return <>
    <EventHeader title="Cars" subtitle={event?.name ?? (archive ? '2026 Rolex 24 at Daytona' : guide?.label ?? live?.event)} />
    <div className="imsa-filters">
      <label>Event or guide
        <select value={contextId} onChange={(e) => { setContextId(e.target.value || undefined); setClassFilter(''); setQuery(''); }}>
          <option value="">{hasLiveSession ? 'Current timing session' : 'Choose an event'}</option>
          {calendar.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          <option value={archiveId}>2026 Rolex 24 at Daytona</option>
          {customGuides.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          {contextId && !event && !archive && !customGuides.some((item) => item.id === contextId)
            && <option value={contextId}>{guide?.label ?? contextId}</option>}
        </select>
      </label>
      <label>Find a car
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Number, team, or driver" />
      </label>
    </div>
    {supportsClasses && <ClassFilters value={classFilter} onChange={setClassFilter} />}
    <div className="imsa-links imsa-car-sources">
      {link && <ExternalLink href={link}>Spotter guide</ExternalLink>}
      {event?.entryUrl && <EntryListLink event={event} />}
      {event && !link && <ExternalLink href={event.url}>IMSA event page</ExternalLink>}
    </div>
    {matches.length ? <ul className="imsa-entries">
      {matches.map((number) => {
        const entry = entries.get(number);
        const row = liveEntries.get(number);
        const classId = entry?.classId ?? row?.classId;
        return <li key={number}>
          <button type="button" style={classId ? classStyle(classId) : undefined}
            onClick={() => onOpen({ number, source: 'entry', eventId: contextId || undefined, guide })}>
            {guide?.cars.includes(number) ? <CarPicture guide={guide} number={number} />
              : <span className="imsa-card-blank" aria-hidden="true">{number}</span>}
            <span className="imsa-car-card-label">
              <CarNumber number={number} classId={classId} />
              <span><strong>{entry?.team || row?.team || row?.driver || `Car ${number}`}</strong>
                <small className="secondary">{[classId && classNameOf(classId), entry?.vehicle ?? row?.vehicle].filter(Boolean).join(' · ')}</small></span>
            </span>
          </button>
        </li>;
      })}
    </ul> : <p className="imsa-empty" role="status">{numbers.length ? 'No cars match your search.' : 'An entry list or spotter guide is not available for this event yet.'}</p>}
  </>;
}

function Schedule({ now, upcoming, past, onPast, onCars }: {
  now: number;
  upcoming: ImsaEvent[];
  past: ImsaEvent[];
  onPast: (id: string) => void;
  onCars: (id: string) => void;
}) {
  const [recordings, setRecordings] = useState<ImsaRecordedRace[]>([]);
  const [recordingsFailed, setRecordingsFailed] = useState(false);
  useEffect(() => {
    let active = true;
    api.imsaRecordings().then(
      (data) => { if (active) setRecordings(data); },
      () => { if (active) setRecordingsFailed(true); },
    );
    return () => { active = false; };
  }, []);

  const [next] = upcoming;
  const calendarIds = new Set(calendar.map((event) => event.id));
  const olderRecordings = recordings.filter(({ id }) => !calendarIds.has(id)).filter(
    (recording) => !(/daytona|rolex 24/i.test(recording.name) && trackDate(recording.updatedAt, 'America/New_York').startsWith('2026-01')),
  );

  return <>
    {next ? <NextEvent event={next} now={now} /> : <EventHeader title="WeatherTech schedule" />}
    <div className="imsa-split is-off">
      <div className="imsa-split-main">
        <section className="imsa-schedule" aria-label="Upcoming events">
          <h2>2027 season</h2>
          <ol className="imsa-season">
            {upcoming.map((event) => <li key={event.id} className={event === next ? 'is-next' : undefined}>
              <SeasonEvent event={event} open={event === next} onCars={onCars} />
            </li>)}
          </ol>
          {!upcoming.length && <p className="secondary">No upcoming events in this calendar.</p>}
          <p className="imsa-links"><a href={calendarFile('weathertech')}>Add season to calendar</a></p>
          <p className="imsa-attribution secondary"><ExternalLink href={watchSource.url}>{watchSource.label}</ExternalLink></p>
          <p className="imsa-attribution secondary"><ExternalLink href={calendarSource}>Official IMSA calendar</ExternalLink> · checked {checked}</p>
        </section>

        <VenueMaps />

        <section className="imsa-schedule" aria-label="Past events">
          <h2>Past</h2>
          {recordingsFailed && <p role="status">Recorded timing could not load.</p>}
          {[...past].reverse().map((event) => <div key={event.id} className="imsa-past-row">
            <span><strong>{event.name}</strong><small className="secondary">{weekendDates(event)} · {event.track}</small></span>
            <div className="imsa-links">
              {recordings.some(({ id }) => id === event.id) && <button type="button" onClick={() => onPast(event.id)}>Recorded timing</button>}
              <ExternalLink href={resultsUrl}>IMSA results</ExternalLink>
            </div>
          </div>)}
          {olderRecordings.map((race) => <div key={race.id} className="imsa-past-row">
            <span><strong>{race.name}</strong><small className="secondary">{new Date(race.updatedAt).getUTCFullYear()}</small></span>
            <button type="button" onClick={() => onPast(race.id)}>Recorded timing</button>
          </div>)}
          <div className="imsa-past-row">
            <span><strong>Rolex 24 at Daytona</strong><small className="secondary">January 2026</small></span>
            <button type="button" onClick={() => onPast(archiveId)}>View archive</button>
          </div>
        </section>
      </div>
      <div className="imsa-weather"><WeatherCard seriesId="weathertech" /></div>
    </div>
  </>;
}

const checked = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(Date.parse(calendarVerified));

/** One event on the season line; its sessions are grouped by day at the track. */
function SeasonEvent({ event, open, onCars }: { event: ImsaEvent; open: boolean; onCars: (id: string) => void }) {
  const [expanded, setExpanded] = useState(open);
  const watch = imsaWatch.find((item) => item.eventId === event.id);
  const zone = trackClock(event.zone);
  const broadcasts = watch?.broadcasts ?? [];
  const days = new Map<string, { name: string; watch: string | null; session?: ImsaScheduledSession }[]>();
  for (const item of watch?.sessions ?? []) {
    const session = event.sessions?.find(({ name }) => name === item.name);
    // The race's channels and air times are in the list below, so they aren't repeated here.
    const listed = item.kind === 'race' && broadcasts.length > 0;
    if (listed && !session) continue;
    const day = !session ? '' : 'date' in session ? session.date : trackDate(Date.parse(session.startsAt), event.zone);
    days.set(day, [...days.get(day) ?? [], { name: item.name, watch: listed ? null : item.watch, session }]);
  }
  const month = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(new Date(event.starts));

  return <details open={expanded} onToggle={(e) => setExpanded(e.currentTarget.open)}>
    <summary>
      <span className="imsa-event-date" aria-hidden="true"><b>{Number(event.starts.slice(8))}</b>{month}</span>
      <span><strong>{event.name}</strong><small className="secondary">{weekendDates(event)} · {event.track}</small></span>
    </summary>
    <div className="imsa-event-details">
      {!event.sessions?.length && <p className="secondary">Session times TBA</p>}
      {!!event.sessions?.length && event.sessionRevision && <p className="secondary">Provisional IMSA schedule · {publicationDate(event.sessionRevision)}</p>}
      {[...days].map(([day, rows]) => <div key={day} className="imsa-day">
        {day && <h3>{shortDate(day)}{rows.some((row) => row.session && 'startsAt' in row.session) && <span> · {zone.name}</span>}</h3>}
        <ul className="imsa-sessions">
          {rows.map((row) => <li key={row.name}>
            {row.session && <SessionTime session={row.session} zone={event.zone} />}
            <span className="imsa-session-name">{row.name}</span>
            {row.watch && <small className="imsa-watch secondary">Watch: {row.watch}</small>}
          </li>)}
        </ul>
      </div>)}
      {event.sessions?.every((session) => 'date' in session) && <p className="secondary">More sessions TBA</p>}
      {broadcasts.length > 0 && <div className="imsa-day">
        <h3>TV and streaming</h3>
        <ul className="imsa-sessions">
          {broadcasts.map((item) => <li key={`${item.title}-${item.date}-${item.timeET}`}>
            <span className="imsa-session-time">{item.date ? shortDate(item.date) : 'Date TBA'}<br />{item.timeET ?? 'Time TBA'}</span>
            <span className="imsa-session-name">{item.title}</span>
            <small className="imsa-watch secondary">Watch: {item.watch}</small>
          </li>)}
        </ul>
      </div>}
      {watch?.note && <p className="secondary">{watch.note}</p>}
      {event.frequency && <p>{event.frequency} at track</p>}
      <div className="imsa-links">
        <ExternalLink href={event.url}>IMSA event schedule</ExternalLink>
        {event.sessionSource && <ExternalLink href={event.sessionSource}>
          {event.sessionRevision ? 'Provisional schedule PDF' : 'Official race date'}
        </ExternalLink>}
        {event.entryUrl && <EntryListLink event={event} />}
        {event.venueInfoUrl && <ExternalLink href={event.venueInfoUrl}>Track fan information</ExternalLink>}
        <a href={calendarFile('weathertech', `weathertech-${event.id}`)}>Add to calendar</a>
        <button type="button" onClick={() => onCars(event.id)}>View cars</button>
      </div>
    </div>
  </details>;
}

const publicationDate = (date: string) => new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
}).format(new Date(date));

function EntryListLink({ event }: { event: ImsaEvent }) {
  return event.entryUrl && <ExternalLink href={event.entryUrl}>
    IMSA pre-event entry list{event.entryRevision && ` · ${publicationDate(event.entryRevision)}`}
  </ExternalLink>;
}

function SessionTime({ session, zone }: { session: ImsaScheduledSession; zone: string }) {
  if ('date' in session) return <span className="imsa-session-time">Time TBA</span>;
  const { time } = trackClock(zone);
  const start = Date.parse(session.startsAt);
  const end = session.endsAt ? Date.parse(session.endsAt) : undefined;
  const endDay = end !== undefined && trackDate(end, zone) !== trackDate(start, zone)
    ? `${new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: zone }).format(end)} ` : '';
  return <span className="imsa-session-time">
    <time dateTime={session.startsAt}>{time(start)}</time>
    {end !== undefined && <> – <time dateTime={session.endsAt}>{endDay}{time(end)}</time></>}
  </span>;
}

function useRecordedBoard(id?: string) {
  const [response, setResponse] = useState<{ id: string; data?: ImsaLive }>();
  useEffect(() => {
    if (!id || id === archiveId) return;
    let active = true;
    api.imsaRecording(id).then(
      (data) => { if (active) setResponse({ id, data }); },
      () => { if (active) setResponse({ id }); },
    );
    return () => { active = false; };
  }, [id]);
  const current = response?.id === id ? response : undefined;
  return { data: current?.data, failed: !!current && !current.data };
}

function Archive({ weekend, onOpen }: { weekend: ImsaWeekend; onOpen: (number: string) => void }) {
  const initial = weekend.snapshots[0];
  const [snapshotId, setSnapshotId] = useState(weekend.snapshots.find(({ id }) => id === 'race-final')?.id ?? initial?.id);
  const [snapshot, setSnapshot] = useState<ImsaSnapshot>();
  const [failedSnapshot, setFailedSnapshot] = useState<string>();
  const [classFilter, setClassFilter] = useState('');
  const sessionId = weekend.snapshots.find(({ id }) => id === snapshotId)?.sessionId;
  const entries = new Map(weekend.entries.map((entry) => [entry.number, entry]));
  const selected = snapshot?.id === snapshotId ? snapshot : undefined;
  const checkpoints = weekend.snapshots.filter(({ sessionId: id }) => id === sessionId);

  useEffect(() => {
    if (!snapshotId) return;
    let active = true;
    setFailedSnapshot(undefined);
    api.imsaSnapshot(snapshotId).then(
      (data) => { if (active) setSnapshot(data); },
      () => { if (active) setFailedSnapshot(snapshotId); },
    );
    return () => { active = false; };
  }, [snapshotId]);

  return <>
    <div className="imsa-filters">
      <label>Session
        <select value={sessionId} onChange={(e) => setSnapshotId(weekend.snapshots.find((item) => item.sessionId === e.target.value)?.id)}>
          {weekend.sessions.map((session) => <option key={session.id} value={session.id}
            disabled={!weekend.snapshots.some((item) => item.sessionId === session.id)}>
            {session.name} · {localTime(Date.parse(session.startsAt), 'America/New_York')}
          </option>)}
        </select>
      </label>
      {checkpoints.length > 1 && <label>Checkpoint
        <select value={snapshotId} onChange={(e) => setSnapshotId(e.target.value)}>
          {checkpoints.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>}
    </div>
    <ClassFilters value={classFilter} onChange={setClassFilter} />
    {selected ? <>
      <TimingTable label={selected.label} entries={entries} onSelect={(entry) => onOpen(entry.number)}
        results={selected.results.filter((row) => !classFilter || entries.get(row.number)?.classId === classFilter)} />
      <div className="imsa-links imsa-attribution">
        {selected.sources.map((source) => <ExternalLink key={source.url} href={source.url}>{source.label}</ExternalLink>)}
      </div>
    </> : <p role="status">{failedSnapshot === snapshotId ? 'These results could not load.' : 'Loading results…'}</p>}
  </>;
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
      <table className="imsa-timing imsa-results">
        <caption>{label}</caption>
        <thead><tr>
          <th scope="col">Overall</th><th scope="col">Class pos.</th><th scope="col">Entry</th>
          <th scope="col">Class gap</th><th scope="col">Laps</th><th scope="col">Best lap</th>
          {showPits && <th scope="col">Pit stops</th>}
        </tr></thead>
        <tbody>{results.map((result) => {
          const entry = entries.get(result.number);
          return (
            <tr key={result.number} className={entry && 'imsa-row'} style={entry && classStyle(entry.classId)}>
              <td className="imsa-pos">{result.position ?? '—'}</td>
              <td>{result.classPosition ?? '—'}</td>
              <th scope="row">
                {entry ? <button type="button" className="imsa-entry-button" onClick={() => onSelect(entry)}>
                  <CarNumber number={entry.number} classId={entry.classId} />
                  <span><strong>{entry.team}</strong><br /><span className="secondary">{classNameOf(entry.classId)}</span></span>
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

function CarDetails({ number, entry, timing, stale, status, session, zone, picture, guideUrl, archive, onClose }: {
  number: string;
  entry?: ImsaEntry;
  timing?: ImsaLiveCar;
  stale: boolean;
  status?: Parameters<typeof CarStatus>[0];
  session?: HistorySession;
  zone?: string;
  picture: ReactNode;
  guideUrl?: string;
  archive: boolean;
  onClose: () => void;
}) {
  const back = useRef<HTMLButtonElement>(null);
  const classId = entry?.classId ?? timing?.classId;
  const vehicle = entry?.vehicle ?? timing?.vehicle;
  const guidePage = entry?.guidePage && guideUrl ? `${guideUrl}#page=${entry.guidePage}` : guideUrl;
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    back.current?.focus();
    back.current?.scrollIntoView({ block: 'start' });
  }, []);

  const lineup = <>
    {!!entry?.drivers.length && <section aria-label="Driver lineup">
      <h2>Drivers</h2>
      <ul className="imsa-driver-list">{entry.drivers.map((driver, index) => <li key={`${driver}-${index}`}>{driver}</li>)}</ul>
    </section>}
    {guidePage && <div className="imsa-links">
      {entry?.guidePage && <button type="button" aria-expanded={showGuide} onClick={() => setShowGuide(!showGuide)}>
        {showGuide ? 'Hide guide preview' : 'Preview guide'}
      </button>}
      <ExternalLink href={guidePage}>{entry?.guidePage ? `Open guide on page ${entry.guidePage}` : 'Open spotter guide'}</ExternalLink>
    </div>}
    {showGuide && <iframe className="imsa-guide" title={`Published spotter guide for car ${number}`} src={guidePage} />}
  </>;
  // The right column holds timing or the race report; with neither, the lineup moves there.
  const detailed = !!timing || archive;

  return <article className="imsa-car-detail">
    <button type="button" className="imsa-back" ref={back} onClick={onClose}>‹ Back</button>
    {status && <CarStatus {...status} />}
    <div className="imsa-car-columns">
      <div>
        <div className="imsa-hero" style={classId ? classStyle(classId) : undefined}>
          <header className="imsa-car-heading">
            <CarNumber number={number} classId={classId} />
            <div>
              <h1>{entry?.team || timing?.team || `Car ${number}`}</h1>
              <p>{[classId && classNameOf(classId), vehicle].filter(Boolean).join(' · ')}</p>
            </div>
          </header>
          {picture}
          {timing && <dl className="imsa-car-stats">
            <div><dt>Class pos.</dt><dd>{timing.classPosition ?? '—'}</dd></div>
            <div><dt>Class gap</dt><dd>{timing.classGap ?? '—'}</dd></div>
            <div><dt>Last lap</dt><dd>{timing.lastLap ?? '—'}</dd></div>
            <div><dt>Pit stops</dt><dd>{timing.pitStops ?? '—'}</dd></div>
          </dl>}
        </div>
        {timing?.driver && <p className="imsa-now-driving">Driver <strong>{timing.driver}</strong>{timing.inPit && ' · In pit'}</p>}
        {timing?.sectors && <p>Last lap sectors · {sectorText(timing.sectors)}</p>}
        {detailed && lineup}
      </div>
      <div>
        {timing && <>
          <ClassBattle car={timing} />
          <Stints car={timing} stale={stale} session={session} zone={zone} />
        </>}
        {archive && <CarReport number={number} classId={classId} />}
        {!detailed && lineup}
      </div>
    </div>
  </article>;
}

function CarReport({ number, classId }: { number: string; classId?: string }) {
  const { data: report, failed } = useOnce(api.imsaCarReport, number);

  if (!report) return <p role="status">{failed ? 'Race report unavailable.' : 'Loading race report…'}</p>;
  const timeline = report.stints.length ? reportTimeline(report.stints) : undefined;
  return <section aria-label="Race report" className="imsa-scroll">
    <h2>Race report</h2>
    <p>Best sectors · {report.sectors.map((sector, index) => `S${index + 1} ${sector ?? '—'}`).join(' · ')}</p>
    {timeline && <Timeline {...timeline} classId={classId} />}
    {timeline && <table className="imsa-timing imsa-report">
      <caption>Driver stints · Eastern time</caption>
      <thead><tr><th scope="col">Driver</th><th scope="col">Start</th><th scope="col">End</th><th scope="col">Duration</th></tr></thead>
      <tbody>{report.stints.map((stint) => <tr key={`${stint.driver}-${stint.start}`} style={{ '--driver': driverColor(stint.driver, timeline.drivers) } as CSSProperties}>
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
  </section>;
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
}
