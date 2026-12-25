// The owner's radio channels for a Uniden BC125AT: the rules the radio and the Bearpaw app
// (1.2.0) hold a channel to, and the CSV file Bearpaw reads. Used by the server and the web.

export const CHANNELS = 500;
export const BANK_SIZE = 50;
export const MODULATIONS = ['AUTO', 'AM', 'FM', 'NFM'] as const;
/** Seconds the radio waits after a transmission; the negatives are the radio's own. */
export const DELAYS: readonly number[] = [-10, -5, 0, 1, 2, 3, 4, 5];
/** What the radio can tune, in MHz, ends included. */
export const BANDS = [[25, 54], [108, 174], [225, 380], [400, 512]] as const;
export const TAG_LENGTH = 16;
/** The 50 CTCSS tones the radio has, in Hz. Bearpaw refuses any other. */
export const TONES: readonly number[] = [
  67, 69.3, 71.9, 74.4, 77, 79.7, 82.5, 85.4, 88.5, 91.5, 94.8, 97.4, 100, 103.5, 107.2, 110.9, 114.8,
  118.8, 123, 127.3, 131.8, 136.5, 141.3, 146.2, 151.4, 156.7, 159.8, 162.2, 165.5, 167.9, 171.3, 173.8,
  177.3, 179.9, 183.5, 186.2, 189.9, 192.8, 196.6, 199.5, 203.5, 206.5, 210.7, 218.1, 225.7, 229.1, 233.6,
  241.8, 250.3, 254.1,
];
/** The characters the radio takes in a tag; it answers an error to any other. */
const TAG = /^[A-Za-z0-9 !@#$%&*()\-/<>.?]*$/;

export type Modulation = typeof MODULATIONS[number];

export interface ScannerChannel {
  /** 1 to 500. The bank follows from it. */
  index: number;
  /** MHz with 4 decimals, e.g. "461.2000". */
  frequency: string;
  modulation: Modulation;
  tag: string;
  delay: number;
  lockout: boolean;
  priority: boolean;
  /** CTCSS in Hz. */
  tone: number | null;
  /** From a tag that starts with "#". Leading zeros count: "04" isn't "4". */
  car: string | null;
}

export interface RemovedChannel { index: number; tag: string }

export interface ScannerList {
  /** When the channels last changed; null while there's no list. */
  updatedAt: string | null;
  revision: number;
  channels: ScannerChannel[];
  /** Exported once and since taken off the list. Bearpaw's import doesn't erase them. */
  removedSinceExport: RemovedChannel[];
}

export type ChannelField = 'index' | 'frequency' | 'modulation' | 'tag' | 'delay' | 'tone' | 'lockout' | 'priority';
export type FieldErrors = Partial<Record<ChannelField, string>>;
export interface ChannelProblem { index: number; message: string }

export const bankOf = (index: number) => Math.floor((index - 1) / BANK_SIZE) + 1;
export const carOf = (tag: string) => /^#([0-9]+)/.exec(tag)?.[1] ?? null;
/** "100.0", as tones are written. */
export const toneText = (tone: number) => tone.toFixed(1);

/** MHz in the radio's own steps of 100 Hz, or what's wrong with it. */
function readFrequency(text: unknown): { frequency: string } | { error: string } {
  const [, whole, decimals = ''] = (typeof text === 'string' && /^([0-9]{1,4})(?:\.([0-9]*))?$/.exec(text.trim())) || [];
  if (whole === undefined) return { error: 'Frequency must be in MHz, like 461.2000.' };
  if (/[1-9]/.test(decimals.slice(4))) return { error: 'Frequency can have 4 decimals at most.' };
  const steps = Number(whole) * 10_000 + Number(decimals.slice(0, 4).padEnd(4, '0'));
  if (!BANDS.some(([from, to]) => steps >= from * 10_000 && steps <= to * 10_000)) {
    return { error: `The radio only covers ${BANDS.map((band) => band.join('–')).join(', ')} MHz.` };
  }
  return { frequency: (steps / 10_000).toFixed(4) };
}

/** One channel as the radio would take it, or what's wrong with each field. */
export function checkChannel(value: unknown): { channel: ScannerChannel } | { errors: FieldErrors } {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<Record<ChannelField, unknown>>;
  const errors: FieldErrors = {};
  const index = Number.isInteger(raw.index) ? raw.index as number : 0;
  if (index < 1 || index > CHANNELS) errors.index = `Channel must be 1 to ${CHANNELS}.`;
  const tuned = readFrequency(raw.frequency);
  if ('error' in tuned) errors.frequency = tuned.error;
  const modulation = MODULATIONS.find((name) => name === raw.modulation);
  if (!modulation) errors.modulation = `Modulation must be ${MODULATIONS.join(', ')}.`;
  const tag = typeof raw.tag === 'string' ? raw.tag.trim() : null;
  if (tag === null) errors.tag = 'Tag must be text.';
  else if (!TAG.test(tag)) errors.tag = 'Tag can only have plain letters, numbers, spaces and ! @ # $ % & * ( ) - / < > . ?';
  else if (tag.length > TAG_LENGTH) errors.tag = `Tag can have ${TAG_LENGTH} characters at most.`;
  const delay = DELAYS.find((seconds) => seconds === raw.delay);
  if (delay === undefined) errors.delay = `Delay must be ${DELAYS.join(', ')}.`;
  const tone = raw.tone === null ? null : TONES.find((hz) => hz === raw.tone);
  if (tone === undefined) errors.tone = 'Tone must be one of the standard CTCSS tones, 67.0 to 254.1.';
  if (typeof raw.lockout !== 'boolean') errors.lockout = 'Lockout must be true or false.';
  if (typeof raw.priority !== 'boolean') errors.priority = 'Priority must be true or false.';

  if (Object.keys(errors).length || 'error' in tuned || !modulation || tag === null || delay === undefined || tone === undefined) return { errors };
  return { channel: {
    index, frequency: tuned.frequency, modulation, tag, delay,
    lockout: raw.lockout === true, priority: raw.priority === true, tone, car: carOf(tag),
  } };
}

const byIndex = (a: ScannerChannel, b: ScannerChannel) => a.index - b.index;

/** A whole list, sorted, or every problem in it. */
export function checkChannels(value: unknown): { channels: ScannerChannel[]; problems: ChannelProblem[] } {
  if (!Array.isArray(value)) return { channels: [], problems: [{ index: 0, message: 'Expected a list of channels.' }] };
  if (value.length > CHANNELS) return { channels: [], problems: [{ index: 0, message: `The radio holds ${CHANNELS} channels.` }] };
  const channels: ScannerChannel[] = [];
  const problems: ChannelProblem[] = [];
  const taken = new Set<number>();
  const priority = new Map<number, number>();
  for (const item of value as unknown[]) {
    const result = checkChannel(item);
    if ('errors' in result) {
      const index = Number((item as { index?: unknown } | null)?.index);
      for (const message of Object.values(result.errors)) problems.push({ index: Number.isInteger(index) ? index : 0, message });
      continue;
    }
    const { channel } = result;
    const bank = bankOf(channel.index);
    const other = priority.get(bank);
    if (taken.has(channel.index)) problems.push({ index: channel.index, message: `Channel ${channel.index} is on the list twice.` });
    else if (channel.priority && other !== undefined) {
      problems.push({ index: channel.index, message: `Bank ${bank} already has a priority channel (${other}).` });
    }
    taken.add(channel.index);
    if (channel.priority) priority.set(bank, channel.index);
    channels.push(channel);
  }
  return { channels: channels.sort(byIndex), problems };
}

/**
 * The list with a channel set, replacing any with its number. Like the radio, priority moves:
 * the bank's other channel loses it.
 */
export function withChannel(list: readonly ScannerChannel[], channel: ScannerChannel) {
  return [
    ...list.filter(({ index }) => index !== channel.index).map((other) =>
      channel.priority && other.priority && bankOf(other.index) === bankOf(channel.index) ? { ...other, priority: false } : other),
    channel,
  ].sort(byIndex);
}

const HEADER = ['Index', 'Frequency', 'Modulation', 'Alpha Tag', 'Delay', 'Lockout', 'Priority', 'CTCSS/DCS', 'Bank'];

/** The file Bearpaw imports. No field needs quotes: tags can't hold a comma or a quote. */
export function toCsv(channels: readonly ScannerChannel[]) {
  const rows = channels.map((c) => [
    c.index, c.frequency, c.modulation, c.tag, c.delay, c.lockout, c.priority, c.tone === null ? '' : toneText(c.tone), bankOf(c.index),
  ]);
  return [HEADER, ...rows].map((row) => `${row.join(',')}\r\n`).join('');
}

/** Rows of fields, each with the line it starts on. Quoted fields can hold commas and new lines. */
function csvRows(text: string) {
  const rows: { line: number; cells: string[]; open: boolean }[] = [];
  let line = 1;
  const newRow = () => ({ line, cells: [] as string[], open: false });
  let row = newRow();
  let cell = '';
  let quoted = false;
  const endCell = () => { row.cells.push(cell); cell = ''; };
  const endRow = () => { endCell(); rows.push(row); row = newRow(); };
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    const newLine = char === '\n' || char === '\r' && text[i + 1] !== '\n';
    if (newLine) line++;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (char === '"' && !cell.trim()) { cell = ''; quoted = true; }
    else if (char === ',') endCell();
    else if (newLine) endRow();
    else if (char !== '\r') cell += char;
  }
  row.open = quoted;
  if (cell || row.cells.length || quoted) endRow();
  return rows;
}

