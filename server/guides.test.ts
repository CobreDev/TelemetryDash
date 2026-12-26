import { chmod, mkdir, mkdtemp, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from './app';
import { config } from './config';

const pdf = Buffer.from('%PDF-1.7 ' + 'x'.repeat(5000) + ' %%EOF');
let dir: string;
const realDir = config.dataDir;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'td-guides-'));
  config.dataDir = dir;
  await mkdir(join(dir, 'imsa', 'guides', 'test-2027'), { recursive: true });
  await writeFile(join(dir, 'imsa', 'guides', 'test-2027', 'guide.pdf'), pdf);
  await mkdir(join(dir, 'imsa', 'guides', 'test-2027', 'cars'));
  await writeFile(join(dir, 'imsa', 'guides', 'test-2027', 'cars', '5.jpg'), 'old art');
});
afterAll(async () => { config.dataDir = realDir; await rm(dir, { recursive: true, force: true }); });

const url = '/api/v1/series/weathertech/guides/test-2027/guide.pdf';

describe('a half-copied guide', () => {
  it('is not listed, so a phone keeps the copy it has', async () => {
    const half = join(dir, 'imsa', 'guides', 'half-2027');
    await mkdir(half);
    await writeFile(join(half, 'guide.pdf'), pdf.subarray(0, 2000));
    const guides = await (await app.request('/api/v1/series/weathertech/guides')).json() as { id: string }[];
    await rm(half, { recursive: true });
    expect(guides.map((g) => g.id)).toEqual(['test-2027']);
  });
});
const get = (headers: Record<string, string> = {}, method = 'GET') => app.request(url, { method, headers });
const bytes = async (res: Response) => Buffer.from(await res.arrayBuffer());

describe('guide PDF', () => {
  it('sends the whole file, saying it can be resumed', async () => {
    const res = await get({ 'Accept-Encoding': 'gzip' });
    expect(res.status).toBe(200);
    expect(Object.fromEntries(res.headers)).toMatchObject({ 'content-type': 'application/pdf', 'content-length': String(pdf.length), 'accept-ranges': 'bytes' });
    expect(res.headers.get('etag')).toBeTruthy();
    expect(res.headers.get('last-modified')).toBeTruthy();
    expect(await bytes(res)).toEqual(pdf);
  });

  it('answers HEAD without a body', async () => {
    const res = await get({}, 'HEAD');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-length')).toBe(String(pdf.length));
    expect((await bytes(res)).length).toBe(0);
  });

  it('sends the part asked for', async () => {
    for (const [range, start, end] of [['bytes=10-19', 10, 19], ['bytes=4000-', 4000, pdf.length - 1], ['bytes=-100', pdf.length - 100, pdf.length - 1], ['bytes=5000-999999', 5000, pdf.length - 1]] as const) {
      const res = await get({ Range: range });
      expect(res.status, range).toBe(206);
      expect(res.headers.get('content-range')).toBe(`bytes ${start}-${end}/${pdf.length}`);
      expect(res.headers.get('content-length')).toBe(String(end - start + 1));
      expect(await bytes(res)).toEqual(pdf.subarray(start, end + 1));
    }
  });

  it('refuses a range past the end and ignores ones it cannot read', async () => {
    const past = await get({ Range: `bytes=${pdf.length}-` });
    expect(past.status).toBe(416);
    expect(past.headers.get('content-range')).toBe(`bytes */${pdf.length}`);
    for (const range of ['bytes=20-10', 'bytes=0-1,5-6', 'items=0-1', 'bytes=-']) expect((await get({ Range: range })).status, range).toBe(200);
  });

  it('resumes only the same file (If-Range)', async () => {
    const first = await get({}, 'HEAD');
    expect((await get({ Range: 'bytes=10-', 'If-Range': first.headers.get('etag')! })).status).toBe(206);
    // A replaced file can keep its date.
    expect((await get({ Range: 'bytes=10-', 'If-Range': first.headers.get('last-modified')! })).status).toBe(200);
    const changed = await get({ Range: 'bytes=10-', 'If-Range': '"other"' });
    expect(changed.status).toBe(200);
    expect(await bytes(changed)).toEqual(pdf);
  });

  it('answers 304 only while the file is the one the caller has', async () => {
    const car = '/api/v1/series/weathertech/guides/test-2027/cars/5.jpg';
    const file = join(dir, 'imsa', 'guides', 'test-2027', 'cars', '5.jpg');
    const first = await app.request(car);
    const tag = first.headers.get('etag')!;
    expect(await first.text()).toBe('old art');
    const same = await app.request(car, { headers: { 'If-None-Match': tag } });
    expect(same.status).toBe(304);
    expect((await bytes(same)).length).toBe(0);
    // The same size and date, as a copy that preserves times would leave it.
    const { atime, mtime } = await stat(file);
    await new Promise((done) => setTimeout(done, 20));
    await writeFile(file, 'new art');
    await utimes(file, atime, mtime);
    const changed = await app.request(car, { headers: { 'If-None-Match': tag } });
    expect(changed.status).toBe(200);
    expect(await changed.text()).toBe('new art');
    // A date alone never earns a 304.
    expect((await app.request(car, { headers: { 'If-Modified-Since': new Date().toUTCString() } })).status).toBe(200);
  });

  it('404s a guide that is not there', async () => {
    expect((await app.request('/api/v1/series/weathertech/guides/none/guide.pdf')).status).toBe(404);
  });
});

