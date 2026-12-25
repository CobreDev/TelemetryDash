import { easternToEpoch } from '../data/nascar/feed';
import { api, isNoLive, isNoRace, type NoLiveSession } from './api';
import { CarNumber } from './CarNumber';
import { countdown, NextUp, useNow } from './NextUp';
import { clockET } from './time';
import { useOnce } from './useOnce';

const SERIES_NAME: Record<string, string> = { cup: 'Cup Series', oreilly: "O'Reilly Auto Parts Series", craftsman: 'Craftsman Truck Series' };

/** The schedule writes midnight for a race whose start time hasn't been published. */
const noTime = (startsET: string) => startsET.endsWith('T00:00:00');

/** "2026-10-11T15:00:00" (US Eastern) -> { day: "Sun, Oct 11", time: "3:00 PM ET" }. */
export function etParts(s: string): { day: string; time: string } {
  const [y, m, d] = s.split('T')[0]!.split('-').map(Number);
  // Next season's races carry their year.
  const year = y === new Date().getFullYear() ? undefined : 'numeric' as const;
  const day = new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year, timeZone: 'UTC' });
  return { day, time: noTime(s) ? 'Time TBA' : clockET(easternToEpoch(s)) };
}

/** "2026-10-11T15:00:00" (schedule times are US Eastern) -> "Sun, Oct 11 · 3:00 PM ET". */
export function formatET(s: string): string {
  const { day, time } = etParts(s);
  return `${day} · ${time}`;
}

/** The series' next race with a countdown, from the schedule. */
export function NascarNextUp({ seriesId, children }: { seriesId: string; children?: React.ReactNode }) {
  const { data: race, failed, error } = useOnce(api.upcoming, seriesId);
  const now = useNow();
  if (failed) return <NextUp kicker="Next race" title={isNoRace(error) ? 'No upcoming race on the schedule' : 'Schedule unavailable'}>{children}</NextUp>;
  if (!race) return <div className="next-up is-pending" aria-busy />;
  const at = noTime(race.startsET) ? null : easternToEpoch(race.startsET);
  return (
    <NextUp
      kicker="Next race"
      title={race.raceName}
      detail={<>{race.venue}<br />{formatET(race.startsET)}{race.tv && ` · ${race.tv.name}`}</>}
      left={countdown(now, race.startsET.split('T')[0]!, at)}
      to="to the race"
    >
      {children}
    </NextUp>
  );
}

/** The winner of the series' last race. */
function LastWinner({ seriesId }: { seriesId: string }) {
  const { data, failed } = useOnce(api.results, seriesId);
  if (failed) return <p className="next-up-foot">No result from the last race is available.</p>;
  const winner = data?.rows.find((r) => r.isWinner);
  if (!data || !winner) return null;
  return (
    <div className="next-up-foot winner">
      <CarNumber number={winner.carNumber} badge={winner.carBadge} />
      <p>
        <span>Last winner</span>
        <strong>{winner.firstName} {winner.lastName}</strong>
        <span>{data.raceName} · {data.date}</span>
      </p>
    </div>
  );
}

/** Explains an error from a live view: nothing live for this series, or data unavailable. */
export function DataError({ error, seriesId }: { error: unknown; seriesId: string }) {
  if (!isNoLive(error)) return <p className="error">Timing unavailable.</p>;
  const body: NoLiveSession = error.body;
  return (
    <section className="no-live" aria-label="No live session">
      <h2>No live session for this series</h2>
      {body.live && (
        <p>
          Live now: <strong>{SERIES_NAME[body.live.seriesId] ?? body.live.seriesId}</strong> · {body.live.runName}
        </p>
      )}
      <NascarNextUp seriesId={seriesId}>
        <LastWinner seriesId={seriesId} />
      </NascarNextUp>
    </section>
  );
}
