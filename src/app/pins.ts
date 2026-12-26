// Pinned cars, remembered in the browser and shared by every view that shows them.
import { useSyncExternalStore } from 'react';
import { load, store } from './storage';

export const IMSA_PINS = 'td.imsa.favorites';
/** Followed drivers, across series (ids from the drivers API). */
export const DRIVER_PINS = 'td.drivers';
/** Car numbers are per series: Cup's 5 isn't the Trucks' 5. */
export const nascarPins = (seriesId: string) => `td.nascar.pins.${seriesId}`;

const cache = new Map<string, string[]>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

export function loadPins(key: string): string[] {
  let pins = cache.get(key);
  if (!pins) {
    try {
      const saved: unknown = JSON.parse(load(key) ?? '[]');
      pins = Array.isArray(saved) ? saved.filter((n): n is string => typeof n === 'string') : [];
    } catch {
      pins = [];
    }
    cache.set(key, pins);
  }
  return pins;
}

function subscribe(listener: () => void) {
  // Another tab of this browser pinned something.
  const other = () => { cache.clear(); changed(); };
  listeners.add(listener);
  addEventListener('storage', other);
  return () => { listeners.delete(listener); removeEventListener('storage', other); };
}

export function usePins(key: string) {
  const pins = useSyncExternalStore(subscribe, () => loadPins(key), () => loadPins(key));
  const toggle = (number: string) => {
    const next = pins.includes(number) ? pins.filter((n) => n !== number) : [...pins, number];
    cache.set(key, next);
    store(key, JSON.stringify(next));
    changed();
  };
  return [pins, toggle] as const;
}
