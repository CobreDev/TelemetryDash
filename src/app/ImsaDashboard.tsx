import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  archiveId, archiveResultsUrl, calendar, calendarSource, calendarVerified, matchImsaEvent,
  radioUrl, resultsUrl, trackDate, type ImsaEvent, type ImsaScheduledSession,
} from '../data/imsa/calendar';
import rosters from '../data/imsa/daytona-2027-entries.json';
import type { ImsaCarReport, ImsaEntry, ImsaGuide, ImsaLive, ImsaLiveCar, ImsaRecordedRace, ImsaResult, ImsaSnapshot, ImsaWeekend } from '../data/imsa/types';
import { weathertech } from '../series/profiles';
import { themeVars } from '../tokens/tokens';
import { api } from './api';
import { CarPicture, guideFor, guideLink, pictureGuide, useImsaGuides } from './ImsaGuides';
import { ClassBattle, Stints, type HistorySession } from './ImsaStints';
import { CarNumber, ClassFilters, classNameOf, classStyle, ImsaLiveBoard, ImsaTimingStatus, sectorText, useImsaLive } from './ImsaLive';
import { reportTimeline, Timeline } from './ImsaTimeline';
import { SeriesStripes } from './SeriesStripes';
import { useTheme } from './useTheme';
import { WeatherCard } from './WeatherCard';
import { imsaWatch, watchSource } from '../data/imsa/watch';
import './imsa.css';

const officialEntries: Record<string, ImsaEntry[]> = rosters;
const timingUrl = 'https://scoring.imsa.com/';
const alKamelUrl = 'https://livetiming.alkamelsystems.com/IMSA';
const streamUrl = 'https://direct-radioshow.sharp-stream.com/radioshow2.mp3';
const imsaLogo = 'https://res.cloudinary.com/nascarnextgen/image/upload/c_scale,w_150/q_auto/f_auto/v1/688503726780c9ca9b3a881d_IMSA_4C_imsa';
const views = ['Timing', 'Cars', 'Schedule'] as const;
type View = typeof views[number];
type CarSelection = {
  number: string;
  eventId?: string;
  source: 'live' | 'recorded' | 'entry';
  guide?: ImsaGuide;
  lastTiming?: ImsaLiveCar;
  liveSession?: string;
  updatedAt?: number;
};
const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

function weekendDates(event: ImsaEvent) {
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
  return formatter.formatRange(new Date(event.starts), new Date(event.ends));
}

function localTime(startsAt: string, zone: string, showZone = true) {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: zone, timeZoneName: showZone ? 'short' : undefined,
  }).format(new Date(startsAt));
}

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
  const carSession = car?.liveSession
    ? { key: car.liveSession, updatedAt: (onAir ? liveBoard?.updatedAt : car.updatedAt) ?? 0 } : undefined;
  const currentGuide = car && (guideFor(withArchiveEntries, car.eventId) ?? car.guide);
  const selectedEntry = car?.eventId === archiveId
    ? weekend?.entries.find(({ number }) => number === car.number)
    : (officialEntries[car?.eventId ?? ''] ?? currentGuide?.entries)?.find(({ number }) => number === car?.number);
  const carArtwork = car && pictureGuide(withArchiveEntries, currentGuide, car.number, selectedEntry ?? (
    carTiming?.team && carTiming.vehicle ? { team: carTiming.team, vehicle: carTiming.vehicle } : undefined
  ));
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
        {view === 'Timing' && <>
          {liveBoard ? <>
            <ImsaTimingStatus data={liveBoard} age={live.age} state={live.state}
              title={liveEvent?.name ?? (liveBoard.event || 'WeatherTech timing')} track={liveEvent?.track} />
            <ClassFilters value={classFilter} onChange={setClassFilter} />
            <ImsaLiveBoard data={liveBoard} classFilter={classFilter}
              onOpen={(number) => openCar({ number, source: 'live', eventId: liveEvent?.id })} />
          </> : <>
            {nextEvent ? <NextEvent event={nextEvent} now={live.now} /> : <EventHeader title="WeatherTech timing" />}
            <div className="imsa-empty">
              <p role="status">{live.failed ? 'Live timing is temporarily unavailable.' : live.loaded ? 'No session on track.' : 'Checking for live timing…'}</p>
              <button type="button" onClick={() => switchView('Schedule')}>View schedule</button>
            </div>
          </>}
          <div className="imsa-weather"><WeatherCard seriesId="weathertech" /></div>
          <div className="imsa-links imsa-attribution">
            <ExternalLink href={timingUrl}>IMSA Live Timing</ExternalLink>
            <ExternalLink href={alKamelUrl}>Al Kamel Live Timing</ExternalLink>
          </div>
        </>}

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
              subtitle={recorded.data && `Recorded timing · ${new Date(recorded.data.updatedAt).toLocaleString()}`} />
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
        stale={carStale} session={carSession}
        picture={<CarPicture guide={carArtwork} number={car.number} caption />}
        guideUrl={guideLink(currentGuide) ?? (car.eventId === archiveId ? weekend?.guideUrl : undefined)}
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

