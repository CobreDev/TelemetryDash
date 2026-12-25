// The live IMSA leaderboard, with starred cars pinned to the top.
import { useEffect, useState } from 'react';
import { liveState, type LiveState } from '../data/imsa/live';
import type { ImsaLive, ImsaLiveCar } from '../data/imsa/types';
import { weathertech } from '../series/profiles';
import { api } from './api';
import { load, store } from './storage';

const REFRESH = 5_000;
const FAVORITES = 'td.imsa.favorites';

export const liveLabel: Record<LiveState, string> = { live: 'Live', stale: 'Out of date', finished: 'Finished' };

/** Polls the server, keeping the last table (and ageing it) when a request fails. */
export function useImsaLive() {
  const [last, setLast] = useState<{ data: ImsaLive | null; serverNow: number; receivedAt: number }>();
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      setNow(Date.now());
      api.imsaLive().then(
        (res) => {
          if (!active) return;
          setFailed(false);
          setLast({ data: res.live, serverNow: res.now, receivedAt: Date.now() });
        },
        () => { if (active) setFailed(true); },
      );
    };
    refresh();
    const timer = setInterval(refresh, REFRESH);
    return () => { active = false; clearInterval(timer); };
  }, []);

  const data = last?.data ?? null;
  // Age by the server's clock plus time since we heard from it, so a wrong device clock doesn't matter.
  const age = last && data ? last.serverNow - data.updatedAt + Math.max(0, now - last.receivedAt) : 0;
  return { loaded: !!last, failed, data, now, age, state: liveState(data?.flag ?? null, age) };
}

function loadFavorites(): string[] {
  try {
    const saved: unknown = JSON.parse(load(FAVORITES) ?? '[]');
    return Array.isArray(saved) ? saved.filter((n) => typeof n === 'string') : [];
  } catch {
    return [];
  }
}

export const classNameOf = (id: string) => weathertech.classes.find((c) => c.id === id)?.name ?? id;
export const sectorText = (sectors: string[] | undefined) => sectors?.map((time, i) => `S${i + 1} ${time}`).join(' · ');

