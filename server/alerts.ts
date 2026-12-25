// Watches the live sessions and sends alerts to the ntfy app, which can show them with
// TelemetryDash closed. The iPhone chooses what it wants; the choice is kept in DATA_DIR.
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ALERT_KINDS, alertDetector, type Alert, type AlertKind, type AlertState } from '../src/data/alerts';
import { isRaceSession } from '../src/data/imsa/live';
import { flagFromFeed } from '../src/data/nascar/feed';
import { config } from './config';
import { imsaLive } from './sources/imsaLive';
import { nascarOnTrack } from './sources/nascarLive';

export interface AlertSettings {
  enabled: boolean;
  kinds: AlertKind[];
  /** Pinned car numbers by series id. */
  pins: Record<string, string[]>;
  /** The ntfy topic. Anyone who knows it can read the alerts, so it's long and random. */
  topic: string;
}

export interface SentAlert { at: number; title: string; text: string; error: string | null }

const TITLES: Record<string, string> = { weathertech: 'IMSA', cup: 'NASCAR Cup', oreilly: "NASCAR O'Reilly", craftsman: 'NASCAR Trucks' };
const SERIES = Object.keys(TITLES);
const RECENT = 20;
const LOOK_EVERY = 5_000;
/** ntfy limits free messages each day, so car alerts stop here and leave room for flags. */
export const CAR_ALERTS_A_DAY = 150;

const file = () => join(config.dataDir, 'alerts.json');
const fresh = (): AlertSettings => ({ enabled: false, kinds: [...ALERT_KINDS], pins: {}, topic: `telemetrydash-${randomBytes(12).toString('hex')}` });

/** Takes only what is well-formed from a request or the saved file. */
export function changed(from: AlertSettings, patch: unknown): AlertSettings {
  const { enabled, kinds, pins } = (patch ?? {}) as Record<string, unknown>;
  return {
    topic: from.topic,
    enabled: typeof enabled === 'boolean' ? enabled : from.enabled,
    kinds: Array.isArray(kinds) ? ALERT_KINDS.filter((kind) => kinds.includes(kind)) : from.kinds,
    pins: pins && typeof pins === 'object'
      ? Object.fromEntries(SERIES.map((id) => {
          const cars = (pins as Record<string, unknown>)[id];
          return [id, Array.isArray(cars) ? cars.filter((n): n is string => typeof n === 'string' && /^[0-9]{1,4}$/.test(n)).slice(0, 100) : []];
        }))
      : from.pins,
  };
}

let held: { path: string; settings: Promise<AlertSettings> } | undefined;
let writing: Promise<unknown> = Promise.resolve();

async function write(settings: AlertSettings) {
  const path = file();
  await mkdir(config.dataDir, { recursive: true });
  // Write-then-rename so a crash never leaves half a file.
  await writeFile(`${path}.tmp`, JSON.stringify(settings));
  await rename(`${path}.tmp`, path);
}

export function alertSettings(): Promise<AlertSettings> {
  const path = file();
  if (held?.path !== path) {
    held = {
      path,
      settings: read(path),
    };
    // A passing disk error is tried again at the next look.
    held.settings.catch(() => { held = undefined; });
  }
  return held.settings;
}

async function read(path: string): Promise<AlertSettings> {
  const text = await readFile(path, 'utf8').catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e;
    return null;
  });
  if (text !== null) {
    try {
      const saved = JSON.parse(text) as { topic: string };
      if (typeof saved.topic === 'string') return changed({ ...fresh(), topic: saved.topic }, saved);
    } catch {
      // Damaged: handled below.
    }
    console.warn('Alert settings were damaged; starting again with a new topic');
    await rename(path, `${path}.bad`);
  }
  const settings = fresh();
  await write(settings);
  return settings;
}

export async function saveAlertSettings(patch: unknown) {
  const next = changed(await alertSettings(), patch);
  held = { path: file(), settings: Promise.resolve(next) };
  writing = writing.then(() => write(next), () => write(next));
  await writing;
  return next;
}

const recent: SentAlert[] = [];
export const recentAlerts = () => [...recent];

