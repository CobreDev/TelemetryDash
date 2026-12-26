// Turns an Open-Meteo forecast for a track into what's shown: now, the next day by the hour,
// when rain is due, sunset and the overnight low. Times are the track's own.

export interface OpenMeteo {
  timezone: string;
  current: { time: number; temperature_2m: number; weather_code: number; wind_speed_10m: number; wind_direction_10m: number; wind_gusts_10m: number; precipitation: number };
  hourly: { time: number[]; temperature_2m: number[]; precipitation_probability: (number | null)[]; precipitation: number[]; weather_code: number[]; wind_speed_10m: number[]; wind_direction_10m: number[] };
  daily: { sunrise: number[]; sunset: number[] };
}

export interface WeatherHour {
  at: number;
  /** "3 PM" */
  label: string;
  temperatureF: number;
  temperature: string;
  conditions: string;
  rainChance: number | null;
  rainChanceText: string;
  precipitationIn: number;
  wind: string;
}

export interface WeatherView {
  track: string;
  eventName: string;
  timeZone: string;
  /** When the server got this forecast (epoch ms). */
  fetchedAt: number;
  ageSeconds: number;
  ageText: string;
  /** The server hasn't had a fresh forecast for half an hour. */
  stale: boolean;
  /** Set when the event is too far off for this to say anything about it. */
  note: string | null;
  current: { observedAt: number; temperatureF: number; temperature: string; conditions: string; wind: string; gusts: string; precipitationIn: number };
  hourly: WeatherHour[];
  rain: { expectedAt: number | null; text: string };
  sunset: { at: number; text: string } | null;
  overnightLow: { at: number; temperatureF: number; text: string } | null;
  radarUrl: string;
  attribution: { text: string; url: string };
}

const known = (...values: unknown[]) => values.every((v) => Number.isFinite(v));

/** Whether the hour has everything its column shows. */
const complete = (h: OpenMeteo['hourly'], i: number) =>
  known(h.temperature_2m[i], h.weather_code[i], h.wind_speed_10m[i], h.wind_direction_10m[i]);

/** A forecast with a full current reading and at least a day of hours; anything less isn't kept. */
export function usableForecast(data: OpenMeteo) {
  const { current: c, hourly: h, daily: d } = data ?? {};
  if (!c || !h || !d || !data.timezone) return false;
  const lists = [h.time, h.temperature_2m, h.precipitation_probability, h.precipitation, h.weather_code, h.wind_speed_10m, h.wind_direction_10m, d.sunrise, d.sunset];
  return lists.every(Array.isArray)
    && known(...h.time, ...d.sunrise, ...d.sunset)
    && known(c.time, c.temperature_2m, c.weather_code, c.wind_speed_10m, c.wind_direction_10m, c.wind_gusts_10m, c.precipitation)
    && h.time.filter((_, i) => complete(h, i)).length >= 24;
}

/** A shower counts as expected from this chance of rain, or this much of it, in an hour. */
export const RAIN_CHANCE = 50;
export const RAIN_INCHES = 0.02;
const STALE_AFTER = 30 * 60_000;

// WMO weather codes, as Open-Meteo sends them.
const CONDITIONS: Record<number, string> = {
  0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Freezing fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Light showers', 81: 'Showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Snow showers',
  95: 'Thunderstorms', 96: 'Thunderstorms with hail', 99: 'Thunderstorms with hail',
};
export const conditions = (code: number) => CONDITIONS[code] ?? 'Unknown';

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const wind = (mph: number, from: number) => `${Math.round(mph)} mph ${POINTS[Math.round(from / 45) % 8]}`;
const degrees = (f: number) => `${Math.round(f)}°F`;

/**
 * A forecast's age as of `now`, from its age when received: the server's words freeze once it
 * can't be reached, and this way a wrong device clock doesn't matter.
 */
export function weatherAge(view: Pick<WeatherView, 'ageSeconds'>, receivedAt: number, now: number) {
  const ms = view.ageSeconds * 1000 + Math.max(0, now - receivedAt);
  return { text: ageText(ms), stale: ms > STALE_AFTER };
}

function ageText(ms: number) {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'Updated just now';
  return minutes < 60 ? `Updated ${minutes} min ago` : `Updated ${Math.floor(minutes / 60)} hr ago`;
}