function NextEvent({ event, now }: { event: ImsaEvent; now: number }) {
  const day = trackDate(now, event.zone);
  const race = event.sessions?.find((session) => session.race);
  const hours = race && 'startsAt' in race ? Math.ceil((Date.parse(race.startsAt) - now) / 3_600_000) : 0;
  const countdown = hours > 24 ? `${Math.ceil(hours / 24)} days` : hours > 0 ? `${hours} hr` : undefined;
  return <EventHeader title={event.track} subtitle={`${event.name} · ${weekendDates(event)}`}>
    <p className="imsa-kicker">{day >= event.starts ? 'This weekend' : event.id === 'roar-2027' ? 'Next event' : 'Next race'}
      {countdown && ` · starts in ${countdown}`}</p>
  </EventHeader>;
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
        <small role="status">{error ? 'Stream unavailable' : connecting ? 'Connecting…' : frequency ? `${track?.replace(/ International (?:Speedway|Raceway)$/, '')} · ${frequency} at track` : playing ? 'Playing' : 'Live commentary'}</small>
      </div>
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
          <button type="button" onClick={() => onOpen({ number, source: 'entry', eventId: contextId || undefined, guide })}>
            <CarPicture guide={guide} number={number} />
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
    <section className="imsa-schedule" aria-label="Upcoming events">
      <h2>2027 season</h2>
      {upcoming.map((event) => {
        const watch = imsaWatch.find((item) => item.eventId === event.id);
        return <details key={event.id}>
        <summary>
          <span className="imsa-event-date">{weekendDates(event)}</span>
          <span><strong>{event.name}</strong><small className="secondary">{event.track}</small></span>
        </summary>
        <div className="imsa-event-details">
          {!event.sessions?.length && <p className="secondary">Session times TBA</p>}
          {!!watch?.sessions.length && <>
            {event.sessionRevision && <p className="secondary">Provisional IMSA schedule · {publicationDate(event.sessionRevision)} · Track local time</p>}
            <ul className="imsa-sessions">
              {watch.sessions.map((item) => {
                const session = event.sessions?.find(({ name }) => name === item.name);
                return <li key={item.name}>
                  <span>{item.name}</span>
                  {session && <SessionTime session={session} zone={event.zone} />}
                  <small className="imsa-watch secondary">Watch: {item.watch}</small>
                </li>;
              })}
            </ul>
            {event.sessions?.every((session) => 'date' in session) && <p className="secondary">Full session schedule TBA</p>}
          </>}
          {!!watch?.broadcasts.length && <ul className="imsa-sessions" aria-label="TV and streaming windows">
            {watch.broadcasts.map((item) => <li key={`${item.title}-${item.date}-${item.timeET}`}>
              <span>{item.title} · {item.watch}</span>
              <span>{item.date ? shortDate(item.date) : 'Date TBA'} · {item.timeET ?? 'Time TBA'}</span>
            </li>)}
          </ul>}
          {watch?.note && <p className="secondary">{watch.note}</p>}
          {event.frequency && <p>{event.frequency} at track</p>}
          <div className="imsa-links">
            <ExternalLink href={event.url}>IMSA event schedule</ExternalLink>
            {event.sessionSource && <ExternalLink href={event.sessionSource}>
              {event.sessionRevision ? 'Provisional schedule PDF' : 'Official race date'}
            </ExternalLink>}
            {event.entryUrl && <EntryListLink event={event} />}
            {event.venueInfoUrl && <ExternalLink href={event.venueInfoUrl}>Track fan information</ExternalLink>}
            <button type="button" onClick={() => onCars(event.id)}>View cars</button>
          </div>
        </div>
      </details>;
      })}
      {!upcoming.length && <p className="secondary">No upcoming events in this calendar.</p>}
      <p className="imsa-attribution secondary"><ExternalLink href={watchSource.url}>{watchSource.label}</ExternalLink></p>
      <p className="imsa-attribution secondary"><ExternalLink href={calendarSource}>Official IMSA calendar</ExternalLink> · Verified {calendarVerified}</p>
    </section>

    <div className="imsa-weather"><WeatherCard seriesId="weathertech" /></div>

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
  </>;
}

