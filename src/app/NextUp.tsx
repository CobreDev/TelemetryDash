// The dark "next up" panel shown when nothing is on track: what's next, a large countdown, and
// whatever real result there is to show under it.
import { useEffect, useState, type ReactNode } from 'react';
import { trackDate } from '../data/imsa/calendar';

export function useNow(every = 30_000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}

export interface Count { value: string; unit: string }

const count = (n: number, unit: string): Count => ({ value: String(n), unit: n === 1 ? unit : `${unit}s` });

/**
 * How long until a start. `date` is its day at the track ("2027-02-13"); `at` the instant, or
 * null when no time has been published, which counts whole days only. Nothing once it's past.
 */
export function countdown(now: number, date: string, at: number | null, zone = 'America/New_York'): Count | undefined {
  if (at !== null) {
    const ms = at - now;
    if (ms <= 0) return undefined;
    if (ms < 3_600_000) return count(Math.ceil(ms / 60_000), 'minute');
    if (ms < 48 * 3_600_000) return count(Math.floor(ms / 3_600_000), 'hour');
  }
  const day = at === null ? date : trackDate(at, zone);
  const days = Math.round((Date.parse(day) - Date.parse(trackDate(now, zone))) / 86_400_000);
  if (days < 0) return undefined;
  return days === 0 ? { value: 'Today', unit: '' } : count(days, 'day');
}

export function NextUp({ kicker, title, detail, left, to, heading: Heading = 'h2', children }: {
  kicker: ReactNode;
  title: string;
  detail?: ReactNode;
  left?: Count;
  /** What the countdown ends at: "to the race". */
  to?: string;
  heading?: 'h1' | 'h2';
  children?: ReactNode;
}) {
  return <div className="next-up">
    <p className="next-up-kicker">{kicker}</p>
    <div className="next-up-body">
      <div>
        <Heading>{title}</Heading>
        {detail && <p className="next-up-detail">{detail}</p>}
      </div>
      {left && <p className="next-up-count">
        <b>{left.value}</b>
        <span>{[left.unit, to].filter(Boolean).join(' ')}</span>
      </p>}
    </div>
    {children}
  </div>;
}
