import { useEffect, useState } from 'react';
import type { BodyId } from '../series/bodies';

const params = () => new URLSearchParams(typeof location === 'undefined' ? '' : location.search);

/** `?big` (or `?big=1`) opens big-screen mode; `?big=0` doesn't. */
export const bigInUrl = (search: URLSearchParams) => search.has('big') && search.get('big') !== '0';

/** A bookmarked big screen can name its sport: `?big&body=imsa`. */
export function bodyFromUrl(): BodyId | null {
  const search = params();
  const body = search.get('body');
  return bigInUrl(search) && (body === 'imsa' || body === 'nascar') ? body : null;
}

/**
 * Big-screen mode, kept in the address so a reload or a bookmark comes back to it.
 * Escape leaves.
 */
export function useBigScreen(body: BodyId) {
  const [big, setBig] = useState(() => bigInUrl(params()));

  useEffect(() => {
    const url = new URL(location.href);
    if (big) {
      url.searchParams.set('big', '1');
      url.searchParams.set('body', body);
    } else {
      url.searchParams.delete('big');
      url.searchParams.delete('body');
    }
    if (url.href !== location.href) history.replaceState(history.state, '', url);
  }, [big, body]);

  useEffect(() => {
    if (!big) return;
    const leave = (event: KeyboardEvent) => { if (event.key === 'Escape') setBig(false); };
    addEventListener('keydown', leave);
    return () => removeEventListener('keydown', leave);
  }, [big]);

  return [big, setBig] as const;
}
