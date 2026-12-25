import { useEffect, useState, type CSSProperties } from 'react';
import { BODIES, type BodyId } from '../series/bodies';
import { seriesList } from '../series/profiles';
import { neutrals, themeVars } from '../tokens/tokens';
import { api } from './api';
import { BigImsa, BigNascar } from './BigScreen';
import { CalendarTab } from './CalendarTab';
import { NascarCatchUp } from './CatchUp';
import { ChaseTab } from './ChaseTab';
import { CompareTab } from './CompareTab';
import { FuelTab } from './FuelTab';
import { ImsaDashboard } from './ImsaDashboard';
import { mayLeave } from './leave';
import { DataError } from './NoLive';
import { OverviewTab } from './OverviewTab';
import { PaceView } from './PaceView';
import { PitRoadTab } from './PitRoadTab';
import { RacePreviewView, RaceRecapView } from './RaceDay';
import { RaceHeader } from './RaceHeader';
import { RankingsTab } from './RankingsTab';
import { ReplayTab } from './ReplayTab';
import { SeriesStripes } from './SeriesStripes';
import { MyDriversTab } from './MyDriversTab';
import { load, store } from './storage';
import { StandingsTab } from './StandingsTab';
import { StrategyTab } from './StrategyTab';
import { bodyFromUrl, useBigScreen } from './useBigScreen';
import { LiveContext, useSeriesApi } from './useApi';
import { useLiveStatus, type LiveState } from './useLiveStatus';
import { useTheme } from './useTheme';

const KEYS = { body: 'td.body', series: 'td.series', tab: 'td.tab' };
/** How often the server is asked which NASCAR series to show. */
const HOME_EVERY_MS = 60_000;
const nascarSeries = seriesList.filter((series) => series.body === 'nascar');
/** Longest the first paint waits for the server's choice of series. */
const HOME_WAIT_MS = 1_000;

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'pace', label: 'Pace' },
  { id: 'pit', label: 'Pit road' },
  { id: 'strategy', label: 'Strategy' },
  { id: 'fuel', label: 'Fuel' },
  { id: 'compare', label: 'Compare' },
  { id: 'rankings', label: 'Rankings' },
  { id: 'standings', label: 'Standings' },
  { id: 'chase', label: 'Chase' },
  { id: 'preview', label: 'Next race' },
  { id: 'recap', label: 'Recap' },
  { id: 'replay', label: 'Replay' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'drivers', label: 'My drivers' },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** Owns what's live and shares it with every view. */
export function App() {
  const [body, setBody] = useState<BodyId>(() => bodyFromUrl() ?? (load(KEYS.body) === 'imsa' ? 'imsa' : 'nascar'));
  const [big, setBig] = useBigScreen(body);
  const chooseBody = (next: BodyId) => {
    if (!mayLeave()) return;
    store(KEYS.body, next);
    setBody(next);
  };

  const controls = (
    <div className="bar-controls">
      <button type="button" className="big-button" onClick={() => { if (mayLeave()) setBig(true); }}>Big screen</button>
      <BodySwitch body={body} onChange={chooseBody} />
    </div>
  );
  if (body === 'imsa') return big ? <BigImsa onExit={() => setBig(false)} /> : <ImsaDashboard bodySwitch={controls} />;
  return <NascarApp bodySwitch={controls} exitBig={big ? () => setBig(false) : undefined} />;
}

function BodySwitch({ body, onChange }: { body: BodyId; onChange: (body: BodyId) => void }) {
  return (
    <label className="body-switch">
      <span className="visually-hidden">Sanctioning body</span>
      <select value={body} onChange={(event) => onChange(event.target.value as BodyId)}>
        {BODIES.map((choice) => (
          <option key={choice.id} value={choice.id} disabled={!choice.available}>{choice.name}</option>
        ))}
      </select>
    </label>
  );
}

function NascarApp({ bodySwitch, exitBig }: { bodySwitch: React.ReactNode; exitBig?: () => void }) {
  const status = useLiveStatus();
  return (
    <LiveContext.Provider value={{ liveSeriesId: status.live?.active ? status.live.seriesId : null, liveDataAt: status.live?.dataAt }}>
      <Dashboard status={status} bodySwitch={bodySwitch} exitBig={exitBig} />
    </LiveContext.Provider>
  );
}

/**
 * The NASCAR series the server picks: the live race's; Friday-Sunday the next race's; else
 * Cup. The first paint waits for it (up to HOME_WAIT_MS) rather than drawing one series and
 * jumping to another, then the page follows it.
 */