/** One try, and one more if ntfy couldn't be reached. Refusals aren't repeated. */
async function publish(topic: string, title: string, alert: Pick<Alert, 'kind' | 'text'>, fetcher: typeof fetch, wait: number) {
  const body = JSON.stringify({ topic, title, message: alert.text, priority: alert.kind === 'red' ? 5 : 4 });
  for (let attempt = 0; ; attempt++) {
    let error: string;
    try {
      const res = await fetcher(config.ntfyUrl, { method: 'POST', body, signal: AbortSignal.timeout(8_000) });
      if (res.ok) return null;
      error = res.status === 429 ? 'ntfy refused it: too many messages' : `ntfy answered ${res.status}`;
      if (res.status < 500) return error;
    } catch {
      error = "Couldn't reach ntfy";
    }
    if (attempt) return error;
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}

export async function send(alert: Pick<Alert, 'kind' | 'text'>, title: string, fetcher: typeof fetch = fetch, wait = 2_000) {
  const { topic } = await alertSettings();
  const error = await publish(topic, title, alert, fetcher, wait);
  const sent = { at: Date.now(), title, text: alert.text, error };
  recent.unshift(sent);
  recent.length = Math.min(recent.length, RECENT);
  if (error) console.warn(`Alert not sent (${alert.text}): ${error}`);
  return sent;
}

/** The sessions the collectors hold right now. */
function onTrack(): AlertState[] {
  const states: AlertState[] = [];
  const imsa = imsaLive.current();
  if (imsa) {
    const flag = imsa.flag ?? '';
    states.push({
      seriesId: 'weathertech',
      session: `${imsa.event}/${imsa.session}`,
      isRace: isRaceSession(imsa.session),
      asOf: imsa.updatedAt,
      flag: /check/i.test(flag) ? 'checkered' : /red/i.test(flag) ? 'red' : /yellow|caution|fcy/i.test(flag) ? 'yellow' : /green/i.test(flag) ? 'green' : null,
      cars: imsa.cars.map(({ number, classId, classPosition, inPit }) => ({ number, classId, classPosition, inPit })),
    });
  }
  const nascar = nascarOnTrack();
  if (nascar) {
    const flag = flagFromFeed(nascar.flag);
    states.push({
      seriesId: nascar.seriesId,
      session: nascar.session,
      isRace: nascar.isRace,
      asOf: nascar.asOf,
      flag: flag === 'white' ? 'green' : flag === 'green' || flag === 'yellow' || flag === 'red' || flag === 'checkered' ? flag : null,
      cars: nascar.cars,
    });
  }
  return states;
}

export function alertWatcher(sessions: () => AlertState[] = onTrack, fetcher: typeof fetch = fetch) {
  const look = alertDetector();
  let queue: Promise<unknown> = Promise.resolve();
  /** When each car alert of the past day was sent. */
  let carAlerts: number[] = [];
  /** Looks once. Sending carries on behind, in order, so a slow ntfy can't delay the next look. */
  return async function tick(now = Date.now()) {
    const settings = await alertSettings();
    for (const state of sessions()) {
      // Looked at even while off, so turning alerts on doesn't report old news.
      for (const alert of look(state, new Set(settings.pins[state.seriesId]), now)) {
        if (!settings.enabled || !settings.kinds.includes(alert.kind)) continue;
        if (alert.car) {
          carAlerts = carAlerts.filter((at) => now - at < 24 * 3600_000);
          if (carAlerts.length >= CAR_ALERTS_A_DAY) {
            console.warn(`Alert not sent (${alert.text}): the day's car alerts are used up`);
            continue;
          }
          carAlerts.push(now);
        }
        const title = TITLES[alert.seriesId] ?? 'TelemetryDash';
        queue = queue.then(() => send(alert, title, fetcher)).catch((e: Error) => console.warn(`Alert failed: ${e.message}`));
      }
    }
    return queue;
  };
}

export function startAlerts() {
  const tick = alertWatcher();
  setInterval(() => {
    // Not awaited: the send queue may run long.
    void tick().catch((e: Error) => console.warn(`Alerts: ${e.message}`));
  }, LOOK_EVERY).unref();
}
