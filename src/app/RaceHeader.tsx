import type { PaceRankingsCard, StatusFlag } from '../cards/paceRankings.model';
import { flagFromFeed } from '../data/nascar/feed';
import { isNoLive, type LiveStatus } from './api';
import { useBehindSince } from './freshness';
import { LapBar } from './LapBar';
import { RaceStatus } from './RaceStatus';
import { TrackLogo } from './TrackLogo';
import { ago } from './time';
import { TvLogo } from './TvLogo';
import { UpcomingHeader } from './UpcomingHeader';

/** A view failing this long is out of date; one missed refresh isn't. */
const BEHIND_MS = 75_000;

/**
 * The session's flag, which is asked for more often than the card. The card keeps what only it
 * knows: the checkered at the distance, and a stage's flag unless it has since gone red.
 */
function sessionFlag(card: StatusFlag, code: number): StatusFlag {
  const now = flagFromFeed(code);
  if (now === 'none' || card === 'checkered' || (card.startsWith('stage-') && now !== 'red' && now !== 'checkered')) return card;
  return now;
}

interface Props {
  seriesId: string;
  card: (PaceRankingsCard & { final?: boolean; updatedAt?: number | null; raceId?: number; runName?: string }) | null;
  cardError: unknown;
  live: LiveStatus | null;
  stale: boolean;
  age: number;
}

/** The race scoreboard: name and location, flag band and laps to go, lap bar, TV network and data age; Upcoming when idle. */
export function RaceHeader({ seriesId, card, cardError, live, stale, age }: Props) {
  const behindSince = useBehindSince();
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
  const series = live?.seriesId === seriesId ? live : null;
  // The server can be on the next session before the card is: its flag isn't about these figures.
  const moved = !!series && card.runName !== undefined && (series.raceId !== card.raceId || series.runName !== card.runName);
  const current = moved ? null : series;
  // An unfinished session the server no longer counts as running (suspended overnight) is old news.
  // The server can be current while this page isn't: a view that stopped refreshing ages on its own.
  const lag = behindSince === null ? 0 : Date.now() - behindSince;
  const behind = lag > BEHIND_MS;
  const old = !card.final && !!live && (stale || !current?.active || behind);
  const known = current ? age : card.updatedAt ? Date.now() - card.updatedAt : null;
  const dataAge = behind ? Math.max(lag, known ?? 0) : known;
  // Also once out of date: "last:" must not fall back to a flag older than one already shown.
  const flag = current?.active && !card.final ? sessionFlag(card.flag, current.flag) : card.flag;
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
      <RaceStatus lines={card.statusLines} flag={flag} progress={card.progress} final={card.final} stale={old} />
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
