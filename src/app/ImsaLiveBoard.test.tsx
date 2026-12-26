import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { toLive, type FeedCar } from '../data/imsa/live';
import { ImsaLiveBoard } from './ImsaLive';

const page = (...B: FeedCar[]) => renderToStaticMarkup(
  <ImsaLiveBoard data={toLive({ S: 'WeatherTech Championship - Race', E: 'T', B }, null, 0)} classFilter="" onOpen={() => {}} />,
);
const car = (PIC: number, extra: FeedCar = {}) => ({ A: PIC, N: `${PIC}`, C: 'GTP', PIC, F: `D${PIC}`, L: 5, ...extra });

describe('IMSA class headings', () => {
  it('names a leader only with a P1 and unbroken class positions', () => {
    expect(page(car(1), car(2))).toContain('Leader <b>#1</b>');
    expect(page(car(2), car(3))).not.toContain('imsa-class-leader');
    expect(page(car(1), car(3))).not.toContain('imsa-class-leader');
  });
});
