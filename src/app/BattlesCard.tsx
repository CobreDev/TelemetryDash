// The battle finder: the closest fights on track now, for the sport on screen.
import { useEffect, useState } from 'react';
import type { BattlesView } from '../data/battles';
import { api } from './api';
import { classNameOf, classStyle } from './ImsaLive';

const EVERY_MS = 10_000;

/** Nothing while the server can't be read: an old list would look like the fights on now. */
function useBattles() {
  const [view, setView] = useState<BattlesView>();
  useEffect(() => {
    let active = true;
    // A slow first load can still be out when the next is asked: only a newer one replaces what's shown.
    let asked = 0;
    let shown = 0;
    const load = () => {
      const mine = ++asked;
      const take = (next?: BattlesView) => {
        if (!active || mine < shown) return;
        shown = mine;
        setView(next);
      };
      void api.battles().then(take, () => take(undefined));
    };
    load();
    const timer = setInterval(load, EVERY_MS);
    return () => { active = false; clearInterval(timer); };
  }, []);
  return view;
}

/** `seriesId` picks the board; `classId` narrows IMSA's to one class. Hidden with no race on. */
export function BattlesCard({ seriesId, classId }: { seriesId: string; classId?: string }) {
  const view = useBattles();
  const board = seriesId === 'weathertech' ? view?.imsa : view?.nascar;
  if (!view || !board || board.seriesId !== seriesId) return null;
  const battles = board.battles.filter((battle) => !classId || battle.classId === classId);
  return (
    <section className="panel battles" aria-label="Closest battles">
      <div className="panel-head">
        <h2>Closest battles</h2>
      </div>
      {board.paused === 'not-green' ? <p className="muted">Listed under green only.</p>
        : board.paused ? <p className="muted">Timing is out of date.</p>
          : !battles.length ? <p className="muted">No two cars within {view.within} second.</p>
            : (
              <ul>
                {battles.map((b) => (
                  <li key={`${b.ahead.number}-${b.behind.number}`} style={b.classId ? classStyle(b.classId) : undefined}>
                    <span className="battle-place">{b.classId && `${classNameOf(b.classId)} `}for P{b.ahead.position}</span>
                    <span className="battle-cars">
                      <b>#{b.ahead.number}</b> {b.ahead.driver} <span className="muted">ahead of</span> <b>#{b.behind.number}</b> {b.behind.driver}
                    </span>
                    <span className="battle-gap">{b.text}</span>
                  </li>
                ))}
              </ul>
            )}
    </section>
  );
}