export function CarNumber({ number, classId }: { number: string; classId?: string }) {
  const raceClass = weathertech.classes.find((item) => item.id === classId);
  return <span className="imsa-number" style={raceClass && { backgroundColor: raceClass.color }}>#{number}</span>;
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

export function ImsaTimingStatus({ data, age, state }: Pick<ReturnType<typeof useImsaLive>, 'age' | 'state'> & { data: ImsaLive }) {
  const updated = age < 90_000 ? `${Math.max(0, Math.round(age / 1000))}s ago` : `${Math.round(age / 60_000)}m ago`;
  return <div className={`imsa-status ${state}`}>
    <strong role="status" className="imsa-live-chip">{liveLabel[state]}</strong>
    {data.flag && <span className="imsa-flag" data-flag={data.flag.toLowerCase()}>{data.flag}</span>}
    {data.remaining && state !== 'finished' && <span className="imsa-remaining"><b>{data.remaining}</b> left</span>}
    {data.elapsed && <span className="secondary imsa-elapsed">{data.elapsed} elapsed</span>}
    <span className="secondary imsa-updated">Updated {updated}</span>
  </div>;
}

export function ImsaLiveBoard({ data, classFilter, onOpen, recorded = false }: {
  data: ImsaLive; classFilter: string; onOpen: (number: string) => void; recorded?: boolean;
}) {
  const [favorites, setFavorites] = useState(loadFavorites);
  function toggle(number: string) {
    const next = favorites.includes(number) ? favorites.filter((n) => n !== number) : [...favorites, number];
    store(FAVORITES, JSON.stringify(next));
    setFavorites(next);
  }

  const cars = data.cars.filter((car) => !classFilter || car.classId === classFilter);
  const pinned = recorded ? [] : cars.filter((car) => favorites.includes(car.number));
  const others = cars.filter((car) => !pinned.includes(car));
  const showSectors = data.cars.some((car) => car.sectors);
  // Races have neighbours in class; other sessions keep the feed's interval.
  const showBattle = data.cars.some((car) => car.battle);
  const showPit = data.cars.some((car) => car.pit);
  const columns = 10 + Number(showSectors) + Number(showBattle) + Number(showPit);
  if (!cars.length) return <p role="status">No cars in this class.</p>;

  const renderRow = (car: ImsaLiveCar, starred: boolean) =>
    <Row key={car.number} car={car} starred={starred} showSectors={showSectors} showBattle={showBattle} showPit={showPit}
      onToggle={recorded ? undefined : toggle} onOpen={onOpen} />;

  return <div className="imsa-scroll" tabIndex={0} role="region" aria-label={recorded ? 'Recorded timing' : 'Live timing'}>
    <table className="imsa-timing imsa-live-table">
      <thead><tr>
        {!recorded && <th scope="col" className="imsa-col-favorite"><span className="visually-hidden">Favorite</span></th>}
        <th scope="col" className="imsa-col-pos"><span className="imsa-wide">Class</span> pos.</th><th scope="col">Car</th><th scope="col" className="imsa-col-value"><span className="imsa-wide">Class </span>Gap</th>
        <th scope="col" className="imsa-wide">{showBattle ? 'Ahead' : 'Interval'}</th>
        {showBattle && <th scope="col" className="imsa-wide">Behind</th>}<th scope="col" className="imsa-col-value">Last lap</th>
        {showPit && <th scope="col" className="imsa-wide" title="Time the current driver has been in the car">In car</th>}
        {showSectors && <th scope="col" className="imsa-wide">Sectors</th>}
        <th scope="col" className="imsa-wide">Best lap</th><th scope="col" className="imsa-wide">Laps</th>
        <th scope="col" className="imsa-wide">Pit stops</th><th scope="col" className="imsa-wide">Overall</th>
      </tr></thead>
      {!!pinned.length && <tbody className="imsa-pinned">
        <tr><th scope="rowgroup" colSpan={columns}>Favorites</th></tr>
        {pinned.map((car) => renderRow(car, true))}
      </tbody>}
      {!!others.length && <tbody>{others.map((car) => renderRow(car, false))}</tbody>}
    </table>
    {showPit && <p className="imsa-footnote secondary">In car is since the driver was seen to get in. “+” means at least that long: the start wasn’t seen.</p>}
  </div>;
}

function Row({ car, starred, showSectors, showBattle, showPit, onToggle, onOpen }: {
  car: ImsaLiveCar; starred: boolean; showSectors: boolean; showBattle: boolean; showPit: boolean;
  onToggle?: (number: string) => void; onOpen: (number: string) => void;
}) {
  return <tr>
    {onToggle && <td className="imsa-favorite-cell">
      <button type="button" className="imsa-star" aria-pressed={starred} aria-label={`Favorite car ${car.number}`} onClick={() => onToggle(car.number)}>
        {starred ? '★' : '☆'}
      </button>
    </td>}
    <td>{car.classPosition ?? '—'}</td>
    <th scope="row">
      <button type="button" className="imsa-entry-button imsa-car" onClick={() => onOpen(car.number)}>
        <CarNumber number={car.number} classId={car.classId} />
        <span className="imsa-car-identity">
          <strong>{car.driver ?? car.team ?? car.vehicle ?? `Car ${car.number}`}</strong>
          <small className="secondary">{classNameOf(car.classId)}{(car.team ?? car.vehicle) && ` · ${car.team ?? car.vehicle}`}{car.inPit && ' · In pit'}</small>
          {/* Phones drop the wide columns, so pinned cars carry their battle and stint here. */}
          {starred && (car.battle || car.pit) && <small className="secondary imsa-narrow">{[
            car.battle?.ahead && `Ahead ${car.battle.ahead.text}`,
            car.battle?.behind && `Behind ${car.battle.behind.text}`,
            car.pit?.inCar && `In car ${car.pit.inCar.text}`,
          ].filter(Boolean).join(' · ')}</small>}
        </span>
      </button>
    </th>
    <td>{car.classGap ?? '—'}</td>
    <td className="imsa-wide">{showBattle ? car.battle?.ahead?.text ?? '—' : car.interval ?? '—'}</td>
    {showBattle && <td className="imsa-wide">{car.battle?.behind?.text ?? '—'}</td>}
    <td>{car.lastLap ?? '—'}</td>
    {showPit && <td className="imsa-wide">{car.pit?.inCar?.text ?? '—'}</td>}
    {showSectors && <td className="imsa-wide">{sectorText(car.sectors) ?? '—'}</td>}
    <td className="imsa-wide">{car.bestLap ?? '—'}</td>
    <td className="imsa-wide">{car.laps}</td>
    <td className="imsa-wide">{car.pitStops ?? '—'}</td>
    <td className="imsa-wide">{car.position ?? '—'}</td>
  </tr>;
}
