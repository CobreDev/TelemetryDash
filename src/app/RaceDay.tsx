// The next race's preview and the last race's recap, one screen each.
import type { RacePreview, RaceRecap } from '../cards/raceDay.model';
import { api, isNoRace } from './api';
import { classStyle } from './ImsaLive';
import { clockET } from './time';
import { useOnce } from './useOnce';

const dayFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const day = (date: string) => dayFmt.format(Date.parse(date));

function Body({ title, sub, facts, sessions, groups, notes }: {
  title: string;
  sub: string;
  facts: RaceRecap['facts'];
  sessions?: RacePreview['sessions'];
  groups: RaceRecap['groups'];
  notes: string[];
}) {
  return (
    <div className="race-day">
      <section className="panel">
        <div className="panel-head">
          <h2>{title}</h2>
        </div>
        <p className="card-sub">{sub}</p>
        {!!facts.length && <dl className="race-facts">{facts.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>}
        <div className="race-groups">
          {!!sessions?.length && <div>
            <h3>Schedule</h3>
            <ul className="race-rows">
              {sessions.map((s) => (
                <li key={`${s.name}-${s.date}`}>
                  <span>{s.name}</span>
                  <span className="race-value">
                    {day(s.date).replace(/, \d{4}$/, '')} · {s.startsAt === null ? 'Time TBA' : clockET(s.startsAt)}
                    {s.watch && s.watch !== 'Not listed' && ` · ${s.watch}`}
                  </span>
                </li>
              ))}
            </ul>
          </div>}
          {groups.map((group) => (
            <div key={group.title} style={group.classId ? classStyle(group.classId) : undefined}>
              <h3>{group.title}</h3>
              <ul className="race-rows">
                {group.rows.map((row) => (
                  <li key={`${row.label}-${row.number}-${row.value}`}>
                    <span className="race-label">{row.label}</span>
                    <span><b>#{row.number}</b> {row.name}</span>
                    <span className="race-value">{row.value}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        {notes.length > 0 && <ul className="dash-notes">{notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      </section>
    </div>
  );
}

const Waiting = ({ title, text }: { title: string; text: string }) => (
  <div className="race-day">
    <section className="panel">
      <div className="panel-head"><h2>{title}</h2></div>
      <p className="muted" role="status">{text}</p>
    </section>
  </div>
);

export function RacePreviewView({ seriesId }: { seriesId: string }) {
  const { data, failed, error } = useOnce(api.racePreview, seriesId);
  if (!data) return <Waiting title="Next race" text={!failed ? 'Loading…' : isNoRace(error) ? 'No race is on the schedule.' : 'The preview couldn’t be loaded.'} />;
  const sub = [data.venue, data.location, `${day(data.date)}${data.startsAt === null ? ', time TBA' : `, ${clockET(data.startsAt)}`}`];
  return <Body title={data.name} sub={sub.filter(Boolean).join(' · ')} facts={data.facts} sessions={data.sessions} groups={data.groups} notes={data.notes} />;
}

export function RaceRecapView({ seriesId }: { seriesId: string }) {
  const { data, failed, error } = useOnce(api.raceRecap, seriesId);
  if (!data) {
    const none = seriesId === 'weathertech' ? 'This server has no recording of the last race’s finish.' : 'No race has finished yet.';
    return <Waiting title="Last race" text={!failed ? 'Loading…' : isNoRace(error) ? none : 'The recap couldn’t be loaded. No results may be posted yet.'} />;
  }
  const sub = [data.venue, day(data.date), data.official ? 'Official results' : 'Unofficial'];
  return <Body title={data.name} sub={sub.filter(Boolean).join(' · ')} facts={data.facts} groups={data.groups} notes={data.notes} />;
}
