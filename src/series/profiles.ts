import type { DriverMarker, SeriesProfile, TemplateId } from './types';
import { TEMPLATE_IDS } from './types';

// NASCAR's feed marks rookies with "#" and points-ineligible drivers with "(i)".
const pointsIneligible: DriverMarker = {
  feedToken: '(i)',
  label: '(i)',
  meaning: 'Ineligible for points in this series',
};
const rookie: DriverMarker = { feedToken: '#', label: '(R)', meaning: 'Rookie' };
// The feed's "(C)" name text over-marks, so the server rewrites it from is_in_chase
// (see withChaseMarkers) before anything reads it.
// Shown as a light yellow row tint rather than a suffix.
const chase: DriverMarker = { feedToken: '(C)', label: '(C)', meaning: 'Drivers in the Chase', display: 'highlight' };

// Bar colors are the sampled logo colors darkened just enough for 4.5:1 top-bar text.
// Stripes reuse the exact same value so the band and the bar read as one color.
const OREILLY_GREEN = '#007A38';
const CRAFTSMAN_RED = '#B81E24';

const IMSA_RED = '#E51E25';

const ALL_NASCAR_TEMPLATES: TemplateId[] = [...TEMPLATE_IDS];

export const cup: SeriesProfile = {
  id: 'cup',
  body: 'nascar',
  displayName: 'Cup Series',
  status: 'primary',
  accent: { light: '#8F6B00', dark: '#FFD100' },
  brand: {
    stripes: ['#FFD100', '#E4002B', '#0072CE'],
    dashboard: { barBg: '#000000', barFg: '#FFFFFF', barMuted: '#B5B5B5', highlight: '#FFD100' },
  },
  competitorUnit: 'driver',
  classes: [],
  markers: [rookie, pointsIneligible, chase],
  stopTypes: ['four-tire', 'two-tire', 'fuel-only'],
  segmentName: 'Stage',
  fuelUnit: 'GAL',
  enabledTemplates: ALL_NASCAR_TEMPLATES,
};

// Same as Cup; Cup drivers moonlighting here carry the (i) marker.
export const oreilly: SeriesProfile = {
  ...cup,
  id: 'oreilly',
  displayName: "O'Reilly Auto Parts Series",
  status: 'launch',
  accent: { light: '#00843D', dark: OREILLY_GREEN },
  brand: {
    stripes: [OREILLY_GREEN, '#E31837', OREILLY_GREEN],
    dashboard: { barBg: OREILLY_GREEN, barFg: '#FFFFFF', barMuted: '#E3F4EA', highlight: '#FFFFFF' },
  },
};

// Same as Cup; shorter races and fewer stops need no profile change.
export const craftsman: SeriesProfile = {
  ...cup,
  id: 'craftsman',
  displayName: 'Craftsman Truck Series',
  status: 'launch',
  accent: { light: '#D2232A', dark: CRAFTSMAN_RED },
  brand: {
    stripes: [CRAFTSMAN_RED, '#000000', CRAFTSMAN_RED],
    dashboard: { barBg: CRAFTSMAN_RED, barFg: '#FFFFFF', barMuted: '#FBE3E4', highlight: '#FFFFFF' },
  },
};

export const weathertech: SeriesProfile = {
  id: 'weathertech',
  body: 'imsa',
  displayName: 'WeatherTech',
  status: 'launch',
  accent: { light: '#B31820', dark: IMSA_RED },
  brand: {
    stripes: [IMSA_RED, '#FFFFFF', '#050708'],
    dashboard: { barBg: '#050708', barFg: '#FFFFFF', barMuted: '#CBCBCB', highlight: IMSA_RED },
  },
  competitorUnit: 'car',
  // Number plate colors sampled from the 2026 Petit Le Mans spotter guide.
  classes: [
    { id: 'GTP', name: 'GTP', color: '#231F20' },
    { id: 'LMP2', name: 'LMP2', color: '#3853A2' },
    { id: 'GTDPRO', name: 'GTD PRO', color: '#CD363D' },
    { id: 'GTD', name: 'GTD', color: '#01AE43' },
  ],
  markers: [],
  stopTypes: ['driver-change'],
  segmentName: null,
  fuelUnit: 'L',
  enabledTemplates: [],
};

/** An IMSA class id's name, or the id itself. */
export const classNameOf = (id: string) => weathertech.classes.find((c) => c.id === id)?.name ?? id;

export const profiles = { cup, oreilly, craftsman, weathertech } satisfies Record<string, SeriesProfile>;
export const seriesList: SeriesProfile[] = Object.values(profiles);

export function isTemplateEnabled(profile: SeriesProfile, template: TemplateId) {
  return profile.enabledTemplates.includes(template);
}
