// The JSON API, versioned so a future app can rely on /api/v1 while the web UI moves on.
import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { cors } from 'hono/cors';
import { seriesList } from '../src/series/profiles';
import { getProfile } from './bundle';
import { config } from './config';
import { dataDirProblem } from './dataDir';
import { alertRoutes } from './routes/alerts';
import { calendarRoutes } from './routes/calendar';
import { driverRoutes } from './routes/drivers';
import { imsaRoutes } from './routes/imsa';
import { imsaCatchUpRoutes } from './routes/imsaCatchUp';
import { raceRoutes } from './routes/race';
import { raceDayRoutes } from './routes/raceDay';
import { replayRoutes } from './routes/replay';
import { standingsRoutes } from './routes/standings';
import { venueMapRoutes } from './routes/venueMap';
import { weatherRoutes } from './routes/weather';
import { weekendRoutes } from './routes/weekend';
import { liveStatus } from './sources/nascarLive';

export const api = new Hono();
// Other web pages may read the race, but not the alert settings: the topic is private.
const openToAll = cors();
api.use('*', (c, next) => (/\/alerts(\/|$)/.test(c.req.path) ? next() : openToAll(c, next)));
api.use('*', compress());

api.get('/health', async (c) => {
  const error = await dataDirProblem();
  return error ? c.json({ ok: false, error }, 503) : c.json({ ok: true });
});
api.get('/meta', (c) => c.json({ attribution: config.attributionHandle, sources: ['live'] }));
/** What's live right now (any series): the top bar's status, and when views should refresh. */
api.get('/live', (c) => c.json({ live: liveStatus(), now: Date.now() }));
api.get('/series', (c) => c.json(seriesList));
api.get('/series/:id', (c) => {
  const profile = getProfile(c.req.param('id'));
  return profile ? c.json(profile) : c.json({ error: 'unknown series' }, 404);
});

weatherRoutes(api); // first: it has a weathertech path of its own
imsaCatchUpRoutes(api); // these too have weathertech paths of their own
venueMapRoutes(api);
raceDayRoutes(api);
replayRoutes(api); // and these have theirs
standingsRoutes(api);
imsaRoutes(api); // before the NASCAR routes: it claims every /series/weathertech/* path
raceRoutes(api);
weekendRoutes(api);
calendarRoutes(api);
driverRoutes(api);
alertRoutes(api);

api.notFound((c) => c.json({ error: 'not found' }, 404));

export const app = new Hono();
app.route('/api/v1', api);