function useHomeSeries(setSeriesId: (id: string) => void) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let gone = false;
    const ask = () => api.home().then((r) => {
      if (gone) return;
      if (nascarSeries.some((s) => s.id === r.seriesId)) setSeriesId(r.seriesId);
      setReady(true);
    }, () => { if (!gone) setReady(true); });
    void ask();
    const wait = setTimeout(() => setReady(true), HOME_WAIT_MS);
    const again = setInterval(ask, HOME_EVERY_MS);
    return () => {
      gone = true;
      clearTimeout(wait);
      clearInterval(again);
    };
  }, [setSeriesId]);
  return ready;
}

function Dashboard({ status, bodySwitch, exitBig }: { status: LiveState; bodySwitch: React.ReactNode; exitBig?: () => void }) {
  const [seriesId, setSeriesId] = useState(load(KEYS.series) ?? 'cup');
  const [tab, setTab] = useState<TabId>(() => TABS.find((t) => t.id === load(KEYS.tab))?.id ?? 'overview');
  const homeReady = useHomeSeries(setSeriesId);
  useEffect(() => store(KEYS.series, seriesId), [seriesId]);
  const chooseTab = (t: TabId) => {
    setTab(t);
    store(KEYS.tab, t);
  };
  // The header (race, lap counter, flag) comes from the pace card.
  const { data: card, error: cardError } = useSeriesApi(api.paceRankings, seriesId);

  // Profiles ship in the bundle, so the bar has its series colors on the first paint.
  const profile = nascarSeries.find((s) => s.id === seriesId);
  const mode = useTheme();
  const theme = themeVars(mode, profile?.accent[mode] ?? neutrals[mode]['text-muted']);
  const brand = profile?.brand.dashboard;
  const barColors = brand && ({ '--bar-bg': brand.barBg, '--bar-fg': brand.barFg, '--bar-muted': brand.barMuted, '--bar-highlight': brand.highlight } as CSSProperties);

  if (!homeReady) return <div className="dash" style={theme} aria-busy />;
  // Keyed by series, so one series' data is never remembered as another's.
  const catchUp = <NascarCatchUp key={seriesId} seriesId={seriesId} card={card} quiet={!!exitBig} />;
  if (exitBig) {
    return (
      <>
        {catchUp}
        <BigNascar seriesId={seriesId} profile={profile} barColors={barColors} card={card} cardError={cardError} status={status} onExit={exitBig} />
      </>
    );
  }
  return (
    <div className="dash" style={theme}>
      <header className="topbar" style={barColors}>
        <div className="topbar-row">
          <span className="series-name">{profile?.displayName}</span>
          <div className="topbar-right">{bodySwitch}</div>
        </div>
        <RaceHeader seriesId={seriesId} card={card} cardError={cardError} live={status.live} stale={status.stale} age={status.age} />
        <nav className="tabs" aria-label="Views">
          {TABS.map((t) => (
            <button key={t.id} className={t.id === tab ? 'active' : undefined} aria-current={t.id === tab ? 'page' : undefined} onClick={() => chooseTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
      </header>
      {profile && <SeriesStripes colors={profile.brand.stripes} className="topbar-stripes" />}
      <main>
        {catchUp}
        {tab === 'overview' && <OverviewTab seriesId={seriesId} showNextRace={card?.showNextRace} final={card?.final} />}
        {tab === 'pace' && card && <PaceView card={card} />}
        {tab === 'pace' && !card && cardError != null && <DataError error={cardError} seriesId={seriesId} />}
        {tab === 'pit' && <PitRoadTab seriesId={seriesId} />}
        {tab === 'strategy' && <StrategyTab seriesId={seriesId} />}
        {tab === 'fuel' && <FuelTab seriesId={seriesId} />}
        {tab === 'compare' && <CompareTab seriesId={seriesId} key={seriesId} />}
        {tab === 'rankings' && <RankingsTab seriesId={seriesId} />}
        {tab === 'standings' && <StandingsTab seriesId={seriesId} key={seriesId} />}
        {tab === 'chase' && <ChaseTab seriesId={seriesId} key={seriesId} />}
        {tab === 'preview' && <RacePreviewView seriesId={seriesId} />}
        {tab === 'recap' && <RaceRecapView seriesId={seriesId} />}
        {tab === 'replay' && <ReplayTab seriesId={seriesId} key={seriesId} />}
        {tab === 'calendar' && <CalendarTab seriesId={seriesId} key={seriesId} />}
        {tab === 'drivers' && <MyDriversTab />}
      </main>
      <footer className="dash-credit">Timing data from public NASCAR feeds; unofficial.</footer>
    </div>
  );
}
