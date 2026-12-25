// The built web UI, served beside the API.
import { readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Hono } from 'hono';
import { compress } from 'hono/compress';

/** Vite names these after their contents, so a given name never changes. */
const HASHED = /^\/assets\/.+\.[a-z0-9]+$/i;

export async function serveWeb(app: Hono, staticDir: string) {
  app.use('*', async (c, next) => {
    await next();
    if (!c.res.ok) return;
    if (HASHED.test(c.req.path)) c.header('Cache-Control', 'public, max-age=31536000, immutable');
    // The page names the current assets, so it's checked every time.
    else if (c.res.headers.get('Content-Type')?.startsWith('text/html')) c.header('Cache-Control', 'no-cache');
    c.header('Vary', 'Accept-Encoding', { append: true });
  });
  const gzip = compress();
  // A range counts bytes of the file as it is, so part of one is never compressed.
  app.use('*', (c, next) => (c.req.header('Range') ? next() : gzip(c, next)));
  // serveStatic resolves `root` against the working directory and mishandles absolute paths
  // (every file then falls through to the HTML shell), so always hand it a relative one.
  app.use('/*', serveStatic({ root: relative(process.cwd(), staticDir) || '.' }));
  // SPA fallback: any non-API page path loads the app shell. A missing file (a path with an
  // extension, like a font) is a 404, not the shell: browsers reject HTML served as a font.
  const shell = await readFile(join(staticDir, 'index.html'), 'utf8');
  app.get('*', (c) => (/\.[a-z0-9]+$/i.test(c.req.path) ? c.notFound() : c.html(shell)));
}