export interface CsvImport {
  channels: ScannerChannel[];
  /** Rows left out, by line of the file. */
  problems: { line: number; message: string }[];
  /** Priority a later row in the same bank takes, as it would on the radio. */
  notes: { line: number; message: string }[];
  /** Rows at frequency 0: an empty channel in Bearpaw's own exports. */
  empty: number;
}

export function parseCsv(text: string): CsvImport {
  const result: CsvImport = { channels: [], problems: [], notes: [], empty: 0 };
  const [header, ...rows] = csvRows(text.replace(/^\uFEFF/, ''));
  const names = header?.cells.map((name) => name.trim().toLowerCase()) ?? [];
  const missing = ['Index', 'Frequency'].filter((name) => !names.includes(name.toLowerCase()));
  if (!header || missing.length) {
    result.problems.push({ line: 1, message: `This isn’t a Bearpaw channel file. It has no ${missing.join(' or ')} column.` });
    return result;
  }
  const lines = new Map<number, number>();
  const priority = new Map<number, { line: number; index: number }>();

  for (const { line, cells, open } of rows) {
    if (cells.every((cell) => !cell.trim())) continue;
    const refuse = (message: string) => result.problems.push({ line, message });
    if (open) { refuse('A quoted field is never closed.'); continue; }
    if (cells.length !== names.length) {
      refuse(`It has ${cells.length} columns and the first line has ${names.length}.${cells.length > names.length ? ' Is there a comma in the tag?' : ''}`);
      continue;
    }
    /** Null when the column is missing or the field is blank. */
    const field = (name: string) => cells[names.indexOf(name)]?.trim() || null;
    if (/^0+(\.0*)?$/.test(field('frequency') ?? '')) { result.empty++; continue; }
    const number = (value: string | null) => (value !== null && /^-?[0-9]+(\.[0-9]+)?$/.test(value) ? Number(value) : NaN);
    const yesNo = (value: string | null) => ({ true: true, false: false })[value?.toLowerCase() ?? 'false'];
    const tone = field('ctcss/dcs');
    const checked = checkChannel({
      index: number(field('index')),
      frequency: field('frequency'),
      modulation: field('modulation')?.toUpperCase() ?? 'AUTO',
      tag: field('alpha tag') ?? '',
      // Bearpaw's own default for a file without the column.
      delay: number(field('delay') ?? '2'),
      lockout: yesNo(field('lockout')),
      priority: yesNo(field('priority')),
      tone: tone === null ? null : number(tone),
    });
    if ('errors' in checked) { refuse(Object.values(checked.errors).join(' ')); continue; }
    const { channel } = checked;
    const before = lines.get(channel.index);
    if (before) { refuse(`Channel ${channel.index} is already on line ${before}.`); continue; }
    lines.set(channel.index, line);
    if (channel.priority) {
      const held = priority.get(bankOf(channel.index));
      if (held) result.notes.push({ line: held.line, message: `Channel ${held.index} loses priority to ${channel.index}. A bank can have one.` });
      priority.set(bankOf(channel.index), { line, index: channel.index });
    }
    result.channels = withChannel(result.channels, channel);
  }
  return result;
}
