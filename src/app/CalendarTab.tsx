import { useState } from 'react';
import { CALENDAR_LABEL, CALENDAR_SERIES, type CalendarEvent, type CalendarSeries } from '../data/calendar';
import { api, calendarFile } from './api';
import { useNow } from './NextUp';
import { clockET } from './time';
import { useOnce } from './useOnce';

const fmt = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options });
  return (date: string) => format.format(Date.parse(`${date}T12:00:00Z`));
};
const month = fmt({ month: 'long', year: 'numeric' });
const weekday = fmt({ weekday: 'short' });
const dayOfMonth = fmt({ day: 'numeric' });
const monthDay = fmt({ month: 'short', day: 'numeric' });

/** "Sat 13", or for a weekend with no race day announced, "Apr 16–17". */
function dayText(e: CalendarEvent) {
  if (e.startsAt !== null || e.date === e.endDate) return `${weekday(e.date)} ${dayOfMonth(e.date)}`;
  return `${monthDay(e.date)}–${e.date.slice(5, 7) === e.endDate.slice(5, 7) ? dayOfMonth(e.endDate) : monthDay(e.endDate)}`;
}

/** A series the server couldn't read is asked for again. */
const missingSeries = (data: { unavailable: unknown[] }) => data.unavailable.length > 0;

/** Every published race of the season, with a calendar file for one or all of them. */
export function CalendarTab({ seriesId }: { seriesId: string }) {
  const [choice, setChoice] = useState<string>();
  const series = choice ?? seriesId;
  const { data, failed } = useOnce(api.calendar, series, missingSeries);
  const now = useNow();
  const year = new Date(now).getFullYear();
  const events = data?.events ?? [];
  const next = events.find((e) => !e.done);
  const months = [...new Set(events.map((e) => month(e.date)))];
  return (
    <div className="overview-view">
      <section className="panel schedule-card">
        <div className="panel-head">
          <h2>Season calendar</h2>
          <label className="calendar-series">
            <span className="visually-hidden">Series</span>
            <select value={series} onChange={(e) => setChoice(e.target.value)}>
              {CALENDAR_SERIES.map((id) => <option key={id} value={id}>{CALENDAR_LABEL[id]}</option>)}
              <option value="all">All series</option>
            </select>
          </label>
        </div>
        {failed && <p className="muted">The schedule is unavailable.</p>}
        {!!data?.unavailable.length && <p className="muted">Schedule unavailable: {data.unavailable.map((id: CalendarSeries) => CALENDAR_LABEL[id]).join(', ')}.</p>}
        {data && !events.length && !data.unavailable.length && <p className="muted">No races published yet.</p>}
        {!!events.length && !data?.unavailable.length && <p><a className="calendar-all" href={calendarFile(series)}>Add all to calendar</a></p>}
        {months.map((name) => (
          <div key={name} className="schedule-day">
            <h3>{year === Number(name.slice(-4)) ? name.slice(0, -5) : name}</h3>
            <ul>
              {events.filter((e) => month(e.date) === name).map((e) => (
                <li key={e.id} className={['is-race', e.done && 'is-done', e === next && 'is-next'].filter(Boolean).join(' ')}>
                  <span className="schedule-time">
                    {dayText(e)}
                    <small>{e.startsAt === null ? 'Time TBA' : clockET(e.startsAt)}</small>
                  </span>
                  <span className="schedule-name">
                    {e.name}
                    <small>{series === 'all' && `${CALENDAR_LABEL[e.seriesId]} · `}{e.track}</small>
                  </span>
                  <span className="schedule-watch" title="Where to watch">{e.tv ?? 'TV not announced'}</span>
                  <a className="calendar-add" href={calendarFile(series, e.id)} aria-label={`Add ${e.name} to calendar`}>Add</a>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <ul className="dash-notes">
          <li>NASCAR’s and IMSA’s published schedules. An entry without a start time goes into your calendar as all day; add it again once the time is out.</li>
        </ul>
      </section>
    </div>
  );
}
