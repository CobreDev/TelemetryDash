import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ScannerList } from '../src/data/scanner';
import { app } from './app';
import { config } from './config';

const before = config.dataDir;
let dir: string;
beforeEach(async () => { dir = config.dataDir = await mkdtemp(join(tmpdir(), 'scanner-')); });
afterEach(async () => { config.dataDir = before; await rm(dir, { recursive: true }); });

const channel = (index: number, tag = 'Test') => ({ index, frequency: '460.1', modulation: 'NFM', tag, delay: 0, lockout: false, priority: false, tone: null });
const send = (method: string, path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) =>
  app.request(`/api/v1/scanner${path}`, { method, headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
const put = (revision: number, channels: unknown) => send('PUT', '', { revision, channels });
const list = async () => await (await app.request('/api/v1/scanner')).json() as ScannerList;

describe('the scanner list', () => {
  it('starts empty, then keeps what was saved', async () => {
    expect(await list()).toEqual({ updatedAt: null, revision: 0, channels: [], removedSinceExport: [] });
    const res = await put(0, [channel(51, '#04 Made Up'), { ...channel(1), car: 'ignored' }]);
    expect(res.status).toBe(200);
    const saved = await res.json() as ScannerList;
    expect(saved).toMatchObject({ revision: 1, channels: [{ index: 1, frequency: '460.1000', car: null }, { index: 51, car: '04' }] });
    expect(new Date(saved.updatedAt!).toISOString()).toBe(saved.updatedAt);
    expect(await list()).toEqual(saved);
  });

  it('refuses a save made from an older list, also when two arrive at once', async () => {
    const both = await Promise.all([put(0, [channel(1, 'A')]), put(0, [channel(1, 'B')])]);
    expect(both.map((res) => res.status)).toEqual([200, 409]);
    expect(await both[1]!.json()).toMatchObject({ code: 'stale' });
    expect((await list()).channels).toMatchObject([{ tag: 'A' }]);
  });

  it('refuses channels the radio would not take and saves none of them', async () => {
    const res = await put(0, [channel(1), { ...channel(2), frequency: '90.5' }]);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ problems: [{ index: 2, message: expect.stringContaining('MHz') }] });
    expect((await list()).revision).toBe(0);
    for (const body of ['no', '[]', '{}', '{"revision":0}', '{"revision":0,"channels":{}}']) expect((await send('PUT', '', body)).status).toBe(400);
  });

  it('exports the file and remembers what may still be in the radio', async () => {
    expect((await send('POST', '/export', { revision: 0 })).status).toBe(400);
    await put(0, [channel(1), channel(2, 'Old'), channel(3)]);
    await put(1, [channel(1), channel(2, 'Old')]);
    // 3 never left here, so there's nothing to erase.
    expect((await list()).removedSinceExport).toEqual([]);

    const res = await send('POST', '/export', { revision: 2 });
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(await res.text()).toBe('Index,Frequency,Modulation,Alpha Tag,Delay,Lockout,Priority,CTCSS/DCS,Bank\r\n1,460.1000,NFM,Test,0,false,false,,1\r\n2,460.1000,NFM,Old,0,false,false,,1\r\n');
    await put(2, [channel(1)]);
    const gone = [{ index: 2, tag: 'Old' }];
    expect((await list()).removedSinceExport).toEqual(gone);
    // Importing the next file wouldn't erase it from the radio either.
    expect((await send('POST', '/export', { revision: 3 })).status).toBe(200);
    expect((await list()).removedSinceExport).toEqual(gone);
    expect((await send('POST', '/export', { revision: 1 })).status).toBe(409);

    // Channel 1 is still on the list, so it stays remembered.
    expect((await (await send('POST', '/cleared', { channels: [1, 2] })).json()).removedSinceExport).toEqual([]);
    await put(3, []);
    expect((await list()).removedSinceExport).toEqual([{ index: 1, tag: 'Test' }]);
  });

  it('is closed to other websites', async () => {
    const other = { Origin: 'https://example.com' };
    expect((await app.request('/api/v1/scanner', { headers: other })).headers.get('access-control-allow-origin')).toBeNull();
    const ask = await app.request('/api/v1/scanner', { method: 'OPTIONS', headers: { ...other, 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'content-type' } });
    expect(ask.headers.get('access-control-allow-origin')).toBeNull();
    expect((await app.request('/api/v1/series', { headers: other })).headers.get('access-control-allow-origin')).toBe('*');
    // What a page can send without asking first.
    for (const type of ['text/plain', 'text/plain; application/json', 'application/x-www-form-urlencoded']) {
      expect((await send('PUT', '', { revision: 0, channels: [channel(1)] }, { 'Content-Type': type })).status).toBe(415);
      expect((await send('POST', '/export', { revision: 0 }, { 'Content-Type': type })).status).toBe(415);
      expect((await send('POST', '/cleared', { channels: [1] }, { 'Content-Type': type })).status).toBe(415);
    }
    expect((await list()).revision).toBe(0);
  });

  it('refuses a huge request', async () => {
    expect((await send('PUT', '', `{"revision":0,"channels":["${'x'.repeat(600_000)}"]}`)).status).toBe(413);
  });

  it('never saves over a list it could not read', async () => {
    await put(0, [channel(1)]);
    const path = join(dir, 'scanner', 'list.json');
    await writeFile(path, '{"revision":');
    expect((await app.request('/api/v1/scanner')).status).toBe(500);
    expect((await put(0, [])).status).toBe(500);
    expect(await readFile(path, 'utf8')).toBe('{"revision":');
  });
});
