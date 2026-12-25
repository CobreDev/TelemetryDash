// Weather at the track of the series' next event.
import { useEffect, useState } from 'react';
import type { WeatherView } from '../data/weather';
import { api } from './api';

const REFRESH = 5 * 60_000;

export function WeatherCard({ seriesId }: { seriesId: string }) {
  const [state, setState] = useState<{ seriesId: string; view?: WeatherView; failed: boolean }>({ seriesId, failed: false });
  useEffect(() => {
    let active = true;
    const refresh = () => api.weather(seriesId).then(
      (view) => { if (active) setState({ seriesId, view, failed: false }); },
      // Keep the last forecast on screen; its age says how old it is.
      () => { if (active) setState((last) => ({ seriesId, view: last.seriesId === seriesId ? last.view : undefined, failed: true })); },
    );
    void refresh();
    const timer = setInterval(refresh, REFRESH);
    return () => { active = false; clearInterval(timer); };
  }, [seriesId]);
  const { view, failed } = state.seriesId === seriesId ? state : { view: undefined, failed: false };

  return (
    <section className="panel weather-card">
      <div className="panel-head">
        <h2>Track weather</h2>
        {view && <span className="panel-meta">{view.ageText}{(view.stale || failed) && ' · out of date'}</span>}
      </div>
      {!view && <p className="muted">{failed ? 'Weather isn’t available right now.' : 'Loading weather…'}</p>}
      {view && (
        <>
          <p className="card-sub"><strong>{view.track}</strong> · {view.eventName}{view.note && <><br />{view.note}</>}</p>
          <p className="weather-now"><b>{view.current.temperature}</b> {view.current.conditions} · wind {view.current.wind}, gusts {view.current.gusts}</p>
          <dl className="weather-facts">
            <div><dt>Rain</dt><dd>{view.rain.text}</dd></div>
            {view.sunset && <div><dt>Sunset</dt><dd>{view.sunset.text}</dd></div>}
            {view.overnightLow && <div><dt>Overnight low</dt><dd>{view.overnightLow.text}</dd></div>}
          </dl>
          <div className="weather-hours" tabIndex={0} role="region" aria-label="Hourly forecast, temperature and chance of rain">
            {view.hourly.map((h) => (
              <div key={h.at} title={`${h.conditions}, wind ${h.wind}`}>
                <span className="muted">{h.label}</span>
                <b>{h.temperature}</b>
                <span>{h.rainChanceText}</span>
              </div>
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
