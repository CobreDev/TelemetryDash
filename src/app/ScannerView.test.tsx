// Made-up channels and cars.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { parseCsv, type ScannerChannel } from '../data/scanner';
import { followRow, ImportPanel, matches, openForm } from './ScannerView';
import { VenueMapList } from './VenueMaps';

const channel = (index: number, tag: string, car: string | null = null): ScannerChannel => ({
  index, frequency: '460.1000', modulation: 'NFM', tag, delay: 0, lockout: false, priority: false, tone: null, car,
});

describe('the scanner screen', () => {
  it('finds a channel by car, number, frequency, tag, team or driver', () => {
    const list = [channel(4, 'Control'), channel(52, '#04 Made Up', '04'), channel(53, '#4 Other', '4'), channel(54, '#40 Third', '40')];
    const entry = { number: '40', classId: 'GTP', team: 'Équipe Test', vehicle: 'Car', drivers: ['Ann Example'] };
    const found = (query: string) => list.filter((c) => matches(c, query, c.car === '40' ? entry : undefined)).map(({ index }) => index);
    expect(found('#4')).toEqual([53]);
    expect(found('#04')).toEqual([52]);
    expect(found('4')).toEqual([4, 53, 54]);
    expect(found('made')).toEqual([52]);
    expect(found('equipe')).toEqual([54]);
    expect(found('example')).toEqual([54]);
    expect(found('460.1')).toHaveLength(4);
    expect(found(' ')).toHaveLength(4);
  });

  it('keeps a switch turned while the form was open, unless the form changed it too', () => {
    const was = { ...channel(1, 'Control'), priority: true };
    const form = openForm(was, { ...was, index: '1' });
    const row = { ...was, priority: false, lockout: true };
    expect(followRow(form, row)).toMatchObject({ priority: false, lockout: true });
    expect(followRow({ ...form, frequency: '461', lockout: true }, { ...row, lockout: false })).toMatchObject({ priority: false, lockout: true, frequency: '461' });
  });

  it('lists the lines an import would leave out before anything changes', () => {
    const result = parseCsv('Index,Frequency,Alpha Tag\n1,460.1,Good\n2,90,Bad\n3,0,\n');
    const page = renderToStaticMarkup(<ImportPanel name="test.csv" result={result} merge onUse={() => {}} onCancel={() => {}} />);
    expect(page).toContain('has 1 channel, and 1 empty one skipped');
    expect(page).toContain('<b>Line 3</b> The radio only covers');
    expect(page).toContain('Replace my list');
  });
});

it('links each venue map with the year it is for', () => {
  const page = renderToStaticMarkup(<VenueMapList maps={[{ id: 'made-up-2026', track: 'made-up', year: 2026, files: ['pit-lane'] }]} />);
  expect(page).toContain('Made up');
  expect(page).toContain('2026 map');
  expect(page).toContain('href="/api/v1/series/weathertech/maps/made-up-2026/pit-lane.pdf"');
});
