import { describe, expect, it } from 'vitest';
import { buildIcs, imsaEvents, nascarEvents } from './calendar';
import type { FeedRace } from './nascar/feed';

const now = Date.parse('2026-12-25T17:00:00Z');
const race = (race_id: number, race_date: string, race_name = 'Race; one, two') =>
  ({ race_id, race_date, race_name, track_name: 'Daytona International Speedway', television_broadcaster: 'FOX' }) as FeedRace;
const unfold = (ics: string) => ics.replace(/\r\n /g, '');

describe('calendar file', () => {
  it('gives a date and no time for a start NASCAR has not announced', () => {
    const events = nascarEvents('cup', [race(1, '2027-02-28T00:00:00')], now);
    expect(events[0]).toMatchObject({ startsAt: null, date: '2027-02-28', done: false });
    const ics = unfold(buildIcs(events, now));
    expect(ics).toContain('DTSTART;VALUE=DATE:20270228\r\nDTEND;VALUE=DATE:20270301\r\n');
    expect(ics).toContain('SUMMARY:NASCAR Cup: Race\\; one\\, two (time TBA)\r\n');
    expect(ics).not.toMatch(/DTSTART:\d/);
  });

  it('writes an announced Eastern start in UTC, with no made-up finish', () => {
    const ics = buildIcs(nascarEvents('cup', [race(2, '2027-07-04T15:00:00')], now), now);
    expect(ics).toContain('DTSTART:20270704T190000Z\r\n');
    expect(ics).not.toContain('DTEND');
  });

  it('keeps every line within 75 bytes', () => {
    const ics = buildIcs(nascarEvents('cup', [race(3, '2027-07-04T15:00:00', 'Sahlen’s '.repeat(20))], now), now);
    for (const line of ics.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(unfold(ics)).toContain('Sahlen’s '.repeat(19));
  });

  it('gives IMSA a timed race where published, else the weekend', () => {
    const events = imsaEvents(now);
    const find = (id: string) => events.find((e) => e.id === `weathertech-${id}`)!;
    expect(find('daytona-2027')).toMatchObject({ startsAt: Date.parse('2027-01-30T13:40:00-05:00'), date: '2027-01-30', endDate: '2027-01-31' });
    expect(find('sebring-2027')).toMatchObject({ startsAt: null, date: '2027-03-20', endDate: '2027-03-20' });
    expect(find('long-beach-2027')).toMatchObject({ startsAt: null, date: '2027-04-16', endDate: '2027-04-17' });
  });
});
