// Big-screen mode: the flag, the clock or laps left and the running order on one screen, for a TV
// or iPad across the room. Laid out on a small fixed-width stage and scaled up to the screen.
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { calendar, matchImsaEvent, trackDate } from '../data/imsa/calendar';
import type { ImsaLiveCar } from '../data/imsa/types';
import type { PaceRankingsCard } from '../cards/paceRankings.model';
import type { SeriesProfile } from '../series/types';
import { weathertech, classNameOf } from '../series/profiles';
import { themeVars } from '../tokens/tokens';
import { api, isNoLive } from './api';
import { useImsaCatchUp } from './CatchUp';
import { CarNumber } from './CarNumber';
import { LastRecordedRace, NextEvent } from './ImsaDashboard';
import { CarNumber as Plate, classStyle, ImsaTimingStatus, useImsaLive } from './ImsaLive';
import { NascarNextUp } from './NoLive';
import { IMSA_PINS, nascarPins, usePins } from './pins';
import { RaceHeader } from './RaceHeader';
import { SeriesStripes } from './SeriesStripes';
import { useSeriesApi } from './useApi';
import type { LiveState } from './useLiveStatus';
import { usePositionChanges } from './usePositionChanges';
import './big.css';

/** The stage is at least this big before scaling, whatever the screen's size. */
const STAGE_WIDTH = 1180;
const STAGE_HEIGHT = 660;
/** Shortest a row of the running order gets, in stage pixels; cars past that are counted, not shrunk. */
const ROW = 29;
const NASCAR_COLUMNS = 3;

/** How far to scale the stage, and the size it has to be to fill a `width` by `height` screen. */
export function stageFor(width: number, height: number) {
  const scale = Math.min(width / STAGE_WIDTH, height / STAGE_HEIGHT);
  return { scale, width: width / scale, height: height / scale };
}

/**
 * The cars a column has room for: the first ones, with any pinned car from further back taking
 * the last unpinned places.
 */
export function carsToShow<T>(cars: T[], room: number, pinned: (car: T) => boolean): T[] {
  if (cars.length <= room) return cars;
  const later = cars.slice(room).filter(pinned);
  const top = cars.slice(0, room);
  for (let at = top.length - 1, needed = later.length; at >= 0 && needed > 0; at--) {
    if (!pinned(top[at]!)) {
      top.splice(at, 1);
      needed--;
    }
  }
  return [...top, ...later].slice(0, room);
}

function useStage() {
  const size = () => stageFor(window.innerWidth, window.innerHeight);
  const [stage, setStage] = useState(size);
  useEffect(() => {
    const resize = () => setStage(size());
    addEventListener('resize', resize);
    return () => removeEventListener('resize', resize);
  }, []);
  return stage;
}

/** An element's height in stage pixels (the scaling doesn't change it). */
function useHeight() {
  const [height, setHeight] = useState(0);
  const [node, setNode] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!node) return;
    const observer = new ResizeObserver(() => setHeight(node.clientHeight));
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [useCallback((element: HTMLElement | null) => setNode(element), []), height] as const;
}

function Screen({ className, style, children }: { className: string; style: CSSProperties; children: ReactNode }) {
  const { scale, width, height } = useStage();
  return (
    <div className={`dash big ${className}`} style={style}>
      <div className="big-stage" style={{ width, height, transform: `scale(${scale})` }}>{children}</div>
    </div>
  );
}

function Exit({ onExit }: { onExit: () => void }) {
  return <button type="button" className="big-exit" onClick={onExit} title="Or press Escape">Exit big screen</button>;
}

interface Column {
  key: string;
  head?: ReactNode;
  style?: CSSProperties;
  rows: ReactNode[];
  /** Cars that didn't fit. */
  more: number;
}

function Columns({ columns, perColumn, label }: { columns: Column[]; perColumn: number; label: string }) {
  return (
    <div className="big-columns" role="group" aria-label={label} style={{ '--columns': columns.length, '--rows': perColumn } as CSSProperties}>
      {columns.map((column) => (
        <section key={column.key} style={column.style}>
          {column.head}
          <ol>{column.rows}</ol>
          {column.more > 0 && <p className="big-more">+{column.more} more {column.more === 1 ? 'car' : 'cars'}</p>}
        </section>
      ))}
    </div>
  );
}

interface NascarLine {
  position: number;
  carNumber: string;
  carBadge: string;
  lastName: string;
  highlight?: boolean;
  value: string;
  tag?: ReactNode;
  className?: string;
}

