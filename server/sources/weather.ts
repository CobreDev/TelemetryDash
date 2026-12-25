// Open-Meteo forecasts (free for non-commercial use, credit required), fetched by the server
// only and kept for a while, so any number of devices cost one request per track.
import type { OpenMeteo } from '../../src/data/weather';
import type { Venue } from '../../src/data/venues';

const TTL = 10 * 60_000;
const RETRY_AFTER = 2 * 60_000;

export function weatherSource(fetcher: typeof fetch = fetch, now = Date.now) {
  type Entry = { data?: OpenMeteo; fetchedAt: number; triedAt: number; pending?: Promise<void> };
  const cache = new Map<string, Entry>();

  async function refresh(venue: Venue, entry: Entry) {
    const query = new URLSearchParams({
      latitude: String(venue.lat),
      longitude: String(venue.lon),
      current: 'temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation',
      hourly: 'temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_direction_10m',
      daily: 'sunrise,sunset',
      temperature_unit: 'fahrenheit',
      wind_speed_unit: 'mph',
      precipitation_unit: 'inch',
      timeformat: 'unixtime',
      timezone: 'auto',
      forecast_days: '4',
    });
    try {
      const res = await fetcher(`https://api.open-meteo.com/v1/forecast?${query}`, {
        headers: { 'User-Agent': 'TelemetryDash' },
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as OpenMeteo;
      if (!data.current || !data.hourly?.time || !data.daily) throw new Error('unexpected reply');
      Object.assign(entry, { data, fetchedAt: now() });
    } catch (e) {
      console.warn(`Weather for ${venue.name}: ${(e as Error).message}`);
    }
  }

  /** The latest forecast, however old; undefined if none was ever fetched. */
  return async function forecast(venue: Venue): Promise<{ data: OpenMeteo; fetchedAt: number } | undefined> {
    let entry = cache.get(venue.name);
    if (!entry) cache.set(venue.name, (entry = { fetchedAt: 0, triedAt: 0 }));
    if (now() - entry.fetchedAt >= TTL && !entry.pending && now() - entry.triedAt >= RETRY_AFTER) {
      const e = entry;
      e.triedAt = now();
      e.pending = refresh(venue, e).finally(() => { e.pending = undefined; });
    }
    await entry.pending;
    return entry.data && { data: entry.data, fetchedAt: entry.fetchedAt };
  };
}

export const forecast = weatherSource();
