// IMSA's championship standings, from the data files it publishes with its official results
// (imsa.results.alkamelcloud.com). They change a few times a race weekend at most, so the server
// looks every six hours and keeps the last good copy on disk. No points table is worked out here.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { imsaStandingsGroup, issuedOn, type ImsaPointsFile, type StandingsGroup, type StandingsView } from '../../src/cards/standings.model';
import { config } from '../config';
import { writeJson } from '../writeJson';

const SITE = 'https://imsa.results.alkamelcloud.com/';
const LOOK_EVERY = 6 * 3600_000;
const RETRY_AFTER = 10 * 60_000;
const KINDS = { Drivers: 'drivers', Teams: 'teams', Manufacturers: 'manufacturers' } as const;

interface Kept { lookedAt: number; view: StandingsView }

export interface PointsLink { url: string; classId: string; kind: StandingsGroup['kind'] }

/** A results page's WeatherTech season tables, official ones over provisional. */
export function pointsLinks(html: string, season: number): { status: StandingsView['status']; links: PointsLink[] } {
  const folders = new Map<string, PointsLink[]>();
  for (const [, href] of html.matchAll(/href="(Results\/[^"]+\.json)"/gi)) {
    let path: string;
    try {
      path = decodeURIComponent(href!);
    } catch {
      continue;
    }
    // Only the season's own folder: an unknown season's page falls back to another.
    const m = /^Results\/\d\d_(\d{4})\/[^/]+\/\d+_IMSA WeatherTech SportsCar Championship\/(POINTS DATA[^/]*)\/IWSC \d+ (GTP|LMP2|GTDPRO|GTD) (Drivers|Teams|Manufacturers)\.json$/.exec(path);
    if (!m || Number(m[1]) !== season) continue;
    const link = { url: new URL(href!, SITE).href, classId: m[3]!, kind: KINDS[m[4] as keyof typeof KINDS] };
    folders.set(m[2]!, [...(folders.get(m[2]!) ?? []), link]);
  }
  const find = (word: RegExp) => [...folders].find(([name]) => word.test(name));
  const best = find(/official/i) ?? find(/^POINTS DATA$/) ?? [...folders][0];
  if (!best) return { status: null, links: [] };
  return { status: /official/i.test(best[0]) ? 'official' : /provisional/i.test(best[0]) ? 'provisional' : null, links: best[1] };
}

/** The season's events, newest first. */
const eventsOn = (html: string) => [...html.matchAll(/<option Value="(\d\d_[^"]+)"/gi)]
  .map((m) => m[1]!)
  .filter((id) => !/^\d\d_\d{4}$/.test(id))
  .sort()
  .reverse();

async function read(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': 'TelemetryDash' }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`IMSA standings: HTTP ${res.status}`);
  return (await res.text()).replace(/^\uFEFF/, '');
}

const page = (season: number, event?: string) =>
  `${SITE}?${new URLSearchParams({ season: `${String(season).slice(2)}_${season}`, ...(event && { evvent: event }) })}`;

/** The newest standings of a season, or null before its first race. */
async function seasonStandings(season: number): Promise<StandingsView | null> {
  const index = await read(page(season));
  if (!index.includes(`Results/${String(season).slice(2)}_${season}/`)) return null;
  for (const event of eventsOn(index)) {
    const { status, links } = pointsLinks(await read(page(season, event)), season);
    if (!links.length) continue;
    const groups: StandingsGroup[] = [];
    let issued = '';
    for (const { url, classId, kind } of links) {
      const file = JSON.parse(await read(url)) as ImsaPointsFile;
      if (Number(file.championship.year) !== season) throw new Error(`IMSA standings: ${season} table is from ${file.championship.year}`);
      groups.push(imsaStandingsGroup(file, classId, kind));
      issued = [issued, issuedOn(file.championship.creation_date)].sort().at(-1)!;
    }
    return {
      seriesId: 'weathertech', season, mode: 'after-race', date: issued, status, source: page(season, event), groups,
      notes: ['As IMSA publishes them after a race. They don’t move during one.'],
    };
  }
  return null;
}

const file = () => join(config.dataDir, 'imsa', 'standings.json');
let kept: Kept | null = null;
let failedAt = 0;
let looking: Promise<void> | null = null;

async function look(now: number) {
  const year = new Date(now).getFullYear();
  // Until this season's first race, last season's final standings are the latest.
  const view = (await seasonStandings(year)) ?? (await seasonStandings(year - 1));
  if (!view) throw new Error('IMSA standings: none published');
  kept = { lookedAt: now, view };
  await writeJson(file(), kept);
}

/** The latest published standings; an old copy while IMSA can't be reached. Throws with neither. */
export async function imsaStandings(now = Date.now()): Promise<StandingsView> {
  kept ??= await readFile(file(), 'utf8').then((text) => JSON.parse(text) as Kept, () => null);
  if (now - (kept?.lookedAt ?? 0) >= LOOK_EVERY && now - failedAt >= RETRY_AFTER) {
    looking ??= look(now)
      .catch((e: Error) => {
        failedAt = now;
        console.warn(e.message);
      })
      .finally(() => { looking = null; });
  }
  // A dozen files take a few seconds: only wait when there's nothing to show meanwhile.
  if (!kept && looking) await looking;
  if (!kept) throw new Error('IMSA standings unavailable');
  return kept.view;
}
