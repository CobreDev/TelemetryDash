// IMSA WeatherTech: live timing, and the 2026 Rolex 24 imported from the published timing reports.
import type { Hono } from 'hono';
import type { ImsaCarReport, ImsaSnapshot, ImsaWeekend } from '../../src/data/imsa/types';
import reports from '../data/imsa/daytona-reports.json';
import timing from '../data/imsa/daytona-timing.json';
import weekend from '../data/imsa/daytona-weekend.json';
import { alkamel, withAlKamel } from '../sources/alkamel';
import { guideCar, guidePdf, listGuides } from '../sources/guides';
import { imsaLive } from '../sources/imsaLive';
import { recordedRaces } from '../sources/imsaRecordings';

// Maps, so an id like "constructor" is a miss rather than something inherited from Object.
const snapshots = new Map<string, ImsaSnapshot>(Object.entries(timing));
const carReports = new Map<string, ImsaCarReport>(Object.entries(reports));

export function imsaRoutes(api: Hono) {
  api.get('/series/weathertech/live', (c) => {
    const live = imsaLive.current();
    return c.json({ live: live && { ...live, cars: withAlKamel(live.cars, alkamel.cars(live.cars)) }, now: Date.now() });
  });
  api.get('/series/weathertech/recordings', async (c) =>
    c.json((await recordedRaces()).map(({ id, name, updatedAt }) => ({ id, name, updatedAt }))),
  );
  api.get('/series/weathertech/recordings/:id', async (c) => {
    const race = (await recordedRaces()).find(({ id }) => id === c.req.param('id'));
    return race ? c.json(race.board) : c.json({ error: 'unknown recording' }, 404);
  });
  api.get('/series/weathertech/guides', async (c) => c.json(await listGuides()));
  api.get('/series/weathertech/guides/:id/guide.pdf', async (c) => {
    const pdf = await guidePdf(c.req.param('id'));
    return pdf ? c.body(new Uint8Array(pdf), 200, { 'Content-Type': 'application/pdf' }) : c.json({ error: 'no guide' }, 404);
  });
  api.get('/series/weathertech/guides/:id/cars/:file', async (c) => {
    const jpg = await guideCar(c.req.param('id'), c.req.param('file').replace(/\.jpg$/, ''));
    return jpg ? c.body(new Uint8Array(jpg), 200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600' }) : c.json({ error: 'no picture' }, 404);
  });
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
