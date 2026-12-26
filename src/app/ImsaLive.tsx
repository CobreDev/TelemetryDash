// The live IMSA timing tower, with pinned cars lifted to the top and class sections in "All".
import { useEffect, useState, type CSSProperties } from 'react';
import { imsaFlag, liveState, STALE_AFTER, type LiveState } from '../data/imsa/live';
import type { ImsaLive, ImsaLiveCar } from '../data/imsa/types';
import { weathertech } from '../series/profiles';
import { api } from './api';
import { IMSA_PINS, usePins } from './pins';
import { load, store } from './storage';
import { ago, clockET } from './time';
import { usePositionChanges } from './usePositionChanges';

const REFRESH = 5_000;
/** The feed counts as still changing this long after its last change. */
const FEED_MOVING = 2 * 60_000;
const ORDER = 'td.imsa.order';
type Order = 'class' | 'overall';

export const liveLabel: Record<LiveState, string> = { live: 'Live', stale: 'Out of date', finished: 'Final' };

/** Polls the server, keeping the last table (and ageing it) when a request fails. */
export function useImsaLive() {
  const [last, setLast] = useState<{ data: ImsaLive | null; serverNow: number; askedAt: number }>();
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    let active = true;
    // Requests can finish out of order: only one sent after the answer on screen may replace it.
    let sent = 0;
    let shown = 0;
    const refresh = () => {
      const order = ++sent;
      const askedAt = Date.now();
      setNow(askedAt);
      api.imsaLive().then(
        (res) => {
          if (!active || order < shown) return;
          shown = order;
          setFailed(false);
          setLast({ data: res.live, serverNow: res.now, askedAt });
          setNow(Date.now());
        },
        () => { if (active && order > shown) setFailed(true); },
      );
    };
    refresh();
    const timer = setInterval(refresh, REFRESH);
    return () => { active = false; clearInterval(timer); };
  }, []);

  const data = last?.data ?? null;
  // Age by the server's clock plus time since we asked it, so a wrong device clock doesn't matter and
  // an answer slow to arrive doesn't look newer than it is.
  const ageOf = (at: number) => last!.serverNow - at + Math.max(0, now - last!.askedAt);
  // The flag and the table age apart: the table can stand still under a red flag.
  const tableAge = data ? ageOf(data.updatedAt) : 0;
  const tableState = liveState(data?.flag ?? null, tableAge);
  // A finished session's flag goes on being answered for, so the table dates it.
  const heardAge = data?.flag && data.flagHeardAt && tableState !== 'finished' ? ageOf(data.flagHeardAt) : null;
  // A dead feed still answers, so a flag only vouches for an older table under a red, or while the
  // feed is changing.
  const vouches = imsaFlag(data?.flag) === 'red' || (!!data?.feedChangedAt && ageOf(data.feedChangedAt) <= FEED_MOVING);
  const age = heardAge !== null && (heardAge >= tableAge || vouches) ? heardAge : tableAge;
  const state = liveState(data?.flag ?? null, age);
  /** When the positions are from, if they're old under a current flag. */
  const boardAt = data && state === 'live' && tableAge > STALE_AFTER ? data.updatedAt : null;
  return { loaded: !!last, failed, data, now, age, state, tableAge, tableState, boardAt };
}

export const classNameOf = (id: string) => weathertech.classes.find((c) => c.id === id)?.name ?? id;
export const sectorText = (sectors: string[] | undefined) => sectors?.map((time, i) => `S${i + 1} ${time}`).join(' · ');

export const classStyle = (id: string) => {
  const color = weathertech.classes.find((c) => c.id === id)?.color;
  return color ? ({ '--class': color } as CSSProperties) : undefined;
};

/** The number plate, in the class color. */
export function CarNumber({ number, classId }: { number: string; classId?: string }) {
  return <span className="imsa-number" style={classId ? classStyle(classId) : undefined}><span className="visually-hidden">Car </span>{number}</span>;
}

