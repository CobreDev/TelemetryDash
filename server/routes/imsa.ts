// IMSA WeatherTech: live timing, and the 2026 Rolex 24 imported from the published timing reports.
import type { Hono } from 'hono';
import { archiveId, archiveResultsUrl, calendar, calendarVerified, matchImsaEvent } from '../../src/data/imsa/calendar';
import rosters from '../../src/data/imsa/daytona-2027-entries.json';
import { imsaWatch, watchSource } from '../../src/data/imsa/watch';
import type { ImsaCarHistory, ImsaCarReport, ImsaEntry, ImsaSnapshot, ImsaWeekend } from '../../src/data/imsa/types';
import reports from '../data/imsa/daytona-reports.json';
import timing from '../data/imsa/daytona-timing.json';
import weekend from '../data/imsa/daytona-weekend.json';
import { alkamel, withAlKamel } from '../sources/alkamel';
import { sendFile } from '../sendFile';
import { guideCar, listGuides, openGuidePdf } from '../sources/guides';
import { imsaLive } from '../sources/imsaLive';
import { recordedRaces } from '../sources/imsaRecordings';

// Maps, so an id like "constructor" is a miss rather than something inherited from Object.
const snapshots = new Map<string, ImsaSnapshot>(Object.entries(timing));
const carReports = new Map<string, ImsaCarReport>(Object.entries(reports));

const entries: Record<string, ImsaEntry[]> = rosters;

// The season as the iPhone app reads it: the archived weekend, then the calendar with its entry lists.
const season = {
  version: 1,
  calendarVerified,
  radio: weekend.radio,
  events: [
    {
      id: archiveId,
      name: weekend.name,
      track: weekend.venue,
      starts: '2026-01-22',
      ends: '2026-01-25',
      zone: 'America/New_York',
      url: archiveResultsUrl,
      frequency: weekend.radio.frequency,
      sessions: weekend.sessions,
      entries: weekend.entries,
    },
    ...calendar.map(({ id, name, track, starts, ends, zone, url, frequency, sessions }) => ({
      id, name, track, starts, ends, zone, url, frequency, sessions: sessions ?? [], entries: entries[id] ?? [],
    })),
  ],
};

export function imsaRoutes(api: Hono) {
  api.get('/series/weathertech/events', (c) => c.json(season));
  api.get('/series/weathertech/watch', (c) => c.json({ seriesId: 'weathertech', source: watchSource, events: imsaWatch }));
  api.get('/series/weathertech/live', (c) => {
    const live = imsaLive.current();
    return c.json({
      // History grows all race and this is polled every few seconds, so it's asked for per car.
      // It stays as an empty list because the iPhone app requires the field.
      live: live && {
        ...live,
        cars: withAlKamel(live.cars, alkamel.cars(live.cars))
          .map((car) => (car.pit ? { ...car, pit: { ...car.pit, history: [] } } : car)),
      },
      // Which calendar event this session belongs to, when the feed's name and date settle it.
      eventId: live ? matchImsaEvent(live.event, live.updatedAt)?.id : undefined,
      now: Date.now(),
    });
  });
  api.get('/series/weathertech/live/cars/:number', (c) => {
    const live = imsaLive.current();
    const car = live?.cars.find(({ number }) => number === c.req.param('number'));
    if (!live || !car?.pit) return c.json({ error: 'no history for this car' }, 404);
    const { event, session, updatedAt } = live;
    return c.json({ event, session, updatedAt, number: car.number, history: car.pit.history } satisfies ImsaCarHistory);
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
    const pdf = await openGuidePdf(c.req.param('id'));
    return pdf ? sendFile(c, pdf, 'application/pdf') : c.json({ error: 'no guide' }, 404);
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
