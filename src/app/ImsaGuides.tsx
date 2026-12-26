import { useEffect, useState } from 'react';
import { archiveId, calendar, normalizeImsaText, trackDate } from '../data/imsa/calendar';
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

function guideEvent(guide: ImsaGuide) {
  return calendar.find(({ id }) => id === (guide.eventId ?? guide.id));
}

function raceDate(guide: ImsaGuide) {
  if (guide.raceDate) return guide.raceDate;
  if ((guide.eventId ?? guide.id) === archiveId) return '2026-01-25';
  const event = guideEvent(guide);
  if (event?.sessions && !event.sessions.some(({ race }) => race)) return undefined;
  return event?.ends;
}

export function latestRaceGuideId(guides: ImsaGuide[], now: number) {
  return guides.flatMap((guide) => {
    const date = raceDate(guide);
    if (!date || !guide.cars.length) return [];
    const event = guideEvent(guide);
    return date < trackDate(now, event?.zone ?? 'America/New_York') ? [{ id: event?.id ?? guide.id, date }] : [];
  }).sort((a, b) => b.date.localeCompare(a.date))[0]?.id;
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
  )).sort((a, b) => pictureDate(b).localeCompare(pictureDate(a)))[0];
}

const pictureDate = (guide: ImsaGuide) => raceDate(guide) ?? guide.id.match(/\d{4}$/)?.[0] ?? '';

export function CarPicture({ guide, number, caption }: { guide?: ImsaGuide; number: string; caption?: boolean }) {
  if (!guide?.cars.includes(number)) return null;
  const image = <img className="imsa-picture" src={`${base(guide)}/cars/${number}.jpg`} alt={`Car ${number} in the ${guide.label} spotter guide`} loading="lazy" />;
  return caption ? <figure className="imsa-figure">{image}<figcaption className="secondary">From the {guide.label} guide</figcaption></figure> : image;
}
