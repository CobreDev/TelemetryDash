// Watches the live sessions and sends alerts to the ntfy app, which can show them with
// TelemetryDash closed. The iPhone chooses what it wants; the choice is kept in DATA_DIR.
import { randomBytes } from 'node:crypto';
import { readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { ALERT_KINDS, alertDetector, REPEAT, type Alert, type AlertKind, type AlertState } from '../src/data/alerts';
import { imsaFlag, isRaceSession } from '../src/data/imsa/live';
import { flagFromFeed } from '../src/data/nascar/feed';
import { config } from './config';
import { imsaLive } from './sources/imsaLive';
import { nascarOnTrack } from './sources/nascarLive';
import { writeJson } from './writeJson';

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
export const CAR_ALERT_EXPIRES = 2 * 60_000;
/** A red not yet delivered is tried again this often, while it stands. */
export const RED_RETRY = 60_000;
/** A delivered red last seen standing within this long is the same one, so a restart doesn't ring it again. */
const SAME_RED = 10 * 60_000;
/** A send that timed out may have arrived, so after this many timeouts a red is tried less often. */
const RED_TIMEOUTS = 3;
const SLOW_RED_RETRY = 5 * 60_000;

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
/** Settings changes are made one at a time. */
let saving: Promise<unknown> = Promise.resolve();

const write = (settings: AlertSettings) => writeJson(file(), settings);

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

export function saveAlertSettings(patch: unknown) {
  const save = saving.then(async () => {
    const next = changed(await alertSettings(), patch);
    await write(next);
    // Only now: a change that couldn't be saved didn't happen.
    held = { path: file(), settings: Promise.resolve(next) };
    return next;
  });
  saving = save.catch(() => {});
  return save;
}

const recent: SentAlert[] = [];
export const recentAlerts = () => [...recent];

/** A red still standing, and whether there's nothing left to send for it. */
interface Red {
  session: string;
  seenAt: number;
  done: boolean;
  /** Sends that timed out. */
  timeouts?: number;
  /** Since when an undelivered one has shown another flag. */
  offSince?: number;
}

/** One try, and one more if ntfy couldn't be reached and it's still wanted. Refusals aren't repeated. */
async function publish(topic: string, title: string, alert: Pick<Alert, 'kind' | 'text'>, fetcher: typeof fetch, wait: number, red?: Red, still?: () => Promise<boolean>) {
  const body = JSON.stringify({ topic, title, message: alert.text, priority: alert.kind === 'red' ? 5 : 4 });
  for (let attempt = 0; ; attempt++) {
    let error: string;
    try {
      const res = await fetcher(config.ntfyUrl, { method: 'POST', body, signal: AbortSignal.timeout(8_000) });
      if (res.ok) return null;
      error = res.status === 429 ? 'ntfy refused it: too many messages' : `ntfy answered ${res.status}`;
      if (res.status < 500) return error;
    } catch (e) {
      error = "Couldn't reach ntfy";
      if (red && (e as Error).name === 'TimeoutError') red.timeouts = (red.timeouts ?? 0) + 1;
    }
    if (attempt || (red?.timeouts ?? 0) >= RED_TIMEOUTS) return error;
    await new Promise((resolve) => setTimeout(resolve, wait));
    if (still && !(await still())) return error;
  }
}

export async function send(alert: Pick<Alert, 'kind' | 'text'>, title: string, fetcher: typeof fetch = fetch, wait = 2_000, red?: Red, still?: () => Promise<boolean>) {
  const { topic } = await alertSettings();
  const error = await publish(topic, title, alert, fetcher, wait, red, still);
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
    const flag = imsaFlag(imsa.flag);
    states.push({
      seriesId: 'weathertech',
      session: `${imsa.event}/${imsa.session}`,
      isRace: isRaceSession(imsa.session),
      asOf: imsa.updatedAt,
      // The last-lap white flag leaves the flag as it was.
      flag: flag === 'white' ? null : flag,
      changedAt: imsaLive.changedAt(),
      confirmed: imsaLive.confirmed(),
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
      changedAt: nascar.changedAt,
      confirmed: nascar.confirmed,
      flag: flag === 'white' ? 'green' : flag === 'green' || flag === 'yellow' || flag === 'red' || flag === 'checkered' ? flag : null,
      cars: nascar.cars,
    });
  }
  return states;
}

/** What a restart must not forget: when car alerts went out, and each series' red. */
interface Sent { cars: number[]; reds: Record<string, Red> }

async function readSent(path: string): Promise<Sent> {
  const none = { cars: [], reds: {} };
  try {
    const saved = JSON.parse(await readFile(path, 'utf8')) as Partial<Sent>;
    return Array.isArray(saved.cars) && saved.reds ? { cars: saved.cars, reds: saved.reds } : none;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.warn(`Sent alerts couldn't be read: ${(e as Error).message}`);
    return none;
  }
}

