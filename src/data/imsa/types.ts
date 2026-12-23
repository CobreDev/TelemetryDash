export interface ImsaEntry {
  number: string;
  classId: string;
  team: string;
  vehicle: string;
  drivers: string[];
  guidePage?: number;
}

export interface ImsaResult {
  number: string;
  position: number | null;
  classPosition: number | null;
  classGap: string | null;
  laps: number;
  bestLap: string | null;
  pitStops?: number;
  status?: string;
}

export interface ImsaCarReport {
  sectors: (string | null)[];
  stints: { driver: string; start: string; end: string; duration: string }[];
  pitStops: { number: number; time: string; duration: string; driverOut: string }[];
}

export interface ImsaSnapshot {
  id: string;
  label: string;
  sources: { label: string; url: string }[];
  results: ImsaResult[];
}

export interface ImsaWeekend {
  id: string;
  name: string;
  venue: string;
  dates: string;
  sessions: { id: string; name: string; startsAt: string }[];
  snapshots: { id: string; label: string; sessionId: string }[];
  entries: ImsaEntry[];
  guideUrl: string;
  imsaTimingUrl: string;
  alKamelTimingUrl: string;
  radio: { url: string; frequency: string; streamUrl?: string };
}

export interface ImsaLiveCar {
  number: string;
  classId: string;
  position: number | null;
  classPosition: number | null;
  driver: string | null;
  vehicle: string | null;
  /** Gap to the class leader, and to the car ahead in class. */
  classGap: string | null;
  interval: string | null;
  laps: number;
  lastLap: string | null;
  bestLap: string | null;
  pitStops: number | null;
  inPit: boolean;
  /** From Al Kamel, when turned on: team, and the sector times of `lastLap`. */
  team?: string;
  sectors?: string[];
}

export interface ImsaLive {
  event: string;
  session: string;
  /** When IMSA last changed its file (epoch ms). */
  updatedAt: number;
  flag: string | null;
  elapsed: string | null;
  remaining: string | null;
  cars: ImsaLiveCar[];
}

export interface ImsaRecordedRace {
  id: string;
  name: string;
  updatedAt: number;
}

export interface ImsaGuide {
  /** `<track>-<year>`, e.g. "daytona-2026". */
  id: string;
  label: string;
  /** Car numbers that have a picture. */
  cars: string[];
  pdf: boolean;
  eventId?: string;
  entries?: ImsaEntry[];
  sourceUrl?: string;
}
