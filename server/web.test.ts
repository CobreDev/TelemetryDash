import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serveWeb } from './web';

const script = 'export const x = 1;\n'.repeat(500);
let dir: string;
const app = new Hono();
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'td-web-'));
  await mkdir(join(dir, 'assets'));
  await writeFile(join(dir, 'assets', 'index-abc123.js'), script);
  await writeFile(join(dir, 'index.html'), '<!doctype html><title>shell</title>');
  await writeFile(join(dir, 'icon.svg'), '<svg/>');
  await serveWeb(app, dir);
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe('web files', () => {
  it('compresses scripts and lets hashed assets be cached for good', async () => {
    const res = await app.request('/assets/index-abc123.js', { headers: { 'Accept-Encoding': 'gzip' } });
    expect(res.headers.get('content-encoding')).toBe('gzip');
    expect(res.headers.get('content-type')).toContain('javascript');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(res.headers.get('vary')).toContain('Accept-Encoding');
    expect(gunzipSync(Buffer.from(await res.arrayBuffer())).toString()).toBe(script);

    const plain = await app.request('/assets/index-abc123.js');
    expect(plain.headers.get('content-encoding')).toBeNull();
    expect(await plain.text()).toBe(script);
  });

  it('has browsers check the page each time', async () => {
    for (const path of ['/', '/index.html', '/drivers', '/assets/gone']) {
      const res = await app.request(path);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control'), path).toBe('no-cache');
    }
  });

  it('does not cache a missing asset, or compress part of a file', async () => {
    const missing = await app.request('/assets/index-old.js');
    expect(missing.status).toBe(404);
    expect(missing.headers.get('cache-control') ?? '').not.toContain('immutable');
    const part = await app.request('/assets/index-abc123.js', { headers: { 'Accept-Encoding': 'gzip', Range: 'bytes=0-1999' } });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-encoding')).toBeNull();
    expect((await part.text()).length).toBe(2000);
  });
});
