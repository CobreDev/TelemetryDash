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
  card: (PaceRankingsCard & { final?: boolean }) | null;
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
      <div className="race-meta">
        {isNoLive(cardError) ? <UpcomingHeader seriesId={seriesId} /> : <span className="race-location">Timing data unavailable</span>}
      </div>
    );
  }
  const { header } = card;
  const onAir = !card.final && !!live?.active && live.seriesId === seriesId;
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
      <RaceStatus lines={card.statusLines} flag={card.flag} progress={card.progress} final={card.final} stale={onAir && stale} />
      <div className="race-badges">
        {header.tv && <TvLogo network={header.tv} />}
        <StatusBadge live={live} stale={stale} seriesId={seriesId} final={card.final} />
        {onAir && <span className="race-age">Updated {ago(age)}</span>}
      </div>
      {card.progress && <LapBar segments={card.flagSegments} totalLaps={card.progress.totalLaps} stageEnds={card.stageEnds} />}
    </div>
  );
}

function StatusBadge({ live, stale, seriesId, final }: { live: LiveStatus | null; stale: boolean; seriesId: string; final?: boolean }) {
  if (final) return <span className="chip final-chip" title="This race is over; shown until Monday 00:00 ET">Final</span>;
  if (!live?.active || live.seriesId !== seriesId) return null;
  return (
    <span className={`chip live-chip${stale ? ' is-stale' : ''}`} title={stale ? "Can't reach the live feed; data may be out of date" : 'Live feed connected'}>
      <i aria-hidden /> {stale ? 'Out of date' : 'Live'}
    </span>
  );
}
