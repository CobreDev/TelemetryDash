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
