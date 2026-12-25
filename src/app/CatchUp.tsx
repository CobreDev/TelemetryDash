// The "Catch me up" card, and the bookkeeping of what this browser last saw.
import { useEffect, useMemo, useState } from 'react';
import { catchUp, imsaLook, nascarLook, track, type Look, type Tracked } from '../data/catchUp';
import { api, isNoLive } from './api';
import { classNameOf, type useImsaLive } from './ImsaLive';
import { IMSA_PINS, nascarPins, usePins } from './pins';
import { load, store } from './storage';
import { ago } from './time';
import { useSeriesApi } from './useApi';

const key = (scope: string) => `td.look.${scope}`;

function read(scope: string): Tracked {
  try {
    const saved = JSON.parse(load(key(scope)) ?? '{}') as Tracked;
    // Anything that isn't a look is ignored.
    return { seen: saved.seen?.cars ? saved.seen : undefined, since: saved.since?.cars ? saved.since : undefined };
  } catch {
    return {};
  }
}

/**
 * Records each new `current` while the page is on screen. `current` must be a new object only
 * when fresh data arrives.
 */
function useLooks(scope: string, current: Omit<Look, 'at'> | undefined) {
  const [since, setSince] = useState<Look>();
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const update = () => setVisible(document.visibilityState === 'visible');
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  useEffect(() => {
    if (!current || !visible || document.visibilityState !== 'visible') return;
    const next = track(read(scope), { ...current, at: Date.now() });
    store(key(scope), JSON.stringify(next));
    setSince(next.since);
  }, [scope, current, visible]);

  const dismiss = () => {
    store(key(scope), JSON.stringify({ seen: read(scope).seen }));
    setSince(undefined);
  };
  return { since, now: current, dismiss };
}

function Card({ since, now, pins, dismiss, footnote }: ReturnType<typeof useLooks> & { pins: string[]; footnote: string }) {
  if (!since || !now) return null;
  const at = Date.now();
  const summary = catchUp(since, { ...now, at }, pins, classNameOf);
  const nothing = !summary.pinned.length && !summary.flags.length && !summary.leaders.length && !summary.field.length;
  const list = (title: string, lines: string[]) => !!lines.length && <>
    <h3>{title}</h3>
    <ul>{lines.map((line, i) => <li key={i}>{line}</li>)}</ul>
  </>;
  return (
    <section className="panel catch-up" aria-label="Catch me up">
      <div className="panel-head">
        <h2>Catch me up</h2>
        <span className="panel-meta">Last looked {ago(at - since.at)}</span>
        <button type="button" className="catch-up-done" onClick={dismiss}>Got it</button>
      </div>
      {summary.newSession ? <p>This is a different session from the one you last saw, so there’s nothing to compare.</p> : <>
        {!!summary.pinned.length && <>
          <h3>Pinned cars</h3>
          <ul>{summary.pinned.map((car) => <li key={car.number}><b>#{car.number}</b> {car.lines.join(' ')}</li>)}</ul>
        </>}
        {list('Flags', summary.flags)}
        {list('Lead', summary.leaders)}
        {list('Field', summary.field)}
        {nothing && <p>Nothing to report.</p>}
        <p className="catch-up-note">{footnote}{!pins.length && ' Pin a car (☆) to have it listed first.'}</p>
      </>}
    </section>
  );
}

/** `quiet` records what's on screen (big screen) without showing the card. */
export function NascarCatchUp({ seriesId, card, quiet }: {
  seriesId: string;
  card: { seriesId: string; header: { raceName: string }; raceDate?: string; statusLines: { label: string }[] } | null;
  quiet?: boolean;
}) {
  const { data: overview, error } = useSeriesApi(api.overview, seriesId);
  const { data: raceControl } = useSeriesApi(api.raceControl, seriesId);
  const { data: pitRoad } = useSeriesApi(api.pitRoad, seriesId);
  const [pins] = usePins(nascarPins(seriesId));
  const current = useMemo(() => {
    if (isNoLive(error) || !overview || overview.seriesId !== seriesId || card?.seriesId !== seriesId) return;
    const practice = overview.mode === 'practice';
    if (!practice && (!raceControl || !pitRoad)) return;
    const session = [card.header.raceName, card.raceDate, practice ? card.statusLines[0]?.label : 'race'].join('|');
    return nascarLook(session, overview, practice ? undefined : raceControl!, practice ? undefined : pitRoad!);
  }, [seriesId, card, overview, error, raceControl, pitRoad]);
  const looks = useLooks(seriesId, current);
  if (quiet) return null;
  return <Card {...looks} pins={pins} footnote={current?.practice
    ? 'Compares best-lap order then and now.'
    : 'Positions compare then and now. Flags and pit stops come from the race so far.'} />;
}

export function useImsaCatchUp(data: ReturnType<typeof useImsaLive>['data']) {
  const [pins] = usePins(IMSA_PINS);
  const current = useMemo(() => (data?.cars.length ? imsaLook(data) : undefined), [data]);
  const looks = useLooks('weathertech', current);
  return <Card {...looks} pins={pins}
    footnote="Compares then and now. IMSA keeps no flag history, so cautions that came and went in between aren’t listed." />;
}
