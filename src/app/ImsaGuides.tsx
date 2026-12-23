// Spotter guides and car pictures kept on this server (see server/sources/guides.ts).
import { useEffect, useState } from 'react';
import type { ImsaGuide } from '../data/imsa/types';
import { api } from './api';

const base = (guide: ImsaGuide) => `/api/v1/series/weathertech/guides/${guide.id}`;
export const guidePdfUrl = (guide: ImsaGuide) => `${base(guide)}/guide.pdf`;

export function useImsaGuides() {
  const [guides, setGuides] = useState<ImsaGuide[]>([]);
  useEffect(() => {
    let active = true;
    api.imsaGuides().then((list) => { if (active) setGuides(list); }, () => {});
    return () => { active = false; };
  }, []);
  return guides;
}

/** The newest guide for the track named in a live event, if there is one. */
export function guideFor(guides: ImsaGuide[], event: string): ImsaGuide | undefined {
  const name = event.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return guides.filter((g) => name.includes(g.id.replace(/-\d{4}$/, ''))).sort((a, b) => b.id.localeCompare(a.id))[0];
}

export function CarPicture({ guide, number, caption }: { guide: ImsaGuide | undefined; number: string; caption?: boolean }) {
  if (!guide?.cars.includes(number)) return null;
  const image = <img className="imsa-picture" src={`${base(guide)}/cars/${number}.jpg`} alt={`Car ${number} in the ${guide.label} spotter guide`} loading="lazy" />;
  // Liveries change between races, so say which guide a picture came from.
  return caption ? <figure className="imsa-figure">{image}<figcaption className="secondary">From the {guide.label} guide</figcaption></figure> : image;
}

/** A guide that isn't the built-in Daytona list: its pictures, searchable by number. */
export function GuideGrid({ guide, query }: { guide: ImsaGuide; query: string }) {
  // As in the built-in list, "#4" means car 4 only.
  const search = query.trim();
  const exact = search.startsWith('#') ? search.slice(1).trim() : '';
  const cars = guide.cars.filter((n) => (exact ? n === exact : n.startsWith(search.replace('#', '')))).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
  if (!cars.length) return <p role="status">No car pictures match.</p>;
  return <ul className="imsa-entries">{cars.map((number) => <li key={number}><CarPicture guide={guide} number={number} /></li>)}</ul>;
}
