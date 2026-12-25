// The iPhone reads and sets which alerts it wants. No CORS on these (see app.ts).
import type { Hono } from 'hono';
import { alertSettings, recentAlerts, saveAlertSettings, send, type AlertSettings } from '../alerts';
import { config } from '../config';

const view = (settings: AlertSettings) => ({ ...settings, ntfyUrl: config.ntfyUrl, recent: recentAlerts() });

export function alertRoutes(api: Hono) {
  api.get('/alerts', async (c) => c.json(view(await alertSettings())));

  api.put('/alerts', async (c) => {
    const patch: unknown = await c.req.json().catch(() => null);
    if (!patch || typeof patch !== 'object') return c.json({ error: 'expected settings as JSON' }, 400);
    return c.json(view(await saveAlertSettings(patch)));
  });

  api.post('/alerts/test', async (c) => {
    // A JSON type makes another site's page ask first, and it won't be let.
    if (!c.req.header('content-type')?.startsWith('application/json')) return c.json({ error: 'expected JSON' }, 415);
    const sent = await send({ kind: 'green', text: 'Test alert from TelemetryDash' }, 'TelemetryDash');
    return c.json(sent, sent.error ? 502 : 200);
  });
}