export function alertWatcher(sessions: () => AlertState[] = onTrack, fetcher: typeof fetch = fetch) {
  const look = alertDetector();
  const path = join(config.dataDir, 'alerts-sent.json');
  let loading: Promise<Sent> | undefined;
  let saved: Promise<unknown> = Promise.resolve();
  // Flags have a line of their own: a red mustn't wait behind a car alert that's stuck.
  let flags: Promise<unknown> = Promise.resolve();
  let cars: Promise<unknown> = Promise.resolve();
  /** When each red may next be tried; Infinity while it's being sent. */
  const nextTry = new WeakMap<Red, number>();
  let latest = 0;

  const failed = (e: Error) => console.warn(`Alert failed: ${e.message}`);
  const save = (sent: Sent) => {
    saved = saved.then(() => writeJson(path, sent)).catch((e: Error) => console.warn(`Sent alerts couldn't be saved: ${e.message}`));
  };
  /** Asked again just before sending: the choice may have changed while it waited. */
  async function wanted({ seriesId, kind, car }: Alert) {
    const { enabled, kinds, pins } = await alertSettings();
    return enabled && kinds.includes(kind) && (!car || !!pins[seriesId]?.includes(car));
  }
  const deliver = (alert: Alert, red?: Red) => send(alert, TITLES[alert.seriesId] ?? 'TelemetryDash', fetcher, undefined, red,
    // A red that has since given way to another flag isn't tried again either.
    async () => red?.offSince === undefined && wanted(alert));

  function sendRed(sent: Sent, red: Red, seriesId: string) {
    const alert: Alert = { seriesId, kind: 'red', text: 'Red flag' };
    nextTry.set(red, Infinity);
    let skipped = false;
    flags = flags.then(async () => {
      const want = await wanted(alert);
      // Another flag may be showing by the time its turn comes.
      if ((skipped = red.offSince !== undefined)) return;
      red.done = !want || !(await deliver(alert, red)).error;
      if (red.done || red.timeouts) save(sent);
    }).catch(failed).finally(() => nextTry.set(red, skipped ? -Infinity : latest + ((red.timeouts ?? 0) >= RED_TIMEOUTS ? SLOW_RED_RETRY : RED_RETRY)));
  }

  /** Looks once. Sending carries on behind, so a slow ntfy can't delay the next look. */
  return async function tick(now = Date.now()) {
    latest = now;
    const settings = await alertSettings();
    const sent = await (loading ??= readSent(path));
    for (const state of sessions()) {
      const id = state.seriesId;
      let red = sent.reds[id];
      const other = !!state.flag && state.flag !== 'red';
      // An undelivered red is kept through a flicker that the detector's repeat guard wouldn't raise again.
      if (red && other && !red.done && red.offSince === undefined) {
        red.offSince = now;
        save(sent);
      }
      const over = red && (red.done
        ? other || now - red.seenAt > SAME_RED
        : red.offSince !== undefined && now - red.offSince > REPEAT);
      if (red && (red.session !== state.session || over)) {
        // A send of it may still be waiting to try again.
        red.offSince ??= now;
        delete sent.reds[id];
        red = undefined;
        save(sent);
      } else if (red && state.flag === 'red' && (red.offSince !== undefined || now - red.seenAt >= 60_000)) {
        red.offSince = undefined;
        red.seenAt = now;
        save(sent);
      }
      // Looked at even while off, so turning alerts on doesn't report old news.
      for (const alert of look(state, new Set(settings.pins[id]), now)) {
        if (alert.kind === 'red') {
          // Sent below, unless it's one from before a restart.
          if (!red) {
            red = sent.reds[id] = { session: state.session, seenAt: now, done: false };
            save(sent);
          }
        } else if (alert.car) {
          cars = cars.then(async () => {
            if (latest - now > CAR_ALERT_EXPIRES || !(await wanted(alert))) return;
            sent.cars = sent.cars.filter((at) => latest - at < 24 * 3600_000);
            if (sent.cars.length >= CAR_ALERTS_A_DAY) {
              console.warn(`Alert not sent (${alert.text}): the day's car alerts are used up`);
              return;
            }
            sent.cars.push(latest);
            save(sent);
            await deliver(alert);
          }).catch(failed);
        } else {
          flags = flags.then(async () => { if (await wanted(alert)) await deliver(alert); }).catch(failed);
        }
      }
      if (red && !red.done && state.flag === 'red' && state.confirmed !== false && now >= (nextTry.get(red) ?? -Infinity)) sendRed(sent, red, id);
    }
    await Promise.all([flags, cars]);
    await saved;
  };
}

export function startAlerts() {
  const tick = alertWatcher();
  setInterval(() => {
    // Not awaited: the send queue may run long.
    void tick().catch((e: Error) => console.warn(`Alerts: ${e.message}`));
  }, LOOK_EVERY).unref();
}
