// Weather at the track of a series' current or next event.
import type { Context, Hono } from 'hono';
import { calendar, trackDate } from '../../src/data/imsa/calendar';
import { easternToEpoch } from '../../src/data/nascar/feed';
import { venueByName, venueByNascarId, type Venue } from '../../src/data/venues';
import { buildWeather } from '../../src/data/weather';
import { noRace, raceIsOver, scheduleDown, seriesOf } from '../bundle';
import { nextRace } from '../sources/nascarReplay';
import { forecast } from '../sources/weather';

async function answer(c: Context, venue: Venue | undefined, eventName: string, startsAt: number | null) {
  if (!venue) return c.json({ error: 'no location for this track', code: 'no-location' }, 404);
  const found = await forecast(venue);
  if (!found) return c.json({ error: 'weather unavailable' }, 503);
  return c.json(buildWeather(found.data, { track: venue.name, eventName, lat: venue.lat, lon: venue.lon, startsAt, fetchedAt: found.fetchedAt, now: Date.now() }));
}

/** Registered before the IMSA routes, which claim every other /series/weathertech/* path. */
export function weatherRoutes(api: Hono) {
  api.get('/series/weathertech/weather', (c) => {
    const event = calendar.find((e) => e.ends >= trackDate(Date.now(), e.zone));
    if (!event) return noRace(c, 'no upcoming event on the calendar');
    return answer(c, venueByName(event.track), event.name, Date.parse(`${event.starts}T12:00:00Z`));
  });

  api.get('/series/:id/weather', async (c) => {
    const s = seriesOf(c);
    if (!s) return c.json({ error: 'unknown series' }, 404);
    const race = await nextRace(s.feedSeries, new Date(), raceIsOver).catch(() => null);
    if (race === null) return scheduleDown(c);
    if (!race) return noRace(c);
    const venue = (race.track_id === undefined ? undefined : venueByNascarId(race.track_id)) ?? venueByName(race.track_name);
    return answer(c, venue, race.race_name, easternToEpoch(race.race_date));
  });
}
