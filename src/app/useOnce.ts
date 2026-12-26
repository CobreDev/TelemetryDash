import { useEffect, useState } from 'react';
import { isNoRace } from './api';

/** How long until a failed load is tried again, for a screen nobody is there to reload. */
export const RETRY = 60_000;

/**
 * Loads once per series; these don't change during a session, so no polling. A failure is
 * retried, unless the server said there's no race.
 */
export function useOnce<T>(
  fetcher: (seriesId: string) => Promise<T>,
  seriesId: string,
  /** An answer with something missing, which is also asked for again. */
  partial?: (data: T) => boolean,
) {
  const [state, setState] = useState<{ data: T | null; failed: boolean; error?: unknown }>({ data: null, failed: false });
  useEffect(() => {
    let live = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    setState({ data: null, failed: false });
    const load = () => void fetcher(seriesId).then(
      (data) => {
        if (!live) return;
        setState({ data, failed: false });
        if (partial?.(data)) retry = setTimeout(load, RETRY);
      },
      (error: unknown) => {
        if (!live) return;
        // Only a partial answer is asked for again after succeeding; it stays on screen.
        setState((last) => (last.data !== null ? last : { data: null, failed: true, error }));
        if (!isNoRace(error)) retry = setTimeout(load, RETRY);
      },
    );
    load();
    return () => {
      live = false;
      clearTimeout(retry);
    };
  }, [fetcher, seriesId, partial]);
  return state;
}
