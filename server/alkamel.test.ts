// Made-up messages in the shape Al Kamel's page receives.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ImsaLiveCar } from '../src/data/imsa/types';
import { app } from './app';
import { config } from './config';
import { alkamelClient, lapMs, withAlKamel } from './sources/alkamel';

const car = (number: string, extra: Partial<ImsaLiveCar> = {}) => ({ number, classId: 'GTP', lastLap: '1:38.661', ...extra }) as ImsaLiveCar;

function fakeSocket() {
  const sent: { msg: string; name?: string; params?: unknown[] }[] = [];
  const socket = {
    onopen: null as never, onmessage: null as ((e: { data: string }) => void) | null, onclose: null as never, onerror: null as never,
    send: (text: string) => void sent.push(JSON.parse(text)),
    close: () => {},
  };
  const say = (message: object) => socket.onmessage!({ data: JSON.stringify(message) });
  const add = (collection: string, id: string, fields: object) => say({ msg: 'added', collection, id, fields });
  return { socket, sent, say, add };
}

describe('Al Kamel', () => {
  it('follows the running session and merges only what matches', () => {
    const { socket, sent, say, add } = fakeSocket();
    const client = alkamelClient(() => socket as never);
    client.want(true);
    say({ msg: 'connected' });
    const old = { $type: 'oid', $value: 'old' };
    const now = { $type: 'oid', $value: 'now' };
    add('feeds', 'f', { sessions: [old, now] });
    add('session_status', '1', { session: old, status: { startTime: 1, isClosed: true } });
    add('session_status', '2', { session: now, status: { startTime: 1, isClosed: false } });
    expect(sent.filter((m) => m.name === 'standings').map((m) => m.params)).toEqual([[now]]);

    add('session_entry', 'e', { session: now, entry: { '023': { team: 'Team A', class: 'GTP' }, '4': { team: 'Team B', class: 'GTD' } } });
    const row = (number: string, ms: number) => ({ data: `1;${number};CLASSIFIED;1`, lastLapTime: ms, lastSectors: '1;24285;false;false;2;45848;false;false;3;28528;false;false;' });
    add('standings', 's', { session: now, standings: { standings: { 1: row('023', 98661), 2: row('6', 99000) } } });
    say({ msg: 'ping' });
    expect(sent.at(-1)).toEqual({ msg: 'pong' });

    const [same, otherClass, otherLap] = withAlKamel([car('023'), car('4'), car('6')], client.cars());
    expect(same).toMatchObject({ team: 'Team A', sectors: ['24.285', '45.848', '28.528'] });
    expect(otherClass!.team).toBeUndefined(); // same number, different class: not the same entry
    expect(otherLap!.sectors).toBeUndefined();

    client.want(false);
    expect(client.cars().size).toBe(0);
  });

  it('stays with a session through a red flag and the finish, and picks the one on track', () => {
    const { socket, say, add } = fakeSocket();
    let clock = 0;
    let connections = 0;
    const client = alkamelClient(() => (connections++, socket as never), () => clock);
    client.want(true);
    say({ msg: 'connected' });
    const test = { $value: 'test' };
    const race = { $value: 'race' };
    add('session_status', '1', { session: test, status: { startTime: 1 } });
    add('session_status', '2', { session: race, status: { startTime: 1, isSessionRunning: false, isFinished: true, isClosed: false } });
    add('session_entry', 'a', { session: test, entry: { '7': { team: 'Wrong', class: 'GTD' } } });
    add('session_entry', 'b', { session: race, entry: { '7': { team: 'Right', class: 'GTP' } } });
    expect(client.cars([car('7')]).get('7')?.team).toBe('Right');

    clock = 60_000;
    client.want(true);
    expect(connections).toBe(1);
    clock = 200_000; // nothing heard, not even a ping: reconnect
    client.want(true);
    expect(connections).toBe(2);
  });

  it('reads IMSA lap times', () => {
    expect(lapMs('1:38.661')).toBe(98661);
    expect(lapMs('28.528')).toBe(28528);
    expect(lapMs('2 laps')).toBeNull();
    expect(lapMs(null)).toBeNull();
  });
});

describe('spotter guide folders', () => {
  const realDir = config.dataDir;
  let dir = '';
  afterEach(async () => { config.dataDir = realDir; await rm(dir, { recursive: true, force: true }); });

  it('lists what is on the server and serves only guide files', async () => {
    dir = config.dataDir = await mkdtemp(join(tmpdir(), 'td-guides-'));
    const get = (path: string) => app.request(`/api/v1/series/weathertech/guides${path}`);
    expect(await (await get('')).json()).toEqual([]);

    const guide = join(dir, 'imsa', 'guides', 'sebring-2027');
    await mkdir(join(guide, 'cars'), { recursive: true });
    await writeFile(join(guide, 'cars', '023.jpg'), 'jpg');
    await writeFile(join(dir, 'secret.jpg'), 'no');
    expect(await (await get('')).json()).toEqual([{ id: 'sebring-2027', label: 'sebring-2027', cars: ['023'], pdf: false, revision: expect.any(String) }]);
    expect((await get('/sebring-2027/cars/023.jpg')).headers.get('content-type')).toBe('image/jpeg');
    for (const path of ['/sebring-2027/guide.pdf', '/sebring-2027/cars/..%2F..%2F..%2F..%2Fsecret.jpg', '/%2E%2E/cars/023.jpg'])
      expect((await get(path)).status).toBe(404);
  });
});
