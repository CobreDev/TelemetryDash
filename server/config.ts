// All runtime settings come from env vars so the Unraid template can set them.
export const config = {
  port: Number(process.env.PORT ?? 8080),
  attributionHandle: process.env.ATTRIBUTION_HANDLE ?? '@yourhandle',
  /** Built web UI. Absent in dev, where Vite serves the UI and proxies /api here. */
  staticDir: process.env.STATIC_DIR ?? 'dist/client',
  /** Where IMSA's leaderboard files live; overridden to test against made-up data. */
  imsaFeedUrl: process.env.IMSA_FEED_URL ?? 'https://dcqsrdkhg933g.cloudfront.net/',
  /** Team names and sector times from Al Kamel, for personal use. Off unless asked for. */
  alkamelTiming: process.env.ALKAMEL_TIMING === '1',
  /** Where alerts are published for the ntfy app; overridden to test without sending. */
  ntfyUrl: process.env.NTFY_URL ?? 'https://ntfy.sh/',
  /** Persistent state: recordings, saved feeds, guides, maps and alert settings (the Unraid appdata mount). */
  dataDir: process.env.DATA_DIR ?? './data',
};
