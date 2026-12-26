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
  /** Null when the feed gives none. */
  laps: number | null;
  lastLap: string | null;
  bestLap: string | null;
  pitStops: number | null;
  inPit: boolean;
  /** Neighbours in class, in races only. */
  battle?: {
    ahead: ImsaBattle | null;
    behind: ImsaBattle | null;
    /** There are cars further back, but the one in the next position is missing. */
    behindUnknown?: true;
  };
  /** Pit stops and stints; absent when the feed gives no stop count. */
  pit?: ImsaPitInfo;
  /** From Al Kamel, when turned on: team, and the sector times of `lastLap`. */
  team?: string;
  sectors?: string[];
}

export interface ImsaBattle {
  number: string;
  driver: string | null;
  inPit: boolean;
  /** "1.234s", "2 laps", or null when the feed doesn't settle it. */
  gap: string | null;
  text: string;
}

export interface ImsaTimeInfo {
  driver: string | null;
  /** Epoch ms; null when the start wasn't seen. */
  since: number | null;
  /** Up to the last update. When `startSeen` is false, at least this long. Null in the pits. */
  seconds: number | null;
  startSeen: boolean;
  /** "42m", "1h 05m", "12m+" (start not seen) or "In pit". */
  text: string;
}

export interface ImsaStint {
  number: number;
  driver: string | null;
  startedAt: number | null;
  endedAt: number | null;
  seconds: number | null;
  text: string;
  current: boolean;
}

export interface ImsaPitInfo {
  stops: number;
  driverChanges: number;
  /** False when stints were missed, so there may have been more changes. */
  driverChangesComplete: boolean;
  stint: ImsaTimeInfo;
  /** Null while the feed hasn't named the driver. */
  inCar: ImsaTimeInfo | null;
  /** An estimate from this car's own stint lengths; needs two seen in full. */
  nextStop: { estimatedAt: number; minutes: number; text: string; basedOnStints: number } | null;
  /** Empty in `/live`; see `ImsaCarHistory`. */
  history: ImsaStint[];
  /** Stints the server never saw. */
  missedStints: number;
}

/** One live car's stint history, asked for when its details are open. */
export interface ImsaCarHistory {
  event: string;
  session: string;
  updatedAt: number;
  number: string;
  history: ImsaStint[];
}

export interface ImsaLive {
  event: string;
  session: string;
  /** When IMSA last changed its file (epoch ms). */
  updatedAt: number;
  flag: string | null;
  /** When IMSA last answered for `flag` (epoch ms); absent with no flag. */
  flagHeardAt?: number;
  /** When IMSA last changed the leaderboard or the flag and clock, whichever is newer. */
  feedChangedAt?: number;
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
  /** Changes with any of the guide's files; older servers don't send it. */
  revision?: string;
  eventId?: string;
  entries?: ImsaEntry[];
  sourceUrl?: string;
}

/** PDFs of one venue's maps, kept in DATA_DIR. */
export interface VenueMap {
  /** `<track>-<year>`, e.g. "daytona-2026". The year is the map's, not the race's. */
  id: string;
  track: string;
  year: number;
  /** PDF names without ".pdf", e.g. "facility". */
  files: string[];
}

/** Longer than any race: updates further apart under one name are different sessions. */
export const SAME_SESSION = 36 * 3600_000;
