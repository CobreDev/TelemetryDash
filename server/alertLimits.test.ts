import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from './config';
import { alertRoutes } from './routes/alerts';

describe('alert request limits', () => {
  const real = config.dataDir;
  let dir = '';
  let posts = 0;
  let api = new Hono();
  beforeEach(async () => {
    config.dataDir = dir = await mkdtemp(join(tmpdir(), 'limits-'));
    posts = 0;
    api = new Hono();
    alertRoutes(api);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.stubGlobal('fetch', async () => { posts++; return new Response('{}'); });
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    config.dataDir = real;
    await rm(dir, { recursive: true, force: true });
  });

  const test = () => api.request('/alerts/test', { method: 'POST', headers: { 'Content-Type': 'application/json' } });

  it('sends one test every ten seconds at most', async () => {
    expect((await test()).status).toBe(200);
    const again = await test();
    expect(again.status).toBe(429);
    expect(await again.json()).toHaveProperty('error');
    vi.advanceTimersByTime(10_000);
    expect((await test()).status).toBe(200);
    expect(posts).toBe(2);
  });

  it('sends twenty tests a day at most', async () => {
    for (let i = 0; i < 20; i++) {
      expect((await test()).status).toBe(200);
      vi.advanceTimersByTime(10_000);
    }
    expect((await test()).status).toBe(429);
    vi.advanceTimersByTime(24 * 3600_000);
    expect((await test()).status).toBe(200);
  });

  it('refuses oversized settings', async () => {
    const body = JSON.stringify({ enabled: true, junk: 'x'.repeat(20_000) });
    const sized = await api.request('/alerts', { method: 'PUT', body, headers: { 'Content-Length': String(body.length) } });
    expect(sized.status).toBe(413);
    // Without a stated length it is cut off while being read.
    expect((await api.request('/alerts', { method: 'PUT', body })).ok).toBe(false);
    expect((await (await api.request('/alerts')).json()).enabled).toBe(false);
  });
});
