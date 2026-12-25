import { useEffect, useRef, useState } from 'react';

/** How long a row stays marked after its position changes. */
const SHOWN_MS = 2_000;

/**
 * The rows whose position just changed, to highlight briefly. `scope` names what's being
 * compared (series, session, order): a new scope starts over, so switching views marks nothing.
 */
export function usePositionChanges(rows: (readonly [key: string, position: number | null])[], scope: string) {
  const [moved, setMoved] = useState<ReadonlySet<string>>(new Set());
  const last = useRef<{ scope: string; positions: Map<string, number | null> }>();
  const signature = rows.map(([key, position]) => `${key}:${position}`).join();

  useEffect(() => {
    const before = last.current;
    last.current = { scope, positions: new Map(rows) };
    if (before?.scope !== scope) return;
    const changed = rows.filter(([key, position]) => {
      const was = before.positions.get(key);
      return position !== null && was != null && was !== position;
    });
    if (changed.length) setMoved(new Set(changed.map(([key]) => key)));
    // `signature` stands for `rows`, which is a new array every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, scope]);

  useEffect(() => {
    if (!moved.size) return;
    const timer = setTimeout(() => setMoved(new Set()), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [moved]);

  return moved;
}
