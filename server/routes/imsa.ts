// IMSA WeatherTech: live timing, and the 2026 Rolex 24 imported from the published timing reports.
import type { Hono } from 'hono';
import type { ImsaCarReport, ImsaSnapshot, ImsaWeekend } from '../../src/data/imsa/types';
import reports from '../data/imsa/daytona-reports.json';
import timing from '../data/imsa/daytona-timing.json';
import weekend from '../data/imsa/daytona-weekend.json';
import { imsaLive } from '../sources/imsaLive';

// Maps, so an id like "constructor" is a miss rather than something inherited from Object.
const snapshots = new Map<string, ImsaSnapshot>(Object.entries(timing));
const carReports = new Map<string, ImsaCarReport>(Object.entries(reports));

export function imsaRoutes(api: Hono) {
  api.get('/series/weathertech/live', (c) => c.json({ live: imsaLive.current(), now: Date.now() }));
  api.get('/series/weathertech/weekend', (c) => c.json(weekend satisfies ImsaWeekend));
  api.get('/series/weathertech/timing/:snapshot', (c) => {
    const snapshot = snapshots.get(c.req.param('snapshot'));
    return snapshot ? c.json(snapshot) : c.json({ error: 'unknown snapshot' }, 404);
  });
  api.get('/series/weathertech/race-report/:number', (c) => {
    const report = carReports.get(c.req.param('number'));
    return report ? c.json(report) : c.json({ error: 'unknown car' }, 404);
  });
  // The NASCAR series routes have no IMSA data behind them.
  api.all('/series/weathertech/*', (c) => c.json({ error: 'not found' }, 404));
}
