// Made-up channels; the cars and frequencies are nobody's.
import { describe, expect, it } from 'vitest';
import { carOf, checkChannel, checkChannels, parseCsv, toCsv, withChannel, type ScannerChannel } from './scanner';

const HEAD = 'Index,Frequency,Modulation,Alpha Tag,Delay,Lockout,Priority,CTCSS/DCS,Bank';
const channel = (index: number, patch: Partial<ScannerChannel> = {}): ScannerChannel => ({
  index, frequency: '460.1000', modulation: 'NFM', tag: 'Test', delay: 0, lockout: false, priority: false, tone: null, car: null, ...patch,
});
const errorsOf = (patch: Record<string, unknown>) => {
  const result = checkChannel({ ...channel(1), ...patch });
  return 'errors' in result ? Object.keys(result.errors) : [];
};

describe('the scanner CSV', () => {
  it('writes back the very file it read', () => {
    const file = [
      HEAD,
      '1,460.1000,NFM,Test Control,0,false,true,,1',
      '50,155.0125,FM,#04 Made Up,-10,true,false,100.0,1',
      '51,118.1000,AM,Tower,2,false,true,,2',
      '500,512.0000,AUTO,,5,false,false,254.1,10',
      '',
    ].join('\r\n');
    const { channels, problems, notes, empty } = parseCsv(file);
    expect([problems, notes, empty]).toEqual([[], [], 0]);
    expect(channels[1]).toEqual({
      index: 50, frequency: '155.0125', modulation: 'FM', tag: '#04 Made Up', delay: -10, lockout: true, priority: false, tone: 100, car: '04',
    });
    expect(toCsv(channels)).toBe(file);
  });

  it('takes quotes, LF, a byte order mark, any case and missing columns', () => {
    const file = '\uFEFF"index","Alpha Tag",frequency,LOCKOUT\n7,"#033 ""x"" no",461.2,True\n8, #033 Yes ,461.2,TRUE\n9,"Plain",0461.25000,\n';
    const { channels, problems } = parseCsv(file);
    expect(problems.map(({ line }) => line)).toEqual([2]);
    expect(channels).toEqual([
      channel(8, { frequency: '461.2000', modulation: 'AUTO', tag: '#033 Yes', delay: 2, lockout: true, car: '033' }),
      channel(9, { frequency: '461.2500', modulation: 'AUTO', tag: 'Plain', delay: 2 }),
    ]);
  });

  it('names the line of every row it leaves out, and counts the empty channels', () => {
    const { channels, problems, empty } = parseCsv([
      HEAD,
      '1,460.1000,NFM,Good,0,false,false,,1',
      '2,0,AUTO,,2,true,false,,1',
      '3,0.0000,AUTO,,2,true,false,,1',
      '',
      '4,460.1000,NFM,Comma, here,0,false,false,,1',
      '1,460.2000,NFM,Again,0,false,false,,1',
      '5,90.5000,NFM,FM radio,0,false,false,,1',
      '501,460.1000,NFM,High,0,false,false,,11',
      '6,460.1000,NFM,"Two\nlines",0,false,false,,1',
      '7,460.1000,NFM,Yes,0,yes,false,,1',
      '8,460.1000,NFM,Late,6,false,false,,1',
      '9,,NFM,None,0,false,false,,1',
      '10,460.1000,NFM,"Open,0,false,false,,1',
    ].join('\n'));
    expect(channels.map(({ tag }) => tag)).toEqual(['Good']);
    expect(empty).toBe(2);
    // The two-line tag starts on 10, so the rows after it are one line further on.
    expect(problems.map(({ line }) => line)).toEqual([6, 7, 8, 9, 10, 12, 13, 14, 15]);
    expect(problems[0]!.message).toContain('comma');
    expect(problems[1]!.message).toBe('Channel 1 is already on line 2.');
  });

  it('refuses a file that is something else', () => {
    for (const text of ['', 'Name,MHz\nA,460.1', '%PDF-1.7\n']) {
      expect(parseCsv(text)).toMatchObject({ channels: [], problems: [{ line: 1 }] });
    }
  });

  it('gives a bank’s priority to the last row that asks, as the radio does, and says so', () => {
    const { channels, notes } = parseCsv(`${HEAD}\n1,460.1,NFM,A,0,false,true,,1\n2,460.2,NFM,B,0,false,true,,1\n51,460.3,NFM,C,0,false,true,,2\n`);
    expect(channels.filter((c) => c.priority).map((c) => c.index)).toEqual([2, 51]);
    expect(notes).toEqual([{ line: 2, message: 'Channel 1 loses priority to 2. A bank can have one.' }]);
  });
});

describe('what the radio accepts', () => {
  it('checks every field', () => {
    expect(errorsOf({})).toEqual([]);
    for (const index of [0, 501, 1.5, '1', null]) expect(errorsOf({ index })).toEqual(['index']);
    for (const frequency of ['25', '54.0', '108.0000', '174', '225', '380', '400', '512.0000', '460.00620']) expect(errorsOf({ frequency })).toEqual([]);
    for (const frequency of ['24.9999', '54.0001', '107.9', '512.0001', '460.00625', '461,2', '-460', '4.6e2', '', 460.1, '0']) expect(errorsOf({ frequency })).toEqual(['frequency']);
    for (const tag of ['Sixteen letters!', '#1 (A) & B/C <x>', '']) expect(errorsOf({ tag })).toEqual([]);
    for (const tag of ['Seventeen letters', 'a,b', 'a"b', "it's", 'a_b', 'Café', '🏁', 'a\nb', 5]) expect(errorsOf({ tag })).toEqual(['tag']);
    for (const delay of [6, -1, '0', null]) expect(errorsOf({ delay })).toEqual(['delay']);
    for (const tone of [100.5, 0, 1000, '100', undefined]) expect(errorsOf({ tone })).toEqual(['tone']);
    for (const modulation of ['nfm', 'WFM', '']) expect(errorsOf({ modulation })).toEqual(['modulation']);
    expect(errorsOf({ lockout: 'true', priority: 1 })).toEqual(['lockout', 'priority']);
  });

  it('reads the car from the tag, keeping its zeros', () => {
    expect(['#23 A', '#04 B', '#033', 'Car #5', '# 7', 'Race Ctrl'].map(carOf)).toEqual(['23', '04', '033', null, null, null]);
  });

  it('refuses a repeated number, a second priority in a bank and an endless list', () => {
    expect(checkChannels([channel(2), channel(1), channel(2)]).problems).toEqual([{ index: 2, message: 'Channel 2 is on the list twice.' }]);
    expect(checkChannels([channel(1, { priority: true }), channel(50, { priority: true }), channel(51, { priority: true })]).problems.map((p) => p.index)).toEqual([50]);
    expect(checkChannels(Array(501).fill(0)).problems).toHaveLength(1);
    expect(checkChannels([channel(2), channel(1)]).channels.map((c) => c.index)).toEqual([1, 2]);
  });

  it('moves priority within a bank only', () => {
    const list = [channel(1, { priority: true }), channel(2), channel(60, { priority: true })];
    expect(withChannel(list, channel(3, { priority: true })).map((c) => [c.index, c.priority])).toEqual([[1, false], [2, false], [3, true], [60, true]]);
  });
});
