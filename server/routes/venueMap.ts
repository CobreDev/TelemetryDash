import type { Hono } from 'hono';
import { sendFile } from '../sendFile';
import { listMaps, openMap } from '../sources/venueMaps';

export function venueMapRoutes(api: Hono) {
  api.get('/series/weathertech/maps', async (c) => c.json(await listMaps()));
  api.get('/series/weathertech/maps/:id/:file', async (c) => {
    const pdf = await openMap(c.req.param('id'), c.req.param('file').replace(/\.pdf$/, ''));
    return pdf ? sendFile(c, pdf, 'application/pdf') : c.json({ error: 'no map' }, 404);
  });
}
