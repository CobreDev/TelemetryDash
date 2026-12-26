import { existsSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { startAlerts } from './alerts';
import { app } from './app';
import { config } from './config';
import { dataDirProblem } from './dataDir';
import { startImsaCollector } from './sources/imsaLive';
import { startLiveCollector } from './sources/nascarLive';
import { serveWeb } from './web';

if (existsSync(config.staticDir)) await serveWeb(app, config.staticDir);

const unwritable = await dataDirProblem();
if (unwritable) console.error(`${unwritable}: some or all of it won't be saved. Check the folder's owner and free space.`);

void startLiveCollector();
void startImsaCollector();
startAlerts();

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`TelemetryDash listening on :${info.port}`);
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => process.exit(0));
