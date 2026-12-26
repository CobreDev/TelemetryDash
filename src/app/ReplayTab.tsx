import { useCallback, useEffect, useState } from 'react';
import { firstLapIndex, type Replay, type ReplayFrame } from '../data/replay';
import { EN_DASH } from '../format/format';
import { api } from './api';
import { CarNumber as NascarNumber } from './CarNumber';
import { CarNumber as ImsaNumber, ClassFilters, classStyle } from './ImsaLive';
import { useOnce } from './useOnce';

const dayFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
const PLAY_STEP_MS = 1000;
const day = (date: string) => dayFmt.format(Date.parse(`${date}T12:00:00Z`));
const FLAG: Record<ReplayFrame['flag'], string> = { green: 'Green', yellow: 'Yellow', red: 'Red', white: 'White', checkered: 'Checkered', none: '' };

function Board({ replay, frame, classId }: { replay: Replay; frame: ReplayFrame; classId: string }) {
  const imsa = replay.source === 'imsa-recording';
  const rows = frame.rows.filter((row) => !classId || replay.cars[row.car]!.classId === classId);
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label={`Order on lap ${frame.lap}`}>
      <table className="dash-table tower">
        <thead>
          <tr>
            <th className="shrink tower-pos">Pos</th>
            <th className="shrink">Car</th>
            <th className="left">Driver</th>
            {imsa && <th className="shrink" title="Behind the class leader">Class gap</th>}
            <th className="shrink">{imsa ? 'Last lap' : 'Lap time'}</th>
            <th className="shrink">Laps</th>
            <th className="shrink" title="Pit stops so far">Stops</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const car = replay.cars[row.car]!;
            const pos = classId ? row.classPos : row.pos;
            return (
              <tr key={row.car} className={row.pos === null ? 'is-excluded' : undefined}>
                <td className="num tower-pos">{pos ?? EN_DASH}</td>
                <td className="car" style={car.classId ? classStyle(car.classId) : undefined}>
                  {car.classId ? <ImsaNumber number={car.number} classId={car.classId} /> : <NascarNumber number={car.number} badge={car.badge ?? undefined} />}
                </td>
                <td className="left tower-name">
                  {imsa && <span className="tower-sub">{car.name}</span>}
                  <span className="tower-last">{imsa ? row.driver ?? EN_DASH : car.name}
                    {row.pit && <span className="tag">{imsa ? 'In pit' : 'Pit'}</span>}
                    {row.status && <span className="tag">{row.status}</span>}
                  </span>
                </td>
                {imsa && <td className="num">{row.gap ?? EN_DASH}</td>}
                <td className="num">{row.time ?? EN_DASH}</td>
                <td className="num">{row.laps}</td>
                <td className="num">{row.stops ?? '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The slider over one race. Keyed by race, so each starts at its first lap. */
function Player({ replay }: { replay: Replay }) {
  const [at, setAt] = useState(() => firstLapIndex(replay.frames));
  const [playing, setPlaying] = useState(false);
  const [classId, setClassId] = useState('');
  const frame = replay.frames[at]!;
  const last = replay.frames.length - 1;
  useEffect(() => {
    if (!playing) return;
    if (at >= last) return setPlaying(false);
    const next = setTimeout(() => setAt(at + 1), PLAY_STEP_MS);
    return () => clearTimeout(next);
  }, [playing, at, last]);
  // Play from the end starts the race over.
  const play = () => {
    if (!playing && at >= last) setAt(firstLapIndex(replay.frames));
    setPlaying(!playing);
  };
  return (
    <>
      <div className="replay-scrub">
        <p className="replay-lap" aria-live={playing ? 'off' : 'polite'}>
          <b>Lap {frame.lap}</b>
          <span>of {replay.frames[last]!.lap}</span>
          {frame.flag !== 'none' && <span><span className={`flag-dot flag-${frame.flag}`} />{FLAG[frame.flag]}</span>}
          {frame.elapsed && <span>{frame.elapsed} elapsed</span>}
        </p>
        <div className="replay-slider">
          <button type="button" aria-label={playing ? 'Pause replay' : 'Play replay'} onClick={play}>{playing ? '❚❚' : '▶'}</button>
          <button type="button" aria-label="Previous lap" disabled={at === 0} onClick={() => setAt(at - 1)}>‹</button>
          <input type="range" min={0} max={last} value={at} aria-label="Lap" aria-valuetext={`Lap ${frame.lap}`} onChange={(e) => setAt(Number(e.target.value))} />
          <button type="button" aria-label="Next lap" disabled={at === last} onClick={() => setAt(at + 1)}>›</button>
        </div>
      </div>
      {replay.source === 'imsa-recording' && <ClassFilters value={classId} onChange={setClassId} />}
      <Board replay={replay} frame={frame} classId={classId} />
      <ul className="dash-notes">
        {replay.notes.map((note) => <li key={note}>{note}</li>)}
      </ul>
    </>
  );
}

function Race({ seriesId, raceId }: { seriesId: string; raceId: string }) {
  const fetcher = useCallback((id: string) => api.replay(seriesId, id), [seriesId]);
  const { data, failed } = useOnce(fetcher, raceId);
  if (!data) return <p className="muted" role="status">{failed ? 'This race’s laps are unavailable.' : 'Loading laps…'}</p>;
  return <Player replay={data} />;
}

/** A finished race, lap by lap: NASCAR's from its lap files, IMSA's from the server's recordings. */
export function ReplayTab({ seriesId }: { seriesId: string }) {
  const { data, failed } = useOnce(api.replays, seriesId);
  const [picked, setPicked] = useState<string>();
  const races = data?.races ?? [];
  const race = races.find((r) => r.id === picked) ?? races[0];
  return (
    <div className="race-day">
      <section className="panel">
        <div className="panel-head">
          <h2>Race replay</h2>
          {!!races.length && (
            <label className="replay-controls">
              <span className="visually-hidden">Race</span>
              <select value={race!.id} onChange={(e) => setPicked(e.target.value)}>
                {races.map((r) => <option key={r.id} value={r.id}>{day(r.date)} · {r.name}</option>)}
              </select>
            </label>
          )}
        </div>
        {!data && <p className="muted" role="status">{failed ? 'Replays are unavailable.' : 'Loading…'}</p>}
        {data && !races.length && <p className="muted">{seriesId === 'weathertech' ? 'This server hasn’t recorded a race to its finish yet.' : 'No finished race yet.'}</p>}
        {race && <Race key={`${seriesId}/${race.id}`} seriesId={seriesId} raceId={race.id} />}
      </section>
    </div>
  );
}