describe('guide list', () => {
  const list = async () => (await (await app.request('/api/v1/series/weathertech/guides')).json()) as { id: string; cars: string[]; pdf: boolean; revision?: string }[];
  const found = async (id: string) => (await list()).find((guide) => guide.id === id);
  const make = async (id: string, files: Record<string, string>) => {
    await mkdir(join(dir, 'imsa', 'guides', id, 'cars'), { recursive: true });
    for (const [name, body] of Object.entries(files)) await writeFile(join(dir, 'imsa', 'guides', id, name), body);
  };

  it('changes its revision with any file', async () => {
    await make('rev-2027', { 'guide.pdf': '%PDF-a %%EOF', 'cars/5.jpg': 'art' });
    const first = (await found('rev-2027'))?.revision;
    expect(first).toBeTruthy();
    expect((await found('rev-2027'))?.revision).toBe(first);
    await writeFile(join(dir, 'imsa', 'guides', 'rev-2027', 'cars', '5.jpg'), 'new art');
    expect((await found('rev-2027'))?.revision).not.toBe(first);
  });

  it('leaves out a guide with nothing in it', async () => {
    await make('empty-2027', { 'guide.json': '{"label":"Empty"}' });
    expect(await found('empty-2027')).toBeUndefined();
  });

  it('leaves out a guide with a file it cannot use', async () => {
    await make('blank-2027', { 'guide.pdf': '%PDF-a %%EOF', 'cars/5.jpg': '' });
    await make('torn-2027', { 'guide.pdf': '%PDF-a %%EOF', 'guide.json': '{"label":' });
    expect(await found('blank-2027')).toBeUndefined();
    expect(await found('torn-2027')).toBeUndefined();
  });

  // Root reads everything whatever the mode says.
  it.skipIf(process.getuid?.() === 0)('leaves out a guide it is not allowed to read', async () => {
    for (const [id, locked] of [['dir-2027', 'cars'], ['pdf-2027', 'guide.pdf']] as const) {
      await make(id, { 'guide.pdf': '%PDF-a %%EOF', 'cars/5.jpg': 'art' });
      const path = join(dir, 'imsa', 'guides', id, locked);
      await chmod(path, 0o000);
      try {
        expect(await found(id), id).toBeUndefined();
      } finally {
        await chmod(path, 0o755);
      }
    }
  });
});