const shortDate = (date: string) => new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(date));

const publicationDate = (date: string) => new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
}).format(new Date(date));

function EntryListLink({ event }: { event: ImsaEvent }) {
  return event.entryUrl && <ExternalLink href={event.entryUrl}>
    IMSA pre-event entry list{event.entryRevision && ` · ${publicationDate(event.entryRevision)}`}
  </ExternalLink>;
}

function SessionTime({ session, zone }: { session: ImsaScheduledSession; zone: string }) {
  if ('date' in session) {
    const date = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
    return <span><time dateTime={session.date}>{date.format(new Date(session.date))}</time> · Time TBA</span>;
  }

  const endsAt = session.endsAt;
  const clock = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  const sameDay = endsAt && trackDate(Date.parse(session.startsAt), zone) === trackDate(Date.parse(endsAt), zone);
  return <span>
    <time dateTime={session.startsAt}>{localTime(session.startsAt, zone, !sameDay)}</time>
    {endsAt && <> – <time dateTime={endsAt}>{sameDay ? clock.format(new Date(endsAt)) : localTime(endsAt, zone)}</time></>}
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
            {session.name} · {localTime(session.startsAt, 'America/New_York')}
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

function CarDetails({ number, entry, timing, stale, session, picture, guideUrl, archive, onClose }: {
  number: string;
  entry?: ImsaEntry;
  timing?: ImsaLiveCar;
  stale: boolean;
  session?: HistorySession;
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

  return <article className="imsa-car-detail">
    <button type="button" className="imsa-back" ref={back} onClick={onClose}>‹ Back</button>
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
    {timing && <>
      {timing.driver && <p>Driver <strong>{timing.driver}</strong>{timing.inPit && ' · In pit'}</p>}
      {timing.sectors && <p>Last lap sectors · {sectorText(timing.sectors)}</p>}
      <ClassBattle car={timing} stale={stale} />
      <Stints car={timing} stale={stale} session={session} />
    </>}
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
    {archive && <CarReport number={number} classId={classId} />}
  </article>;
}

function CarReport({ number, classId }: { number: string; classId?: string }) {
  const [report, setReport] = useState<ImsaCarReport>();
  const [reportError, setReportError] = useState(false);

  function loadReport(open: boolean) {
    if (!open || report) return;
    setReportError(false);
    api.imsaCarReport(number).then(setReport, () => setReportError(true));
  }

  return <details className="imsa-report-details" onToggle={(event) => loadReport(event.currentTarget.open)}>
    <summary>Race report</summary>
    <div className="imsa-scroll">
        {report ? <>
          <p>Best sectors · {report.sectors.map((sector, index) => `S${index + 1} ${sector ?? '—'}`).join(' · ')}</p>
          {report.stints.length > 0 && <Timeline {...reportTimeline(report.stints)} classId={classId} />}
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
    </div>
  </details>;
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
}
