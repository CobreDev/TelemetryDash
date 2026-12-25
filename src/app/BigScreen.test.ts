import { describe, expect, it } from 'vitest';
import { carsToShow, stageFor, surname } from './BigScreen';
import { bigInUrl } from './useBigScreen';

describe('big screen', () => {
  it('scales the stage to fill the screen exactly, without shrinking it below its minimum', () => {
    for (const [w, h] of [[1920, 1080], [3840, 2160], [1180, 820], [2560, 1080]] as const) {
      const stage = stageFor(w, h);
      expect(stage.width * stage.scale).toBeCloseTo(w);
      expect(stage.height * stage.scale).toBeCloseTo(h);
      expect(stage.width).toBeGreaterThanOrEqual(1179.9);
      expect(stage.height).toBeGreaterThanOrEqual(659.9);
    }
  });

  it('keeps a pinned car on screen when it runs below the cut', () => {
    const cars = [1, 2, 3, 4, 5, 6];
    expect(carsToShow(cars, 4, () => false)).toEqual([1, 2, 3, 4]);
    expect(carsToShow(cars, 4, (car) => car === 4 || car === 6)).toEqual([1, 2, 4, 6]);
    expect(carsToShow(cars, 8, (car) => car === 6)).toEqual(cars);
  });

  it('shortens a driver to the surname', () => {
    expect(surname('Renger van der Zande')).toBe('van der Zande');
    expect(surname('Nasr')).toBe('Nasr');
    expect(surname(null)).toBeNull();
  });

  it('reads the mode from the address', () => {
    expect(bigInUrl(new URLSearchParams('big'))).toBe(true);
    expect(bigInUrl(new URLSearchParams('big=0'))).toBe(false);
    expect(bigInUrl(new URLSearchParams(''))).toBe(false);
  });
});
