// The iPhone reads and sets which alerts it wants. No CORS on these (see app.ts).
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { alertSettings, recentAlerts, saveAlertSettings, send, type AlertSettings } from '../alerts';
import { config } from '../config';

const view = (settings: AlertSettings) => ({ ...settings, ntfyUrl: config.ntfyUrl, recent: recentAlerts() });

/** Settings for four series of pinned cars come to a few KB. */
const small = bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ error: 'too large' }, 413) });
/** Tests count against ntfy's free daily messages, which red flags need. */
const TEST_GAP = 10_000;
const TESTS_A_DAY = 20;

export function alertRoutes(api: Hono) {
  let tests: number[] = [];

  api.get('/alerts', async (c) => c.json(view(await alertSettings())));

  api.put('/alerts', small, async (c) => {
    const patch: unknown = await c.req.json().catch(() => null);
    if (!patch || typeof patch !== 'object') return c.json({ error: 'expected settings as JSON' }, 400);
    return c.json(view(await saveAlertSettings(patch)));
  });

  api.post('/alerts/test', small, async (c) => {
    // A JSON type makes another site's page ask first, and it won't be let.
    if (!c.req.header('content-type')?.startsWith('application/json')) return c.json({ error: 'expected JSON' }, 415);
    const now = Date.now();
    tests = tests.filter((at) => now - at < 24 * 3600_000);
    if (tests.length >= TESTS_A_DAY) return c.json({ error: 'No test alerts left: 20 in 24 hours' }, 429);
    if (now - (tests.at(-1) ?? 0) < TEST_GAP) return c.json({ error: 'Wait a few seconds before another test' }, 429);
    tests.push(now);
    const sent = await send({ kind: 'green', text: 'Test alert from TelemetryDash' }, 'TelemetryDash');
    return c.json(sent, sent.error ? 502 : 200);
  });
}
