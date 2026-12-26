// What a weak signal needs: late answers dropped, and views that stopped refreshing counted.
import { useSyncExternalStore } from 'react';

/** Answers can arrive out of order: only one asked after the answer in hand may replace it. */
export function newestOnly() {
  let sent = 0;
  let shown = 0;
  return () => {
    const order = ++sent;
    return {
      /** True, and takes the answer's place, unless a later request has answered already. */
      take: () => order > shown && ((shown = order), true),
      /** A failure of a request older than the answer in hand says nothing. */
      matters: () => order > shown,
    };
  };
}

/** Views whose refreshes are failing, each with when its figures were asked for. */
const failing = new Map<object, number>();
const listeners = new Set<() => void>();

export function setFailing(view: object, since: number | null) {
  if ((failing.get(view) ?? null) === since) return;
  if (since === null) failing.delete(view);
  else failing.set(view, since);
  listeners.forEach((l) => l());
}

const oldest = () => (failing.size ? Math.min(...failing.values()) : null);
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** When the oldest figures still on screen after a failed refresh are from; null when all answer. */
export const useBehindSince = () => useSyncExternalStore(subscribe, oldest, oldest);
