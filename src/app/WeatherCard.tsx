// Weather at the track of the series' next event.
import { Fragment, useEffect, useState } from 'react';
import { weatherAge, type WeatherView } from '../data/weather';
import { api, ApiError } from './api';

const REFRESH = 5 * 60_000;

export function WeatherCard({ seriesId }: { seriesId: string }) {
  const [state, setState] = useState<{ seriesId: string; view?: WeatherView; receivedAt?: number; failed: boolean; missing?: string }>({ seriesId, failed: false });
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    let active = true;
    const refresh = () => api.weather(seriesId).then(
      (view) => { if (active) setState({ seriesId, view, receivedAt: Date.now(), failed: false }); },
      // Keep the last forecast on screen; its age says how old it is.
      (error) => {
        // A 404 is the server saying there's no race to forecast for.
        const missing = error instanceof ApiError && error.status === 404 ? 'No track weather yet.' : undefined;
        if (active) setState((last) => ({ ...(last.seriesId === seriesId ? last : {}), seriesId, failed: true, missing }));
      },
    );
    void refresh();
    const timer = setInterval(refresh, REFRESH);
    return () => { active = false; clearInterval(timer); };
  }, [seriesId]);
  const { view, receivedAt = 0, failed, missing } = state.seriesId === seriesId ? state : { view: undefined, receivedAt: 0, failed: false, missing: undefined };
  const age = view && weatherAge(view, receivedAt, now);
  // Sunset sits on the timeline, before the first hour after it; -1 when it's past the hours shown.
  const sunsetAt = view?.sunset ? view.hourly.findIndex((h) => h.at > view.sunset!.at) : -1;

  return (
    <section className="panel weather-card">
      <div className="panel-head">
        <h2>Track weather</h2>
        {age && <span className="panel-meta">{age.text}{(age.stale || failed) && ' · out of date'}</span>}
      </div>
      {!view && <p className="muted">{missing ?? (failed ? 'Weather isn’t available right now.' : 'Loading weather…')}</p>}
      {view && (
        <>
          <p className="card-sub"><strong>{view.track}</strong> · {view.eventName}{view.note && <><br />{view.note}</>}</p>
          <div className="weather-now">
            <b>{view.current.temperature}</b>
            <p><strong>{view.current.conditions}</strong><br />Wind {view.current.wind}, gusts {view.current.gusts}</p>
          </div>
          <dl className="weather-facts">
            <div><dt>Rain</dt><dd>{view.rain.text}</dd></div>
            {view.overnightLow && <div><dt>Overnight low</dt><dd>{view.overnightLow.text}</dd></div>}
            {view.sunset && sunsetAt < 0 && <div><dt>Sunset</dt><dd>{view.sunset.text}</dd></div>}
          </dl>
          <div className="weather-hours" tabIndex={0} role="region" aria-label="Hourly forecast, temperature and chance of rain">
            {view.hourly.map((h, i) => (
              <Fragment key={h.at}>
                {i === sunsetAt && <div className="weather-sunset"><span>Sunset</span><b>{view.sunset!.text}</b><i aria-hidden /></div>}
                <div className="weather-hour" title={`${h.conditions}, wind ${h.wind}`}>
                  <span className="muted">{h.label}</span>
                  <b>{h.temperature}</b>
                  <span className="weather-rain" aria-hidden><i style={{ height: `${h.rainChance ?? 0}%` }} /></span>
                  <span>{h.rainChanceText}</span>
                </div>
              </Fragment>
            ))}
          </div>
          <p className="weather-links">
            Hourly: temperature and chance of rain, track time. <a href={view.radarUrl} target="_blank" rel="noreferrer">Radar (RainViewer)</a>
            {' · '}<a href={view.attribution.url} target="_blank" rel="noreferrer">{view.attribution.text}</a>
          </p>
        </>
      )}
    </section>
  );
}
