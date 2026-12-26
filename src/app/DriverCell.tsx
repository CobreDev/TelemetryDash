import { CarNumber } from './CarNumber';

interface Who {
  carNumber: string;
  carBadge: string;
  firstName?: string;
  lastName: string;
}

/** Car badge + name cells shared by the data tabs. */
export function CarCell({ who }: { who: Who }) {
  return (
    <td className="car">
      <CarNumber number={who.carNumber} badge={who.carBadge} />
    </td>
  );
}

/** A driver on two lines, the first name small over the last; `children` follows the first name. */
export function DriverName({ first, last, markers, children }: { first?: string; last: string; markers?: string[]; children?: React.ReactNode }) {
  return (
    <>
      {(first || children) && <><span className="tower-sub">{first}{children}</span>{' '}</>}
      <span className="tower-last">
        {last}
        {!!markers?.length && <span className="dash-marker"> {markers.join(' ')}</span>}
      </span>
    </>
  );
}

export function NameCell({ who, short = false }: { who: Who; short?: boolean }) {
  return (
    <td className="left tower-name">
      <DriverName first={short ? undefined : who.firstName} last={who.lastName} />
    </td>
  );
}

/** How far behind, as a share of the biggest gap shown: longer is further back. */
export function GapBar({ gap, max }: { gap: number; max: number }) {
  return (
    <span className="gap-bar" aria-hidden>
      <i style={{ width: max > 0 ? `${(Math.max(0, gap) / max) * 100}%` : 0 }} />
    </span>
  );
}

export const rowClass = (r: { highlight?: boolean }) => (r.highlight ? 'is-highlight' : undefined);

/** The leader's points and how far the last car is behind, which scale the gap bars. */
export function pointsSpread(points: number[]) {
  const lead = Math.max(...points);
  return { lead, trail: lead - Math.min(...points) };
}