export function ClassFilters({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <div className="imsa-class-filters" role="group" aria-label="Car class">
    <button type="button" aria-pressed={!value} onClick={() => onChange('')}>All</button>
    {weathertech.classes.map(({ id, name }) => (
      <button type="button" key={id} aria-pressed={value === id} onClick={() => onChange(id)}>
        {name}
      </button>
    ))}
  </div>;
}

export function ImsaTimingStatus({ data, age, state, boardAt, title, track }: Pick<ReturnType<typeof useImsaLive>, 'age' | 'state' | 'boardAt'> & {
  data: ImsaLive; title: string; track?: string;
}) {
  // "Checkered" contains "red", so it is matched first.
  const flagKey = state === 'finished' ? 'checkered'
    : imsaFlag(data.flag) ?? 'none';
  const flagName = data.flag && (/flag/i.test(data.flag) ? data.flag : `${data.flag} flag`);
  const clock = state === 'finished' ? data.elapsed : data.remaining;
  return <header className={`imsa-scoreboard ${state}`}>
    <div className="flag-band" data-flag={state === 'stale' ? 'stale' : flagKey}>
      <strong role="status">{state === 'live' && <i aria-hidden />}{liveLabel[state]}</strong>
      {flagName && state !== 'finished' && <span>{state === 'stale' ? `Last seen: ${flagName}` : flagName}</span>}
      {boardAt !== null && <span>Positions from {clockET(boardAt)}</span>}
    </div>
    <div className="score-panel">
      <h1>{title}</h1>
      <div className="score-clock">
        {clock && <p><b>{clock}</b> <span className="score-unit">{state === 'finished' ? 'run' : state === 'stale' ? 'left at last update' : 'left'}</span></p>}
        <p className="score-meta">
          {[track, data.session].filter((text) => text && text !== title).map((text) => <span key={text}>{text}</span>)}
          {data.elapsed && state !== 'finished' && <span>{data.elapsed} elapsed</span>}
          <span>Updated {ago(age)}</span>
        </p>
      </div>
    </div>
  </header>;
}

export function ImsaLiveBoard({ data, classFilter, onOpen }: {
  data: ImsaLive; classFilter: string; onOpen: (number: string) => void;
}) {
  const [favorites, toggle] = usePins(IMSA_PINS);

  const [order, setOrder] = useState<Order>(() => load(ORDER) === 'overall' ? 'overall' : 'class');
  function chooseOrder(next: Order) {
    store(ORDER, next);
    setOrder(next);
  }

  // Overall order applies to "All" only; a class filter is that class's order.
  const overall = !classFilter && order === 'overall';
  const cars = data.cars.filter((car) => !classFilter || car.classId === classFilter);
  const moved = usePositionChanges(data.cars.map((car) => [car.number, overall ? car.position : car.classPosition] as const),
    `${data.event}|${data.session}|${overall}`);
  if (overall) cars.sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity));
  const pinned = cars.filter((car) => favorites.includes(car.number));
  const others = cars.filter((car) => !pinned.includes(car));
  const showSectors = data.cars.some((car) => car.sectors);
  // Races have neighbours in class; other sessions keep the feed's interval.
  const showBattle = data.cars.some((car) => car.battle);
  const showPit = data.cars.some((car) => car.pit);
  const columns = 10 + Number(showSectors) + Number(showBattle) + Number(showPit);
  if (!cars.length) return <p role="status">No cars in this class.</p>;

  // "All" splits into class sections, in class order, each headed by its leader (pinned or not).
  const known = weathertech.classes.map(({ id }) => id);
  const groups = classFilter || overall ? [{ id: '', rows: others }]
    : [...new Set([...known, ...others.map((car) => car.classId)])]
      .map((id) => ({ id, rows: others.filter((car) => car.classId === id) }))
      .filter((group) => group.rows.length);

  const renderRow = (car: ImsaLiveCar, starred: boolean, sectioned: boolean) =>
    <Row key={car.number} car={car} moved={moved.has(car.number)} starred={starred} sectioned={sectioned} overall={overall} showSectors={showSectors} showBattle={showBattle} showPit={showPit}
      onToggle={toggle} onOpen={onOpen} />;

  const classHeader = (id: string) => {
    const inClass = cars.filter((car) => car.classId === id);
    // Named only when the class's positions run 1, 2, 3 with no hole, as a part board's don't.
    const placed = inClass.filter((car) => car.classPosition !== null).sort((a, b) => a.classPosition! - b.classPosition!);
    const leader = placed.every((car, i) => car.classPosition === i + 1) ? placed[0] : undefined;
    return <tr className="imsa-class-head" style={classStyle(id)}>
      <th scope="rowgroup" colSpan={columns}>
        <span className="imsa-class-name">{classNameOf(id)}</span>
        {leader && <span className="imsa-class-leader">Leader <b>#{leader.number}</b> {leader.driver ?? leader.team ?? leader.vehicle}</span>}
      </th>
    </tr>;
  };

  return <>
    {!classFilter && <div className="imsa-order" role="group" aria-label="Order">
      <button type="button" aria-pressed={!overall} onClick={() => chooseOrder('class')}>Class order</button>
      <button type="button" aria-pressed={overall} onClick={() => chooseOrder('overall')}>Overall order</button>
    </div>}
    <div className="imsa-scroll" tabIndex={0} role="region" aria-label="Live timing">
    <table className="imsa-timing imsa-live-table">
      <thead><tr>
        <th scope="col" className="imsa-col-favorite"><span className="visually-hidden">Pin</span></th>
        <th scope="col" className="imsa-col-pos"><span className="imsa-wide">{overall ? 'Overall' : 'Class pos.'}</span><span className="imsa-narrow">Pos</span></th><th scope="col">Car</th>
        <th scope="col" className="imsa-col-gap"><span className={overall ? undefined : 'imsa-wide'}>Class </span>{overall ? 'gap' : 'Gap'}<span className="imsa-narrow"> · Last</span></th>
        <th scope="col" className="imsa-wide">{overall ? (showBattle ? 'Class ahead' : 'Class interval') : showBattle ? 'Ahead' : 'Interval'}</th>
        {showBattle && <th scope="col" className="imsa-wide">{overall ? 'Class behind' : 'Behind'}</th>}<th scope="col" className="imsa-wide">Last lap</th>
        {showPit && <th scope="col" className="imsa-wide" title="Time the current driver has been in the car">In car</th>}
        {showSectors && <th scope="col" className="imsa-wide">Sectors</th>}
        <th scope="col" className="imsa-wide">Best lap</th><th scope="col" className="imsa-wide">Laps</th>
        <th scope="col" className="imsa-wide">Pit stops</th><th scope="col" className="imsa-wide">{overall ? 'Class pos.' : 'Overall'}</th>
      </tr></thead>
      {!!pinned.length && <tbody className="imsa-pinned">
        <tr className="imsa-pinned-head"><th scope="rowgroup" colSpan={columns}><span aria-hidden="true">★ </span>Pinned</th></tr>
        {pinned.map((car) => renderRow(car, true, false))}
      </tbody>}
      {groups.map((group) => !!group.rows.length && <tbody key={group.id}>
        {group.id && classHeader(group.id)}
        {group.rows.map((car) => renderRow(car, false, !!group.id))}
      </tbody>)}
    </table>
    {showPit && <p className="imsa-footnote secondary">“+” means at least that long. The start wasn’t seen.</p>}
    </div>
  </>;
}

