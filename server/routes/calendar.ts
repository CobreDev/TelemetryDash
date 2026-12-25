// The season calendar (NASCAR's three series and IMSA) and the .ics that adds it to a calendar app.
import type { Hono } from 'hono';
import { buildIcs, CALENDAR_SERIES, imsaEvents, nascarEvents, type CalendarEvent, type CalendarSeries, type CalendarView } from '../../src/data/calendar';
import { FEED_SERIES, seasonRaces } from '../sources/nascarReplay';

/** `?series=cup,weathertech`; all of them without it. Null for a name that isn't one. */
function wanted(query: string | undefined): CalendarSeries[] | null {
  if (!query) return [...CALENDAR_SERIES];
  const ids = query.split(',');
  return ids.every((id): id is CalendarSeries => (CALENDAR_SERIES as readonly string[]).includes(id)) ? ids : null;
}

async function calendar(series: CalendarSeries[], now = Date.now()): Promise<CalendarView> {
  const unavailable: CalendarSeries[] = [];
  const lists = await Promise.all(
    series.map(async (id): Promise<CalendarEvent[]> => {
      if (id === 'weathertech') return imsaEvents(now);
      try {
        return nascarEvents(id, await seasonRaces(FEED_SERIES[id]!, now), now);
      } catch {
        unavailable.push(id);
        return [];
      }
    }),
  );
  return { events: lists.flat().sort((a, b) => a.date.localeCompare(b.date) || (a.startsAt ?? 0) - (b.startsAt ?? 0)), unavailable };
}

export function calendarRoutes(api: Hono) {
  api.get('/calendar', async (c) => {
    const series = wanted(c.req.query('series'));
    return series ? c.json(await calendar(series)) : c.json({ error: 'unknown series' }, 404);
  });

  /** `?event={id}` gives that one entry. */
  api.get('/calendar.ics', async (c) => {
    const series = wanted(c.req.query('series'));
    if (!series) return c.json({ error: 'unknown series' }, 404);
    const { events, unavailable } = await calendar(series);
    const id = c.req.query('event');
    const picked = id ? events.filter((e) => e.id === id) : events;
    // A file silently missing a series would read as that series having no races.
    if (unavailable.length && !(id && picked.length)) return c.json({ error: "couldn't reach NASCAR for the schedule", code: 'schedule-unavailable' }, 503);
    if (!picked.length) return c.json({ error: 'no such event' }, 404);
    return c.body(buildIcs(picked, Date.now()), 200, {
      'Content-Type': 'text/calendar; charset=utf-8',
      // Inline, so an iPhone offers to add it to Calendar instead of only saving a file.
      'Content-Disposition': `inline; filename="${id ?? series.join('-')}.ics"`.replace(/[^\w .;="-]/g, ''),
    });
  });
}
