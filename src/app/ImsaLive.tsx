// The live IMSA leaderboard, with starred cars pinned to the top.
import { useEffect, useRef, useState } from 'react';
import { liveState, type LiveState } from '../data/imsa/live';
import type { ImsaGuide, ImsaLive, ImsaLiveCar } from '../data/imsa/types';
import { weathertech } from '../series/profiles';
import { api } from './api';
import { CarPicture, guidePdfUrl } from './ImsaGuides';
import { load, store } from './storage';

const REFRESH = 5_000;
const FAVORITES = 'td.imsa.favorites';

export const liveLabel: Record<LiveState, string> = { live: 'Live', stale: 'Out of date', finished: 'Finished' };

/** Polls the server, keeping the last table (and ageing it) when a request fails. */
export function useImsaLive() {
  const [last, setLast] = useState<{ data: ImsaLive | null; serverNow: number; receivedAt: number }>();
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      setNow(Date.now());
      api.imsaLive().then(
        (res) => { if (active) setLast({ data: res.live, serverNow: res.now, receivedAt: Date.now() }); },
        () => {},
      );
    };
    refresh();
    const timer = setInterval(refresh, REFRESH);
    return () => { active = false; clearInterval(timer); };
  }, []);

  const data = last?.data ?? null;
  // Age by the server's clock plus time since we heard from it, so a wrong device clock doesn't matter.
  const age = last && data ? last.serverNow - data.updatedAt + Math.max(0, now - last.receivedAt) : 0;
  return { loaded: !!last, data, age, state: liveState(data?.flag ?? null, age) };
}

function loadFavorites(): string[] {
  try {
    const saved: unknown = JSON.parse(load(FAVORITES) ?? '[]');
    return Array.isArray(saved) ? saved.filter((n) => typeof n === 'string') : [];
  } catch {
    return [];
  }
}

const classNameOf = (id: string) => weathertech.classes.find((c) => c.id === id)?.name ?? id;
const sectorText = (sectors: string[] | undefined) => sectors?.map((time, i) => `S${i + 1} ${time}`).join(' · ');

const ago = (ms: number) => (ms < 90_000 ? `${Math.max(0, Math.round(ms / 1000))} s ago` : `${Math.round(ms / 60_000)} min ago`);

export function ImsaLiveBoard({ live, classFilter, guide }: {
  live: ReturnType<typeof useImsaLive>; classFilter: string; guide: ImsaGuide | undefined;
}) {
  const [favorites, setFavorites] = useState(loadFavorites);
  const [open, setOpen] = useState<string>();
  const { data, loaded, age, state } = live;
  if (!data) {
    return <p role="status">{loaded ? 'No session on track. Live timing appears here when one starts.' : 'Checking for live timing…'}</p>;
  }

  function toggle(number: string) {
    const next = favorites.includes(number) ? favorites.filter((n) => n !== number) : [...favorites, number];
    store(FAVORITES, JSON.stringify(next));
    setFavorites(next);
  }

  const cars = data.cars.filter((car) => !classFilter || car.classId === classFilter);
  const pinned = cars.filter((car) => favorites.includes(car.number));
  const rows = [...pinned, ...cars.filter((car) => !favorites.includes(car.number))];
  const showSectors = data.cars.some((car) => car.sectors);
  // Looked up on every refresh, so an open car keeps updating.
  const openCar = data.cars.find((car) => car.number === open);

  return (
    <>
      <p className={`imsa-status${state === 'stale' ? ' stale' : ''}`} role="status">
        {state === 'stale' && <span>Out of date: IMSA has stopped updating.</span>}
        {data.flag && <span>Flag: <strong>{data.flag}</strong></span>}
        {data.remaining && state !== 'finished' && <span>Remaining: {data.remaining}</span>}
        {data.elapsed && <span>Elapsed: {data.elapsed}</span>}
        <span className="secondary">Updated {ago(age)}</span>
      </p>
      {rows.length ? <div className="imsa-scroll" tabIndex={0} role="region" aria-label="Live timing">
        <table className="imsa-timing">
          <thead><tr>
            <th scope="col"><span className="visually-hidden">Favorite</span></th>
            <th scope="col">Class pos.</th><th scope="col">Car</th><th scope="col">Class gap</th><th scope="col">Interval</th>
            <th scope="col">Last lap</th>{showSectors && <th scope="col">Sectors</th>}<th scope="col">Best lap</th><th scope="col">Laps</th><th scope="col">Pit stops</th><th scope="col">Overall</th>
          </tr></thead>
          <tbody>{rows.map((car, index) => (
            <Row key={car.number} car={car} starred={index < pinned.length} last={index === pinned.length - 1}
              showSectors={showSectors} onToggle={toggle} onOpen={setOpen} />
          ))}</tbody>
        </table>
      </div> : <p>No cars in this class.</p>}
      <p className="secondary imsa-attribution">Unofficial: read from IMSA’s live timing page{showSectors && ' and Al Kamel’s'}.</p>
      {openCar && <LiveCar key={openCar.number} car={openCar} guide={guide} onClose={() => setOpen(undefined)} />}
    </>
  );
}

