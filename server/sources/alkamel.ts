// Optional (ALKAMEL_TIMING=1): team names and last-lap sector times from Al Kamel's live timing,
// for personal use — their terms don't allow passing the data on. It connects only while IMSA
// shows a session, and speaks the same protocol (DDP) as their own page. Unofficial: the message
// shapes were read from a finished session, so everything is treated as optional.
import type { ImsaLiveCar } from '../../src/data/imsa/types';

const URL = 'wss://livetiming.alkamelsystems.com/websocket';

interface Ref { $value?: string }
interface Doc {
  session?: Ref;
  sessions?: Ref[];
  status?: { startTime?: number; isClosed?: boolean };
  standings?: { standings?: Record<string, { data?: string; lastLapTime?: number; lastSectors?: string }> };
  entry?: Record<string, { team?: string; class?: string }>;
}
export type Collections = Map<string, Map<string, Doc>>;

export interface AlKamelCar {
  team: string | null;
  classId: string | null;
  lastLapMs: number | null;
  sectors: string[];
}

const seconds = (ms: number) => (ms / 1000).toFixed(3);

/** "1;24285;false;…;2;45848;…": each sector number is followed by its time and some flags. */
function parseSectors(text: string | undefined): string[] {
  const tokens = (text ?? '').split(';');
  const times: string[] = [];
  tokens.forEach((token, i) => {
    const ms = Number(tokens[i + 1]);
    if (token === String(times.length + 1) && ms > 0) times.push(seconds(ms));
  });
  return times;
}

/** IMSA writes "1:38.661"; Al Kamel counts milliseconds. */
export function lapMs(time: string | null): number | null {
  if (!time || !/^(\d+:){0,2}\d+(\.\d+)?$/.test(time)) return null;
  return Math.round(time.split(':').reduce((total, part) => total * 60 + Number(part), 0) * 1000);
}

/** Silence this long means the connection has died without saying so; DDP pings far oftener. */
const SILENT_FOR = 90_000;

/**
 * Started and not closed. The clock stopping (a red flag) or running out (cars still taking
 * the flag) doesn't end a session.
 */
const isOpen = (d: Doc) => !!d.status?.startTime && !d.status.isClosed;

/** One session's entries and standings, by car number. */
function sessionCars(docs: Collections, session: string): Map<string, AlKamelCar> {
  const all = (name: string) => [...(docs.get(name)?.values() ?? [])];
  const cars = new Map<string, AlKamelCar>();
  const mine = (name: string) => all(name).find((d) => d.session?.$value === session);
  const car = (number: string) => {
    let found = cars.get(number);
    if (!found) cars.set(number, (found = { team: null, classId: null, lastLapMs: null, sectors: [] }));
    return found;
  };
  for (const [number, e] of Object.entries(mine('session_entry')?.entry ?? {}))
    Object.assign(car(number), { team: e.team || null, classId: e.class || null });
  for (const row of Object.values(mine('standings')?.standings?.standings ?? {})) {
    const number = row.data?.split(';')[1];
    if (number) Object.assign(car(number), { lastLapMs: row.lastLapTime ?? null, sectors: parseSectors(row.lastSectors) });
  }
  return cars;
}

/**
 * The session on track now, by car number; empty when none is open. If several are, the one
 * whose entry list best matches the cars IMSA is showing.
 */
export function alkamelCars(docs: Collections, onTrack: Pick<ImsaLiveCar, 'number' | 'classId'>[] = []): Map<string, AlKamelCar> {
  const open = [...(docs.get('session_status')?.values() ?? [])].filter(isOpen);
  const score = (cars: Map<string, AlKamelCar>) => onTrack.filter((c) => cars.get(c.number)?.classId === c.classId).length;
  return open
    .map((d) => sessionCars(docs, d.session?.$value ?? ''))
    .reduce((best, cars) => (!best.size || score(cars) > score(best) ? cars : best), new Map<string, AlKamelCar>());
}