export function buildWeather(
  data: OpenMeteo,
  { track, eventName, lat, lon, startsAt, fetchedAt, now }: { track: string; eventName: string; lat: number; lon: number; startsAt: number | null; fetchedAt: number; now: number },
): WeatherView {
  const timeZone = data.timezone;
  const format = (at: number, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone, ...options }).format(at);
  const clock = (at: number) => format(at, { hour: 'numeric', minute: '2-digit', timeZoneName: 'shortGeneric' });
  const hour = (at: number) => format(at, { hour: 'numeric' });
  const h = data.hourly;
  const all: WeatherHour[] = h.time.flatMap((time, i) => {
    if (!complete(h, i)) return [];
    // Open-Meteo's rain figures cover the hour before their time, so this hour's are the next's.
    const chance = h.precipitation_probability[i + 1] ?? null;
    return {
      at: time * 1000,
      label: hour(time * 1000),
      temperatureF: h.temperature_2m[i]!,
      temperature: degrees(h.temperature_2m[i]!),
      conditions: conditions(h.weather_code[i]!),
      rainChance: chance,
      rainChanceText: chance === null ? '—' : `${chance}%`,
      precipitationIn: h.precipitation[i + 1] ?? 0,
      wind: wind(h.wind_speed_10m[i]!, h.wind_direction_10m[i]!),
    };
  });
  // From the hour now under way.
  const ahead = all.filter((x) => x.at > now - 3600_000);

  // "No rain" needs a figure for each of the 48 hours; a gap or an old forecast can't promise it.
  const dry = h.time.map((time, i) => ({ at: time * 1000, i })).filter((x) => x.at > now - 3600_000).slice(0, 48);
  const covered = dry.length === 48 && dry.every(({ i }) => complete(h, i) && (known(h.precipitation[i + 1]) || known(h.precipitation_probability[i + 1])));

  const c = data.current;
  const due = ahead.slice(0, 48).find((x) => (x.rainChance ?? 0) >= RAIN_CHANCE || x.precipitationIn >= RAIN_INCHES);
  const rain = c.precipitation > 0 ? { expectedAt: c.time * 1000, text: 'Raining now' }
    // The hour under way has already begun.
    : due && due.at <= now ? { expectedAt: now, text: 'Rain likely within the hour' }
    : due ? { expectedAt: due.at, text: `Rain likely around ${format(due.at, { weekday: 'short' })} ${due.label}` }
      : { expectedAt: null, text: covered ? 'No rain expected in the next 48 hours' : 'Rain forecast unavailable' };

  const sunsets = data.daily.sunset.map((t) => t * 1000);
  const sunset = sunsets.find((at) => at > now);
  const sunrise = data.daily.sunrise.map((t) => t * 1000).find((at) => at > now);
  const dusk = sunrise === undefined ? now : Math.max(now, sunsets.filter((at) => at < sunrise).at(-1) ?? now);
  const night = sunrise === undefined ? [] : all.filter((x) => x.at > dusk - 3600_000 && x.at <= sunrise);
  const low = night.length ? night.reduce((a, b) => (b.temperatureF < a.temperatureF ? b : a)) : undefined;

  const age = Math.max(0, now - fetchedAt);
  return {
    track,
    eventName,
    timeZone,
    fetchedAt,
    ageSeconds: Math.round(age / 1000),
    ageText: ageText(age),
    stale: age > STALE_AFTER,
    note: startsAt !== null && startsAt - now > 2 * 86_400_000 ? 'Not a race weekend forecast.' : null,
    current: {
      observedAt: c.time * 1000,
      temperatureF: c.temperature_2m,
      temperature: degrees(c.temperature_2m),
      conditions: conditions(c.weather_code),
      wind: wind(c.wind_speed_10m, c.wind_direction_10m),
      gusts: `${Math.round(c.wind_gusts_10m)} mph`,
      precipitationIn: c.precipitation,
    },
    hourly: ahead.slice(0, 24),
    rain,
    sunset: sunset === undefined ? null : { at: sunset, text: clock(sunset) },
    overnightLow: low ? { at: low.at, temperatureF: low.temperatureF, text: `${low.temperature} around ${low.label}` } : null,
    radarUrl: `https://www.rainviewer.com/map.html?loc=${lat},${lon},9`,
    attribution: { text: 'Weather data by Open-Meteo.com (CC BY 4.0)', url: 'https://open-meteo.com/' },
  };
}
