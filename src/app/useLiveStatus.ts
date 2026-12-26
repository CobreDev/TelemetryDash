import { useEffect, useState } from 'react';
import { api, type LiveStatus } from './api';
import { newestOnly } from './freshness';

/** The Live badge turns amber when the server hasn't reached NASCAR's feed for this long. */
const STALE_MS = 30_000;
/** A lost connection to our server counts once it has lasted this long, not for one missed poll. */
const FAILED_MS = 5_000;
/** Nothing running: just often enough to notice a session starting (the server checks once a minute). */
const IDLE_MS = 15_000;
/** A session running: a cheap check of the server's in-memory status; views refresh on new data. */
const LIVE_MS = 2_000;

export type LiveState = ReturnType<typeof useLiveStatus>;

/** `failedSince` is when the polls started failing (null while they answer); times are ours. */
export const liveIsStale = (polledAt: number, failedSince: number | null, now: number, skew = 0) =>
  (failedSince !== null && now - failedSince >= FAILED_MS) || now + skew - polledAt > STALE_MS;

/**
 * What's live (any series), polled from the server. `stale` is about the connection to our
 * server and from it to NASCAR, not laps: qualifying or a red flag can go a long time without a lap while data is current.
 */
export function useLiveStatus() {
  const [live, setLive] = useState<LiveStatus | null>(null);
  const [skew, setSkew] = useState(0); // server clock minus ours
  const [now, setNow] = useState(Date.now());
  const [failedSince, setFailedSince] = useState<number | null>(null);
  const active = !!live?.active;

  const [ask] = useState(newestOnly);

  useEffect(() => {
    const load = () => {
      const request = ask();
      const askedAt = Date.now();
      return api.live().then(
        (r) => {
          if (!request.take()) return;
          setFailedSince(null);
          setLive(r.live);
          // Against when we asked, so time on the way counts in every age.
          setSkew(r.now - askedAt);
        },
        () => request.matters() && setFailedSince((since) => since ?? Date.now()),
      );
    };
    void load();
    const poll = setInterval(load, active ? LIVE_MS : IDLE_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [active, ask]);

  return {
    live,
    stale: live ? liveIsStale(live.polledAt, failedSince, now, skew) : false,
    /** Time since anything shown last changed, by the server's clock. */
    age: live ? Math.max(0, now + skew - (live.dataAt ?? live.updatedAt)) : 0,
  };
}
