import type { VenueMap } from '../data/imsa/types';
import { api } from './api';
import { useOnce } from './useOnce';

/** "road-atlanta" as "Road atlanta": the names come from the files. */
const title = (name: string) => name.charAt(0).toUpperCase() + name.slice(1).replace(/-/g, ' ');
const load = () => api.venueMaps();

/** The maps kept on this server. Each says its own year, which may not be the race's. */
export function VenueMaps() {
  const { data } = useOnce(load, '');
  return data?.length ? <VenueMapList maps={data} /> : null;
}

export function VenueMapList({ maps }: { maps: VenueMap[] }) {
  return <section className="imsa-schedule" aria-label="Venue maps">
    <h2>Venue maps</h2>
    {maps.map(({ id, track, year, files }) => <div key={id} className="imsa-past-row">
      <span><strong>{title(track)}</strong><small className="secondary">{year} map</small></span>
      <div className="imsa-links">
        {files.map((file) => <a key={file} href={`/api/v1/series/weathertech/maps/${id}/${file}.pdf`} target="_blank" rel="noreferrer">{title(file)} PDF</a>)}
      </div>
    </div>)}
  </section>;
}
