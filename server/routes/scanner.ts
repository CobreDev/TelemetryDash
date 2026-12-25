// The owner's scanner list. There's no login, so no CORS on these (see app.ts), and a change must
// be sent as JSON: a browser asks first before another site's page may do that, and it's refused.
import type { Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { checkChannels } from '../../src/data/scanner';
import { exportChannels, markCleared, saveChannels, scannerList, StaleList } from '../scanner';

/** Several times a full radio's 500 channels. */
const MAX_BYTES = 512 * 1024;
const stale = (c: Context) => c.json({ error: 'the list has changed since it was loaded', code: 'stale' }, 409);

export function scannerRoutes(api: Hono) {
  const limit = bodyLimit({ maxSize: MAX_BYTES, onError: (c) => c.json({ error: 'too large' }, 413) });
  api.use('/scanner/*', async (c, next) => {
    if (c.req.method === 'GET' || c.req.method === 'HEAD') return next();
    if (!/^application\/json(;|$)/i.test(c.req.header('content-type') ?? '')) return c.json({ error: 'expected JSON' }, 415);
    return limit(c, next);
  });
  const body = async (c: Context) => {
    const json: unknown = await c.req.json().catch((e: unknown) => {
      if (e instanceof SyntaxError) return null;
      throw e; // too large, which the limit above answers
    });
    return (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  };

  api.get('/scanner', async (c) => c.json(await scannerList()));

  api.put('/scanner', async (c) => {
    const { revision, channels: sent } = await body(c);
    if (!Number.isInteger(revision)) return c.json({ error: 'expected the revision that was changed', problems: [] }, 400);
    const { channels, problems } = checkChannels(sent);
    if (problems.length) return c.json({ error: 'some channels are not valid', problems }, 400);
    try {
      return c.json(await saveChannels(revision as number, channels));
    } catch (e) {
      if (e instanceof StaleList) return stale(c);
      throw e;
    }
  });

  api.post('/scanner/export', async (c) => {
    const { revision } = await body(c);
    if (!Number.isInteger(revision)) return c.json({ error: 'expected the revision to export' }, 400);
    try {
      const csv = await exportChannels(revision as number);
      if (csv === null) return c.json({ error: 'the list is empty' }, 400);
      return c.body(csv, 200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="scanner-BC125AT.csv"' });
    } catch (e) {
      if (e instanceof StaleList) return stale(c);
      throw e;
    }
  });

  api.post('/scanner/cleared', async (c) => {
    const { channels } = await body(c);
    if (!Array.isArray(channels) || !channels.every((n) => Number.isInteger(n))) return c.json({ error: 'expected channel numbers' }, 400);
    return c.json(await markCleared(channels as number[]));
  });
}
