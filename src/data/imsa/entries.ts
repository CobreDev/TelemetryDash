import rosters from './daytona-2027-entries.json';
import type { ImsaEntry } from './types';

/** Official entry lists by calendar event id. */
export const officialEntries: Record<string, ImsaEntry[]> = rosters;