/** A NASCAR field in three columns, read downwards. */
function NascarField({ seriesId, title, note, lines }: { seriesId: string; title: string; note?: string; lines: NascarLine[] }) {
  const [pins] = usePins(nascarPins(seriesId));
  const pinned = (line: NascarLine) => pins.includes(line.carNumber);
  const [area, height] = useHeight();
  const room = Math.max(1, Math.floor(height / ROW));
  const perColumn = Math.max(1, Math.min(room, Math.ceil(lines.length / NASCAR_COLUMNS)));
  const shown = carsToShow(lines, perColumn * NASCAR_COLUMNS, pinned);
  const columns = Array.from({ length: NASCAR_COLUMNS }, (_, at): Column => ({
    key: String(at),
    more: at === NASCAR_COLUMNS - 1 ? lines.length - shown.length : 0,
    rows: shown.slice(at * perColumn, (at + 1) * perColumn).map((line) => (
      <li key={line.carNumber} className={[line.highlight && 'is-highlight', pinned(line) && 'is-pinned', line.className].filter(Boolean).join(' ') || undefined}>
        <b className="big-pos">{line.position}</b>
        <CarNumber number={line.carNumber} badge={line.carBadge} />
        <span className="big-name">{pinned(line) && <span aria-label="Pinned">★ </span>}{line.lastName}</span>
        {line.tag}
        <span className="big-value">{line.value}</span>
      </li>
    )),
  }));
  return (
    <>
      <div className="big-title"><h2>{title}</h2>{note && <p>{note}</p>}</div>
      <div className="big-field" ref={area}>
        <Columns columns={columns} perColumn={perColumn} label={title} />
      </div>
    </>
  );
}

function RunningOrder({ seriesId, final }: { seriesId: string; final?: boolean }) {
  const { data: view } = useSeriesApi(api.overview, seriesId);
  const moved = usePositionChanges((view?.rows ?? []).map((r) => [r.carNumber, r.position] as const), `${seriesId}|${view?.mode}`);
  if (!view) return null;
  const title = view.mode === 'practice' ? 'Practice timing' : final ? 'Results' : 'Running order';
  return <NascarField seriesId={seriesId} title={title} note={view.columns.gap} lines={view.rows.map((r) => ({
    ...r,
    value: r.gapToLeader,
    className: [r.out && 'is-excluded', moved.has(r.carNumber) && 'is-moved'].filter(Boolean).join(' '),
    tag: r.dvp ? <span className="tag is-alert">DVP</span> : r.pit ? <span className="tag">Pit</span> : undefined,
  }))} />;
}

/** Between races: the next one's countdown over the starting lineup, or else the last result. */
function BetweenRaces({ seriesId }: { seriesId: string }) {
  const { data: qualifying } = useSeriesApi(api.qualifying, seriesId);
  const { data: results } = useSeriesApi(api.results, seriesId);
  return (
    <>
      <NascarNextUp seriesId={seriesId} />
      {qualifying ? (
        <NascarField seriesId={seriesId} title={qualifying.title} note={qualifying.label}
          lines={qualifying.rows.map((r) => ({ ...r, value: qualifying.timed ? r.time : '' }))} />
      ) : results && (
        <NascarField seriesId={seriesId} title="Last race" note={`${results.raceName} · ${results.date}`}
          lines={results.rows.map((r) => ({ ...r, value: r.status === 'Running' ? '' : r.status }))} />
      )}
    </>
  );
}

export function BigNascar({ seriesId, profile, barColors, card, cardError, status, onExit }: {
  seriesId: string;
  profile?: SeriesProfile;
  barColors?: CSSProperties;
  card: (PaceRankingsCard & { final?: boolean; updatedAt?: number | null }) | null;
  cardError: unknown;
  status: LiveState;
  onExit: () => void;
}) {
  const { error } = useSeriesApi(api.overview, seriesId);
  const idle = isNoLive(cardError) || isNoLive(error);
  // The number art keeps the halo that reads on a dark page.
  const style = themeVars('dark', profile?.accent.dark ?? '') as CSSProperties;
  return (
    <Screen className="big-nascar" style={style}>
      <header className="topbar" style={barColors}>
        <div className="topbar-row">
          <span className="series-name">{profile?.displayName}</span>
          {idle && status.stale && <span className="chip live-chip is-stale">Out of date</span>}
          <div className="topbar-right"><Exit onExit={onExit} /></div>
        </div>
        {!idle && <RaceHeader seriesId={seriesId} card={card} cardError={cardError} live={status.live} stale={status.stale} age={status.age} />}
      </header>
      {profile && <SeriesStripes colors={profile.brand.stripes} className="topbar-stripes" />}
      <main>
        {idle ? <BetweenRaces seriesId={seriesId} /> : <RunningOrder seriesId={seriesId} final={card?.final} />}
      </main>
    </Screen>
  );
}