function Row({ car, moved, starred, sectioned, overall, showSectors, showBattle, showPit, onToggle, onOpen }: {
  car: ImsaLiveCar; moved: boolean; starred: boolean; sectioned: boolean; overall: boolean; showSectors: boolean; showBattle: boolean; showPit: boolean;
  onToggle?: (number: string) => void; onOpen: (number: string) => void;
}) {
  const name = car.driver ?? car.team ?? car.vehicle ?? `Car ${car.number}`;
  const team = car.team ?? car.vehicle;
  return <tr className={moved ? 'imsa-row is-moved' : 'imsa-row'} style={classStyle(car.classId)}>
    {onToggle && <td className="imsa-favorite-cell">
      <button type="button" className="imsa-star" aria-pressed={starred} aria-label={`Pin car ${car.number}`} onClick={() => onToggle(car.number)}>
        {starred ? '★' : '☆'}
      </button>
    </td>}
    <td className="imsa-pos">{(overall ? car.position : car.classPosition) ?? '—'}</td>
    <th scope="row" className="imsa-car-cell">
      <button type="button" className="imsa-entry-button imsa-car" onClick={() => onOpen(car.number)}>
        <CarNumber number={car.number} classId={car.classId} />
        <span className="imsa-car-identity">
          <strong>{name}</strong>
          <small className="secondary">
            {car.inPit && <span className="tag">In pit</span>}
            {/* Phones drop the last column, which has the other position. */}
            {overall ? <span className="imsa-narrow">{classNameOf(car.classId)}{car.classPosition !== null && ` P${car.classPosition}`} · </span>
              : car.position !== null && <span className="imsa-narrow">P{car.position} overall · </span>}
            {/* A class section already names the class, and overall order says it with the position. */}
            {!sectioned && <span className={overall ? 'imsa-wide' : undefined}>{classNameOf(car.classId)}{team !== name && team && ' · '}</span>}
            {team !== name && team}
          </small>
          {/* Phones drop the wide columns, so pinned cars carry their battle and stint here. */}
          {starred && (car.battle || car.pit) && <small className="secondary imsa-narrow imsa-pinned-extra">{[
            car.battle?.ahead && `Ahead ${car.battle.ahead.text}`,
            car.battle?.behind && `Behind ${car.battle.behind.text}`,
            car.pit?.inCar && `In car ${car.pit.inCar.text}`,
          ].filter(Boolean).join(' · ')}</small>}
        </span>
      </button>
    </th>
    <td className="imsa-gap">{car.classGap ?? '—'}<small className="secondary imsa-narrow">{car.lastLap ?? '—'}</small></td>
    <td className="imsa-wide">{showBattle ? car.battle?.ahead?.text ?? '—' : car.interval ?? '—'}</td>
    {showBattle && <td className="imsa-wide">{car.battle?.behind?.text ?? '—'}</td>}
    <td className="imsa-wide">{car.lastLap ?? '—'}</td>
    {showPit && <td className="imsa-wide">{car.pit?.inCar?.text ?? '—'}</td>}
    {showSectors && <td className="imsa-wide">{sectorText(car.sectors) ?? '—'}</td>}
    <td className="imsa-wide">{car.bestLap ?? '—'}</td>
    <td className="imsa-wide">{car.laps ?? '—'}</td>
    <td className="imsa-wide">{car.pitStops ?? '—'}</td>
    <td className="imsa-wide">{(overall ? car.classPosition : car.position) ?? '—'}</td>
  </tr>;
}
