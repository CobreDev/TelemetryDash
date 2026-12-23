export const calendarSource = 'https://www.imsa.com/2027/schedule';
export const calendarVerified = 'December 23, 2026';
export const radioUrl = 'https://www.imsa.com/imsa-radio';
export const resultsUrl = 'https://www.imsa.com/weathertech/results/';
export const archiveId = 'daytona-2026';
export const archiveResultsUrl = 'https://www.imsa.com/weathertech/results?event_id=322&season_id=2026';

export type ImsaScheduledSession = { name: string; race?: boolean } & (
  { startsAt: string; endsAt?: string } | { date: string }
);

export interface ImsaEvent {
  id: string;
  track: string;
  name: string;
  starts: string;
  ends: string;
  zone: string;
  url: string;
  aliases: string[];
  frequency?: string;
  entryUrl?: string;
  entryRevision?: string;
  sessionSource?: string;
  sessionRevision?: string;
  venueInfoUrl?: string;
  sessions?: ImsaScheduledSession[];
}

const eastern = 'America/New_York';
const daytona = 'Daytona International Speedway';
const daytonaWeekend = 'https://www.daytonainternationalspeedway.com/weekend-schedule/';
const documents = 'https://www.imsa.com/wp-content/uploads/sites/32/2026';
const eventPage = (slug: string) => `https://www.imsa.com/events/2027-${slug}?series=weathertech&tab=schedule`;
const localDaytona = (day: number, hours: string) => `2027-01-${day}T${hours}:00-05:00`;