function Row({ car, starred, last, showSectors, onToggle, onOpen }: {
  car: ImsaLiveCar; starred: boolean; last: boolean; showSectors: boolean;
  onToggle: (number: string) => void; onOpen: (number: string) => void;
}) {
  return (
    <tr className={starred ? `pinned${last ? ' pinned-last' : ''}` : undefined}>
      <td>
        <button type="button" className="imsa-star" aria-pressed={starred} aria-label={`Favorite car ${car.number}`} onClick={() => onToggle(car.number)}>
          {starred ? '★' : '☆'}
        </button>
      </td>
      <td>{car.classPosition ?? '—'}</td>
      <th scope="row">
        <button type="button" className="imsa-entry-button imsa-car" onClick={() => onOpen(car.number)}>
          <span className="imsa-number">#{car.number}</span>
          <span><strong>{car.driver ?? '—'}</strong><br /><span className="secondary">{[classNameOf(car.classId), car.team ?? car.vehicle].filter(Boolean).join(' · ')}{car.inPit && <strong> · In pit</strong>}</span></span>
        </button>
      </th>
      <td>{car.classGap ?? '—'}</td>
      <td>{car.interval ?? '—'}</td>
      <td>{car.lastLap ?? '—'}</td>
      {showSectors && <td>{sectorText(car.sectors) ?? '—'}</td>}
      <td>{car.bestLap ?? '—'}</td>
      <td>{car.laps}</td>
      <td>{car.pitStops ?? '—'}</td>
      <td>{car.position ?? '—'}</td>
    </tr>
  );
}

function LiveCar({ car, guide, onClose }: { car: ImsaLiveCar; guide: ImsaGuide | undefined; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog className="imsa-car-dialog" ref={dialog} onClose={onClose} aria-labelledby="imsa-live-car">
      <div className="imsa-car-heading">
        <div>
          <p className="secondary">{[classNameOf(car.classId), car.vehicle].filter(Boolean).join(' · ')}</p>
          <h2 id="imsa-live-car">#{car.number} {car.team}</h2>
        </div>
        <form method="dialog"><button type="submit">Close</button></form>
      </div>
      <CarPicture guide={guide} number={car.number} caption />
      <p>Driving: <strong>{car.driver ?? '—'}</strong>{car.inPit && ' · In pit'}</p>
      <p>Class position {car.classPosition ?? '—'} · Gap {car.classGap ?? '—'} · Last lap {car.lastLap ?? '—'}</p>
      {car.sectors && <p>Last lap sectors · {sectorText(car.sectors)}</p>}
      {guide?.pdf && <p><a href={guidePdfUrl(guide)} target="_blank" rel="noreferrer">Open the {guide.label} guide</a></p>}
    </dialog>
  );
}
