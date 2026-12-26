// A made-up forecast: when rain is due, sunset, the overnight low and the age of the data.
import { describe, expect, it } from 'vitest';
import { imsaWatch } from '../src/data/imsa/watch';
import { venueByName } from '../src/data/venues';
import { calendar } from '../src/data/imsa/calendar';
import { buildWeather, weatherAge, type OpenMeteo } from '../src/data/weather';
import { weatherSource } from './sources/weather';

// Noon on January 30, 2027 in Daytona.
const NOON = Date.UTC(2027, 0, 30, 17);
const s = (ms: number) => ms / 1000;
const hours = Array.from({ length: 96 }, (_, i) => NOON + (i - 12) * 3600_000);
const data: OpenMeteo = {
  timezone: 'America/New_York',
  current: { time: s(NOON), temperature_2m: 68.4, weather_code: 2, wind_speed_10m: 8, wind_direction_10m: 44, wind_gusts_10m: 15, precipitation: 0 },
  hourly: {
    time: hours.map(s),
    temperature_2m: hours.map((t) => (t === NOON + 18 * 3600_000 ? 48 : 60)),
    precipitation_probability: hours.map((t) => (t === NOON + 4 * 3600_000 ? 60 : 10)),
    precipitation: hours.map(() => 0),
    weather_code: hours.map(() => 2),
    wind_speed_10m: hours.map(() => 8),
    wind_direction_10m: hours.map(() => 0),
  },
  daily: {
    sunrise: [NOON - 5 * 3600_000, NOON + 19 * 3600_000].map(s),
    sunset: [NOON + 6 * 3600_000, NOON + 30 * 3600_000].map(s),
  },
};
const place = { track: 'Daytona International Speedway', eventName: 'Rolex 24', lat: 29.186, lon: -81.071, startsAt: NOON, fetchedAt: NOON, now: NOON };

describe('track weather', () => {
  it('reports rain arrival, sunset, the overnight low and age in track time', () => {
    const view = buildWeather(data, { ...place, now: NOON + 12 * 60_000 });
    expect(view).toMatchObject({
      ageText: 'Updated 12 min ago',
      stale: false,
      current: { temperature: '68°F', conditions: 'Partly cloudy', wind: '8 mph NE' },
      // Open-Meteo's 4 PM rain figures cover 3 to 4 PM.
      rain: { text: 'Rain likely around Sat 3 PM' },
      sunset: { text: '6:00 PM ET' },
      overnightLow: { text: '48°F around 6 AM' },
    });
    expect(view.hourly).toHaveLength(24);
    expect(view.hourly[0]!.label).toBe('12 PM');
  });

  it('never gives a rain time that has passed', () => {
    const view = buildWeather(data, { ...place, now: NOON + 3.5 * 3600_000 });
    expect(view.rain).toEqual({ expectedAt: NOON + 3.5 * 3600_000, text: 'Rain likely within the hour' });
    expect(view.hourly[0]).toMatchObject({ label: '3 PM', rainChance: 60 });
  });

  it('ages a forecast by the time since the browser got it, whatever its clock says', () => {
    const view = buildWeather(data, { ...place, now: NOON + 12 * 60_000 });
    const received = 5_000;
    expect(weatherAge(view, received, received)).toEqual({ text: 'Updated 12 min ago', stale: false });
    expect(weatherAge(view, received, received + 60 * 60_000)).toEqual({ text: 'Updated 1 hr ago', stale: true });
  });

  it('serves the last forecast when Open-Meteo stops answering', async () => {
    let now = NOON;
    let down = false;
    let calls = 0;
    const source = weatherSource((async () => {
      calls++;
      if (down) throw new Error('offline');
      return Response.json(data);
    }) as typeof fetch, () => now);
    const venue = venueByName(place.track)!;
    await source(venue);
    await source(venue);
    expect(calls).toBe(1);
    down = true;
    now += 3600_000;
    expect(await source(venue)).toMatchObject({ fetchedAt: NOON });
    expect(calls).toBe(2);
  });

  it.each([
    ['an empty current reading', { ...data, current: {} }],
    ['a null temperature', { ...data, current: { ...data.current, temperature_2m: null } }],
    ['no hours', { ...data, hourly: { time: [], temperature_2m: [], precipitation_probability: [], precipitation: [], weather_code: [], wind_speed_10m: [], wind_direction_10m: [] } }],
    ['hours full of nulls', { ...data, hourly: { ...data.hourly, temperature_2m: hours.map(() => null) } }],
    ['a missing list', { ...data, hourly: { time: data.hourly.time } }],
    ['an hour without a time', { ...data, hourly: { ...data.hourly, time: ['soon', ...data.hourly.time.slice(1)] } }],
    ['a sunset that is not a time', { ...data, daily: { ...data.daily, sunset: ['dusk'] } }],
  ])('keeps the last good forecast over %s, or says there is none', async (_, bad) => {
    let now = NOON;
    let body: unknown = bad;
    const source = weatherSource((async () => Response.json(body)) as typeof fetch, () => now);
    const venue = venueByName(place.track)!;
    expect(await source(venue)).toBeUndefined();
    now += 3600_000;
    body = data;
    expect(await source(venue)).toMatchObject({ fetchedAt: now });
    const good = now;
    now += 3600_000;
    body = bad;
    expect(await source(venue)).toMatchObject({ data, fetchedAt: good });
  });

  it('leaves out hours with no figures instead of showing zeros', () => {
    const gap = { ...data, hourly: { ...data.hourly, temperature_2m: hours.map((_, i) => (i === 13 ? null as unknown as number : 60)), precipitation: hours.map(() => null as unknown as number), precipitation_probability: hours.map(() => null) } };
    const view = buildWeather(gap, place);
    expect(view.hourly.map((h) => h.temperature)).not.toContain('0°F');
    expect(view.hourly.map((h) => h.at)).not.toContain(hours[13]);
    expect(view.rain).toEqual({ expectedAt: null, text: 'Rain forecast unavailable' });
  });

  it('does not promise a dry spell past the end of an old forecast', () => {
    expect(buildWeather(data, { ...place, now: NOON + 100 * 3600_000 }).rain.text).toBe('Rain forecast unavailable');
  });

  it('knows where every IMSA track is', () => {
    expect(calendar.filter((event) => !venueByName(event.track))).toEqual([]);
  });
});

describe('where to watch', () => {
  const event = (id: string) => imsaWatch.find((e) => e.eventId === id)!;
  it('says "Not announced" for what has no published platform', () => {
    expect(new Set(event('roar-2027').sessions.map((x) => x.watch))).toEqual(new Set(['Not announced']));
    const daytona = event('daytona-2027').sessions;
    expect(daytona.find((x) => x.name === 'Practice 1')!.watch).toBe('Not announced');
    expect(daytona.find((x) => x.name === 'Qualifying · GTP')!.watch).toBe('Peacock');
    expect(daytona.find((x) => x.kind === 'race')!.watch).toBe('NBC, Peacock, NBCSN');
  });

  it('does not count an encore as live coverage', () => {
    expect(event('long-beach-2027').sessions.find((x) => x.kind === 'race')!.watch).toBe('Peacock');
  });
});