// Weekend dates from IMSA's WeatherTech fan calendar. Daytona session times from the
// November 18 provisional schedules, cross-checked against the individual event pages.
export const calendar: readonly ImsaEvent[] = [
  {
    id: 'roar-2027', track: daytona, name: 'Roar Before the Rolex 24',
    starts: '2027-01-22', ends: '2027-01-24', zone: eastern, url: eventPage('roar-before-the-rolex-24'),
    aliases: ['roar'], frequency: '107.9 FM',
    entryRevision: '2026-12-09', sessionRevision: '2026-11-18', venueInfoUrl: daytonaWeekend,
    entryUrl: `${documents}/12/09/2027_IWSC_Roar_PreEvent_EntryList.pdf`,
    sessionSource: `${documents}/11/18/2027-IMSA-Provisional-Schedule-and-SR-Daytona-ROAR-111826.pdf`,
    sessions: [
      { name: 'Session 1', startsAt: localDaytona(23, '09:55'), endsAt: localDaytona(23, '12:10') },
      { name: 'Session 2', startsAt: localDaytona(23, '14:40'), endsAt: localDaytona(23, '15:40') },
      { name: 'Session 3', startsAt: localDaytona(23, '18:15'), endsAt: localDaytona(23, '20:15') },
      { name: 'Session 4', startsAt: localDaytona(24, '10:20'), endsAt: localDaytona(24, '12:20') },
      { name: 'Session 5', startsAt: localDaytona(24, '14:30'), endsAt: localDaytona(24, '15:30') },
      { name: 'Session 6 · Bronze drivers', startsAt: localDaytona(24, '15:30'), endsAt: localDaytona(24, '16:30') },
    ],
  },
  {
    id: 'daytona-2027', track: daytona, name: 'Rolex 24 at Daytona',
    starts: '2027-01-27', ends: '2027-01-31', zone: eastern, url: eventPage('rolex-24-at-daytona'),
    aliases: ['daytona', 'rolex 24'], frequency: '107.9 FM',
    entryRevision: '2026-12-09', sessionRevision: '2026-11-18', venueInfoUrl: daytonaWeekend,
    entryUrl: `${documents}/12/09/2027_IWSC_Rolex24AtDaytona_PreEvent_EntryList.pdf`,
    sessionSource: `${documents}/11/18/2027-IMSA-Provisional-Schedule-and-SR-Daytona-24H-111826.pdf`,
    sessions: [
      { name: 'Practice 1', startsAt: localDaytona(28, '09:55'), endsAt: localDaytona(28, '11:25') },
      { name: 'Qualifying · GTD', startsAt: localDaytona(28, '14:10'), endsAt: localDaytona(28, '14:25') },
      { name: 'Qualifying · GTD PRO', startsAt: localDaytona(28, '14:30'), endsAt: localDaytona(28, '14:45') },
      { name: 'Qualifying · LMP2 (Bronze drivers)', startsAt: localDaytona(28, '14:50'), endsAt: localDaytona(28, '15:05') },
      { name: 'Qualifying · GTP', startsAt: localDaytona(28, '15:10'), endsAt: localDaytona(28, '15:25') },
      { name: 'Practice 2 · Night practice', startsAt: localDaytona(28, '18:15'), endsAt: localDaytona(28, '19:45') },
      { name: 'Practice 3 · Bronze drivers', startsAt: localDaytona(29, '11:05'), endsAt: localDaytona(29, '11:20') },
      { name: 'Practice 3 · All classes', startsAt: localDaytona(29, '11:20'), endsAt: localDaytona(29, '12:20') },
      { name: 'Race', startsAt: localDaytona(30, '13:40'), endsAt: localDaytona(31, '13:40'), race: true },
    ],
  },
  {
    id: 'sebring-2027', track: 'Sebring International Raceway', name: 'Mobil 1 Twelve Hours of Sebring',
    starts: '2027-03-17', ends: '2027-03-20', zone: eastern, url: eventPage('sebring-international-raceway'),
    aliases: ['sebring'], frequency: '100.9 FM',
    sessionSource: 'https://www.sebringraceway.com/',
    venueInfoUrl: 'https://www.sebringraceway.com/race-day-info/',
    sessions: [{ name: 'Race', date: '2027-03-20', race: true }],
  },
  {
    id: 'long-beach-2027', track: 'Long Beach Street Circuit', name: 'Acura Grand Prix of Long Beach',
    starts: '2027-04-16', ends: '2027-04-17', zone: 'America/Los_Angeles', url: eventPage('long-beach-street-circuit'),
    aliases: ['long beach'],
  },
  {
    id: 'laguna-seca-2027', track: 'WeatherTech Raceway Laguna Seca', name: 'WeatherTech Raceway Laguna Seca',
    starts: '2027-04-30', ends: '2027-05-02', zone: 'America/Los_Angeles', url: eventPage('weathertech-raceway-laguna-seca'),
    aliases: ['laguna seca', 'monterey'],
  },
  {
    id: 'detroit-2027', track: 'Detroit Street Circuit', name: 'Chevrolet Detroit Sports Car Classic',
    starts: '2027-06-04', ends: '2027-06-05', zone: 'America/Detroit', url: eventPage('detroit-street-circuit'),
    aliases: ['detroit'],
  },
  {
    id: 'watkins-glen-2027', track: 'Watkins Glen International', name: 'Sahlen’s Six Hours of The Glen',
    starts: '2027-06-24', ends: '2027-06-27', zone: eastern, url: eventPage('watkins-glen-international'),
    aliases: ['watkins glen', 'hours of the glen'],
  },
  {
    id: 'ctmp-2027', track: 'Canadian Tire Motorsport Park', name: 'Chevrolet Grand Prix',
    starts: '2027-07-09', ends: '2027-07-11', zone: 'America/Toronto', url: eventPage('canadian-tire-motorsport-park'),
    aliases: ['canadian tire motorsport park', 'chevrolet grand prix', 'mosport', 'ctmp'],
  },
  {
    id: 'road-america-2027', track: 'Road America', name: 'Motul SportsCar Endurance Grand Prix',
    starts: '2027-08-05', ends: '2027-08-08', zone: 'America/Chicago', url: eventPage('road-america'),
    aliases: ['road america', 'sportscar endurance grand prix'],
  },
  {
    id: 'vir-2027', track: 'VIRginia International Raceway', name: 'Michelin GT Challenge at VIR',
    starts: '2027-08-20', ends: '2027-08-22', zone: eastern, url: eventPage('virginia-international-raceway'),
    aliases: ['vir', 'virginia international raceway'],
  },
  {
    id: 'indianapolis-2027', track: 'Indianapolis Motor Speedway', name: 'TireRack.com Battle on the Bricks',
    starts: '2027-09-17', ends: '2027-09-19', zone: 'America/Indiana/Indianapolis', url: eventPage('indianapolis-motor-speedway'),
    aliases: ['indianapolis', 'battle on the bricks'],
  },
  {
    id: 'road-atlanta-2027', track: 'Michelin Raceway Road Atlanta', name: 'Motul Petit Le Mans',
    starts: '2027-10-06', ends: '2027-10-09', zone: eastern, url: eventPage('michelin-raceway-road-atlanta'),
    aliases: ['petit le mans', 'road atlanta'],
  },
];

export function trackDate(at: number, zone: string) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
  const part = (name: string) => parts.find((item) => item.type === name)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export const normalizeImsaText = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function matchImsaEvent(name: string, at: number) {
  const title = ` ${normalizeImsaText(name)} `;
  if (!Number.isFinite(at) || /\b(?:test|testing)\b/.test(title) && !title.includes(' roar ')) return undefined;
  const matches = calendar.filter((event) => {
    const day = trackDate(at, event.zone);
    if (day < event.starts || day > event.ends) return false;
    if (event.id === 'daytona-2027' && title.includes(' roar ')) return false;
    // The date disambiguates a feed labelled only Daytona during the Roar.
    return event.aliases.some((alias) => title.includes(` ${alias} `))
      || event.id === 'roar-2027' && title.includes(' daytona ') && !title.includes(' rolex 24 ');
  });
  return matches.length === 1 ? matches[0] : undefined;
}