/** Columns across a room have room for surnames: everything after the first name. */
export const surname = (name: string | null) => name && (name.slice(name.indexOf(' ') + 1) || name);

/** A column per class; with one or two classes on track, a long class takes a second column. */
function ImsaField({ cars }: { cars: ImsaLiveCar[] }) {
  const [area, height] = useHeight();
  const [favorites] = usePins(IMSA_PINS);
  const moved = usePositionChanges(cars.map((car) => [car.number, car.classPosition] as const), 'big');
  // The class heading and the "more cars" line take about two rows.
  const room = Math.max(1, Math.floor(height / ROW) - 2);
  const ids = [...new Set([...weathertech.classes.map(({ id }) => id), ...cars.map((car) => car.classId)])]
    .filter((id) => cars.some((car) => car.classId === id));
  const pinned = (car: ImsaLiveCar) => favorites.includes(car.number);

  const columns = ids.flatMap((id): Column[] => {
    const inClass = cars.filter((car) => car.classId === id).sort((a, b) => (a.classPosition ?? Infinity) - (b.classPosition ?? Infinity));
    const parts = ids.length <= 2 && inClass.length > room ? 2 : 1;
    const shown = carsToShow(inClass, room * parts, pinned);
    const each = parts === 1 ? shown.length : Math.ceil(shown.length / parts);
    return Array.from({ length: parts }, (_, part) => ({
      key: `${id}${part}`,
      style: classStyle(id),
      head: <h2 className="big-class">{classNameOf(id)}</h2>,
      more: part === parts - 1 ? inClass.length - shown.length : 0,
      rows: shown.slice(part * each, (part + 1) * each).map((car) => (
        <li key={car.number} className={[pinned(car) && 'is-pinned', moved.has(car.number) && 'is-moved'].filter(Boolean).join(' ') || undefined}>
          <b className="big-pos">{car.classPosition ?? '—'}</b>
          <Plate number={car.number} classId={car.classId} />
          <span className="big-name">{pinned(car) && <span aria-label="Pinned">★ </span>}{surname(car.driver) ?? car.team ?? car.vehicle ?? `Car ${car.number}`}</span>
          {car.inPit && <span className="tag">Pit</span>}
          <span className="big-value">{car.classGap ?? '—'}</span>
        </li>
      )),
    }));
  });
  const perColumn = Math.max(1, ...columns.map((column) => column.rows.length));
  return (
    <div className="big-field" ref={area}>
      <Columns columns={columns} perColumn={perColumn} label="Running order by class, with the gap to the class leader" />
    </div>
  );
}

export function BigImsa({ onExit }: { onExit: () => void }) {
  const live = useImsaLive();
  // Watching here counts as having looked; the card itself would need scrolling.
  useImsaCatchUp(live.data);
  const style = {
    ...themeVars('dark', weathertech.accent.dark),
    '--font-sans': 'Paralucent, system-ui, sans-serif',
    '--imsa-red': weathertech.brand.stripes[0],
    '--accent': weathertech.accent.dark,
  } as CSSProperties;
  const event = live.data ? matchImsaEvent(live.data.event, live.data.updatedAt) : undefined;
  const next = calendar.find((e) => e.ends >= trackDate(live.now, e.zone));
  return (
    <Screen className="imsa-dash big-imsa" style={style}>
      <div className="big-bar"><span>IMSA WeatherTech</span><Exit onExit={onExit} /></div>
      <SeriesStripes colors={weathertech.brand.stripes} className="topbar-stripes imsa-stripes" />
      <main>
        {live.data ? <>
          <ImsaTimingStatus data={live.data} age={live.age} state={live.state} boardAt={live.boardAt}
            title={event?.name ?? (live.data.event || 'WeatherTech timing')} track={event?.track} />
          <ImsaField cars={live.data.cars} />
        </> : <>
          {next && <NextEvent event={next} now={live.now} />}
          <p className="big-status" role="status">{live.failed ? 'Live timing unavailable.' : live.loaded ? 'No session on track.' : 'Checking for live timing…'}</p>
          <LastRecordedRace />
        </>}
      </main>
    </Screen>
  );
}
