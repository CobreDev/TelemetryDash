import type { PaceRankingsCard } from '../cards/paceRankings.model';
import { isNoLive, type LiveStatus } from './api';
import { LapBar } from './LapBar';
import { RaceStatus } from './RaceStatus';
import { TrackLogo } from './TrackLogo';
import { ago } from './time';
import { TvLogo } from './TvLogo';
import { UpcomingHeader } from './UpcomingHeader';

interface Props {
  seriesId: string;
  card: (PaceRankingsCard & { final?: boolean; updatedAt?: number | null }) | null;
  cardError: unknown;
  live: LiveStatus | null;
  stale: boolean;
  age: number;
}

/** The race scoreboard: name and location, flag band and laps to go, lap bar, TV network and data age; Upcoming when idle. */
export function RaceHeader({ seriesId, card, cardError, live, stale, age }: Props) {
  if (!card) {
    // Hold the header's height while the first data loads, so the tabs don't jump.
    if (cardError == null) return <div className="race-meta" aria-hidden />;
    return (
      <div className={isNoLive(cardError) ? 'race-meta is-scoreboard is-upcoming' : 'race-meta'}>
        {isNoLive(cardError) ? <UpcomingHeader seriesId={seriesId} /> : <span className="race-location">Timing unavailable</span>}
      </div>
    );
  }
  const { header } = card;
  const current = live?.seriesId === seriesId ? live : null;
  // An unfinished session the server no longer counts as running (suspended overnight) is old news.
  const old = !card.final && !!live && (stale || !current?.active);
  const dataAge = current ? age : card.updatedAt ? Date.now() - card.updatedAt : null;
  return (
    <div className="race-meta is-scoreboard">
      <div className="race-summary">
        {header.logoUrl && <TrackLogo url={header.logoUrl} alt={header.venue} />}
        <div className="race-info">
          <div className="race-title">
            <span className="race-name">{header.raceName}</span>
            {header.location && <span className="race-location">{header.location}</span>}
          </div>
        </div>
      </div>
      <RaceStatus lines={card.statusLines} flag={card.flag} progress={card.progress} final={card.final} stale={old} />
      <div className="race-badges">
        {header.tv && <TvLogo network={header.tv} />}
        <StatusBadge running={!!current?.active} stale={old} final={card.final} />
        {!card.final && dataAge !== null && <span className="race-age">Updated {ago(dataAge)}</span>}
      </div>
      {card.progress && <LapBar segments={card.flagSegments} totalLaps={card.progress.totalLaps} stageEnds={card.stageEnds} />}
    </div>
  );
}

function StatusBadge({ running, stale, final }: { running: boolean; stale: boolean; final?: boolean }) {
  if (final) return <span className="chip final-chip">Final</span>;
  if (!running && !stale) return null;
  return (
    <span className={`chip live-chip${stale ? ' is-stale' : ''}`} title={stale ? 'Updates stopped. Data may be out of date.' : undefined}>
      <i aria-hidden /> {stale ? 'Out of date' : 'Live'}
    </span>
  );
}
