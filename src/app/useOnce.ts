import { useEffect, useState } from 'react';

/** Loads once per series; these don't change during a session, so no polling. */
export function useOnce<T>(fetcher: (seriesId: string) => Promise<T>, seriesId: string) {
  const [state, setState] = useState<{ data: T | null; failed: boolean; error?: unknown }>({ data: null, failed: false });
  useEffect(() => {
    let live = true;
    setState({ data: null, failed: false });
    fetcher(seriesId).then(
      (data) => live && setState({ data, failed: false }),
      (error: unknown) => live && setState({ data: null, failed: true, error }),
    );
    return () => {
      live = false;
    };
  }, [fetcher, seriesId]);
  return state;
}
