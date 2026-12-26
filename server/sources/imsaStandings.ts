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
const CLASS_ORDER = ['GTP', 'LMP2', 'GTDPRO', 'GTD'];
const KIND_ORDER = ['drivers', 'teams', 'manufacturers'];
/** Three championships a class, but LMP2 has no manufacturers'. */
const TABLES = CLASS_ORDER.length * KIND_ORDER.length - 1;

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
  // Whole words: "Unofficial" has "official" in it.
  const best = find(/\bofficial\b/i) ?? find(/^POINTS DATA$/) ?? [...folders][0];
  if (!best) return { status: null, links: [] };
  return { status: /\bofficial\b/i.test(best[0]) ? 'official' : /provisional|unofficial/i.test(best[0]) ? 'provisional' : null, links: best[1] };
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
  // Each table from the newest event that has it: a class that skips a round keeps its standings.
  const found = new Map<string, StandingsGroup>();
  for (const event of eventsOn(index)) {
    const source = page(season, event);
    const { status, links } = pointsLinks(await read(source), season);
    for (const { url, classId, kind } of links) {
      if (found.has(`${classId}-${kind}`)) continue;
      const file = JSON.parse(await read(url)) as ImsaPointsFile;
      if (Number(file.championship.year) !== season) throw new Error(`IMSA standings: ${season} table is from ${file.championship.year}`);
      found.set(`${classId}-${kind}`, { ...imsaStandingsGroup(file, classId, kind), issued: issuedOn(file.championship.creation_date), status, source });
    }
    if (found.size >= TABLES) break;
  }
  const groups = [...found.values()].sort((a, b) =>
    CLASS_ORDER.indexOf(a.classId) - CLASS_ORDER.indexOf(b.classId) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  if (!groups.length) return null;
  const newest = groups.reduce((a, g) => (g.issued! > a.issued! ? g : a));
  return {
    seriesId: 'weathertech', season, mode: 'after-race', date: newest.issued!, status: newest.status!, source: newest.source!, groups,
    notes: ['As IMSA publishes them after a race. They don’t move during one.'],
  };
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
  // A damaged copy is read as none, and replaced.
  kept ??= await readFile(file(), 'utf8').then((text) => {
    const saved = JSON.parse(text) as Partial<Kept> | null;
    const whole = Array.isArray(saved?.view?.groups)
      && saved.view.groups.every((group) => Array.isArray(group?.rows) && group.rows.every((row) => typeof row?.lastName === 'string' && typeof row.points === 'string'));
    return whole && typeof saved.lookedAt === 'number' ? (saved as Kept) : null;
  }).catch(() => null);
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
