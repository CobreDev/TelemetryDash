// What the app's "Catch me up" can't work out from two looks at the standings: the flags in
// between. IMSA publishes no race control or penalties, so there are none here.
import type { Hono } from 'hono';
import { imsaLive } from '../sources/imsaLive';

export function imsaCatchUpRoutes(api: Hono, source: Pick<typeof imsaLive, 'current' | 'flags'> = imsaLive) {
  api.get('/series/weathertech/flags', (c) => {
    const live = source.current();
    const session = live && { event: live.event, session: live.session, periods: source.flags() };
    return c.json({ live: session, now: Date.now() });
  });
}
