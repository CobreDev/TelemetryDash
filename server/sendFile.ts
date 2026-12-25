// A file from disk, streamed, with the byte ranges a phone needs to resume a large download.
import type { FileHandle } from 'node:fs/promises';
import { Readable } from 'node:stream';
import type { Context } from 'hono';

/** The part asked for: null for the whole file (also for anything unreadable), 'none' past the end. */
function byteRange(header: string | undefined, size: number): { start: number; end: number } | 'none' | null {
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(header ?? '') ?? [];
  if (!from && !to) return null;
  // "-500" is the last 500 bytes.
  if (!from) return Number(to) && size ? { start: Math.max(0, size - Number(to)), end: size - 1 } : 'none';
  const start = Number(from);
  if (to && Number(to) < start) return null;
  if (start >= size) return 'none';
  return { start, end: to ? Math.min(Number(to), size - 1) : size - 1 };
}

/** Sends an open file, and closes it. */
export async function sendFile(c: Context, file: FileHandle, type: string) {
  let streaming = false;
  try {
    const { size, mtime, mtimeMs } = await file.stat();
    const etag = `"${size.toString(16)}-${Math.floor(mtimeMs).toString(16)}"`;
    const modified = mtime.toUTCString();
    const headers: Record<string, string> = { 'Content-Type': type, 'Accept-Ranges': 'bytes', ETag: etag, 'Last-Modified': modified };
    // If-Range: a part of a file that has since changed would be useless, so send it all.
    const since = c.req.header('If-Range');
    const range = !since || since === etag || since === modified ? byteRange(c.req.header('Range'), size) : null;
    if (range === 'none') return c.body(null, 416, { ...headers, 'Content-Range': `bytes */${size}` });
    const { start, end } = range ?? { start: 0, end: size - 1 };
    headers['Content-Length'] = String(end - start + 1);
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    const status = range ? 206 : 200;
    if (c.req.method === 'HEAD' || !size) return c.body(null, status, headers);
    streaming = true;
    return c.body(Readable.toWeb(file.createReadStream({ start, end })) as ReadableStream, status, headers);
  } finally {
    // The stream closes the file itself once it's read or dropped.
    if (!streaming) await file.close();
  }
}
