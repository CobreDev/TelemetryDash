import { useEffect, useState } from 'react';
import { normalizeImsaText } from '../data/imsa/calendar';
import type { ImsaEntry, ImsaGuide } from '../data/imsa/types';
import { api } from './api';

const base = (guide: ImsaGuide) => `/api/v1/series/weathertech/guides/${guide.id}`;
export const guideLink = (guide?: ImsaGuide) => guide?.pdf ? `${base(guide)}/guide.pdf` : guide?.sourceUrl;

export function useImsaGuides() {
  const [guides, setGuides] = useState<ImsaGuide[]>([]);
  useEffect(() => {
    let active = true;
    api.imsaGuides().then((list) => { if (active) setGuides(list); }, () => {});
    return () => { active = false; };
  }, []);
  return guides;
}

export function guideFor(guides: ImsaGuide[], id?: string) {
  return id ? guides.find((guide) => (guide.eventId ?? guide.id) === id) : undefined;
}

export function pictureGuide(
  guides: ImsaGuide[], current: ImsaGuide | undefined, number: string, entry?: Pick<ImsaEntry, 'team' | 'vehicle'>,
) {
  if (current?.cars.includes(number)) return current;
  if (!entry?.team || !entry.vehicle) return undefined;
  const { team, vehicle } = entry;
  // Require both identities for a picture from a different event. Car numbers are reused.
  return guides.filter((guide) => guide !== current && guide.cars.includes(number) && guide.entries?.some((car) =>
    car.number === number && normalizeImsaText(car.team) === normalizeImsaText(team)
    && normalizeImsaText(car.vehicle) === normalizeImsaText(vehicle),
  )).sort((a, b) => (b.id.match(/\d{4}$/)?.[0] ?? '').localeCompare(a.id.match(/\d{4}$/)?.[0] ?? ''))[0];
}

export function CarPicture({ guide, number, caption }: { guide?: ImsaGuide; number: string; caption?: boolean }) {
  if (!guide?.cars.includes(number)) return null;
  const image = <img className="imsa-picture" src={`${base(guide)}/cars/${number}.jpg`} alt={`Car ${number} in the ${guide.label} spotter guide`} loading="lazy" />;
  return caption ? <figure className="imsa-figure">{image}<figcaption className="secondary">From the {guide.label} guide</figcaption></figure> : image;
}