/** Adds what Al Kamel knows to IMSA's rows, only where the two clearly describe the same thing. */
export function withAlKamel(cars: ImsaLiveCar[], extra: Map<string, AlKamelCar>): ImsaLiveCar[] {
  return cars.map((car) => {
    const found = extra.get(car.number);
    if (!found || (found.classId && found.classId !== car.classId)) return car;
    // Sectors belong to one lap: show them only when both sources time it the same.
    const sameLap = found.lastLapMs !== null && found.lastLapMs === lapMs(car.lastLap);
    return { ...car, ...(found.team ? { team: found.team } : {}), ...(sameLap && found.sectors.length ? { sectors: found.sectors } : {}) };
  });
}

type Socket = Pick<WebSocket, 'send' | 'close' | 'onopen' | 'onmessage' | 'onclose' | 'onerror'>;

export function alkamelClient(open: () => Socket = () => new WebSocket(URL), now = Date.now) {
  let socket: Socket | null = null;
  let heard = 0;
  let docs: Collections = new Map();
  const subscribed = new Set<string>();
  const send = (message: object) => socket?.send(JSON.stringify(message));

  function subscribe(name: string, param: unknown) {
    const id = `${name}:${JSON.stringify(param)}`;
    if (subscribed.has(id)) return;
    subscribed.add(id);
    send({ msg: 'sub', id, name, params: [param] });
  }

  /** Follows the feed's session list, and each running session's data. */
  function follow() {
    for (const feed of docs.get('feeds')?.values() ?? []) {
      if (!feed.sessions?.length) continue;
      subscribe('sessions', feed.sessions);
      for (const session of feed.sessions) subscribe('sessionStatus', session);
    }
    for (const doc of docs.get('session_status')?.values() ?? []) {
      if (!isOpen(doc)) continue;
      subscribe('entry', doc.session);
      subscribe('standings', doc.session);
    }
  }

  function receive(text: string) {
    const m = JSON.parse(text) as { msg?: string; collection?: string; id?: string; fields?: object; cleared?: string[] };
    if (m.msg === 'ping') return send({ msg: 'pong', ...(m.id ? { id: m.id } : {}) });
    if (m.msg === 'connected') return subscribe('livetimingFeed', 'imsa');
    if (!m.collection || !m.id) return;
    let collection = docs.get(m.collection);
    if (!collection) docs.set(m.collection, (collection = new Map()));
    if (m.msg === 'removed') collection.delete(m.id);
    else if (m.msg === 'added' || m.msg === 'changed') {
      const doc: Record<string, unknown> = { ...collection.get(m.id), ...m.fields };
      for (const key of m.cleared ?? []) delete doc[key];
      collection.set(m.id, doc as Doc);
    }
    follow();
  }

  function stop() {
    const closing = socket;
    socket = null;
    docs = new Map();
    subscribed.clear();
    closing?.close();
  }

  return {
    cars: (onTrack?: ImsaLiveCar[]) => alkamelCars(docs, onTrack),
    /** Call repeatedly: connects (or reconnects) while wanted, disconnects when not. */
    want(wanted: boolean) {
      if (!wanted) return socket ? stop() : undefined;
      if (socket && now() - heard < SILENT_FOR) return;
      if (socket) stop();
      heard = now();
      const ws = (socket = open());
      // Events from a socket that has since been dropped are ignored.
      ws.onopen = () => { if (ws === socket) send({ msg: 'connect', version: '1', support: ['1'] }); };
      ws.onmessage = (e) => {
        if (ws !== socket) return;
        heard = now();
        try {
          receive(String(e.data));
        } catch (err) {
          console.warn(`Al Kamel: ${(err as Error).message}`);
        }
      };
      ws.onclose = ws.onerror = () => { if (ws === socket) stop(); };
    },
  };
}

export const alkamel = alkamelClient();
