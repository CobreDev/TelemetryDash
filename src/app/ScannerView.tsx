// The owner's channels for a Uniden BC125AT, edited here and taken to the radio as a CSV file
// with the Bearpaw app. Edits wait in the page until they're saved.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import type { ImsaEntry } from '../data/imsa/types';
import {
  BANK_SIZE, bankOf, CHANNELS, checkChannel, DELAYS, MODULATIONS, parseCsv, TAG_LENGTH, toCsv, TONES, toneText, withChannel,
  type ChannelField, type CsvImport, type FieldErrors, type Modulation, type ScannerChannel, type ScannerList,
} from '../data/scanner';
import { api, ApiError } from './api';
import { CarNumber, classStyle } from './ImsaLive';
import { useLeaveWarning } from './leave';

export interface EntryList { name: string; entries: ImsaEntry[] }

const banks = Array.from({ length: CHANNELS / BANK_SIZE }, (_, i) => i + 1);
/** Far more than a full radio's file. */
const MAX_FILE = 1_000_000;
const savedAt = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York', timeZoneName: 'shortGeneric',
});
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const called = ({ index, tag }: { index: number; tag: string }) => `${index}${tag && ` ${tag}`}`;

/** Digits are a car (its first digits will do) or a channel number, "#4" is car 4 alone, and the rest is a name. */
export function matches(channel: ScannerChannel, query: string, entry?: ImsaEntry) {
  const search = fold(query.trim());
  if (!search) return true;
  if (/^#\d+$/.test(search)) return channel.car === search.slice(1);
  if (/^\d+$/.test(search)) return !!channel.car?.startsWith(search) || channel.index === Number(search);
  if (/^\d+\.\d*$/.test(search)) return channel.frequency.startsWith(search);
  return [channel.tag, entry?.team, ...entry?.drivers ?? []].some((text) => text && fold(text).includes(search));
}

/** The first unused number in a bank (or in any, for 0). */
function firstFree(list: readonly ScannerChannel[], bank: number) {
  const taken = new Set(list.map(({ index }) => index));
  const from = bank ? (bank - 1) * BANK_SIZE + 1 : 1;
  const to = bank ? bank * BANK_SIZE : CHANNELS;
  for (let index = from; index <= to; index++) if (!taken.has(index)) return index;
  return undefined;
}

/** The bank that holds most of this class's cars. */
function bankFor(classId: string, list: readonly ScannerChannel[], entries: Map<string, ImsaEntry>) {
  const cars = list.filter(({ car }) => car && entries.get(car)?.classId === classId);
  return [...banks].sort((a, b) => cars.filter((c) => bankOf(c.index) === b).length - cars.filter((c) => bankOf(c.index) === a).length)[0]!;
}

interface Form {
  /** The channel being changed; null when adding one. */
  original: ScannerChannel | null;
  index: string;
  frequency: string;
  modulation: Modulation;
  tag: string;
  delay: number;
  tone: number | null;
  lockout: boolean;
  priority: boolean;
  /** As opened, to tell whether anything was typed. */
  opened: string;
  errors: FieldErrors;
}
const typed = ({ index, frequency, modulation, tag, delay, tone, lockout, priority }: Omit<Form, 'opened' | 'errors'>) =>
  JSON.stringify([index, frequency, modulation, tag, delay, tone, lockout, priority]);
export const openForm = (original: ScannerChannel | null, fields: Omit<Form, 'original' | 'opened' | 'errors'>): Form => {
  const form = { original, ...fields };
  return { ...form, opened: typed(form), errors: {} };
};

/**
 * The list's switches work while a form is open: a switch the form hasn't changed follows its row,
 * so applying the form doesn't put the old setting back.
 */
export function followRow(form: Form, row: ScannerChannel): Form {
  const was = form.original;
  if (!was) return form;
  const next = {
    ...form,
    original: row,
    priority: form.priority === was.priority ? row.priority : form.priority,
    lockout: form.lockout === was.lockout ? row.lockout : form.lockout,
  };
  return { ...next, opened: typed(form) === form.opened ? typed(next) : form.opened };
}

/** What the page is telling the owner beside Save. */
type Message =
  | { kind: 'note'; text: string; undo?: ScannerChannel[] }
  | { kind: 'error'; text: string; details?: string[] }
  | { kind: 'stale' };

function explain(error: unknown, action: string): Message {
  const kept = 'Your changes are still here.';
  if (!(error instanceof ApiError)) return { kind: 'error', text: `Not ${action}. The server didn’t answer. ${kept}` };
  const problems = (error.body as { problems?: { index: number; message: string }[] } | null)?.problems ?? [];
  return {
    kind: 'error', text: `Not ${action}. The server ${problems.length ? 'refused these channels' : `had a problem (error ${error.status})`}. ${kept}`,
    details: problems.slice(0, 5).map(({ index, message }) => (index ? `${index}: ${message}` : message)),
  };
}

function saveFile(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function ScannerView({ entryList }: { entryList?: EntryList }) {
  const [saved, setSaved] = useState<ScannerList>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [draft, setDraft] = useState<ScannerChannel[]>([]);
  const [form, setForm] = useState<Form>();
  const [message, setMessage] = useState<Message>();
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<{ name: string; result: CsvImport }>();
  const [query, setQuery] = useState('');
  const [bank, setBank] = useState(0);
  const picker = useRef<HTMLInputElement>(null);
  const page = useRef<HTMLDivElement>(null);

  const changed = !!saved && toCsv(draft) !== toCsv(saved.channels);
  const formChanged = !!form && typed(form) !== form.opened;
  const unsaved = changed || formChanged;
  useLeaveWarning(unsaved && 'Your scanner changes aren’t saved. Leave without saving?');

  /** Takes the server's list, dropping what's on the page. */
  function show(list: ScannerList) {
    setSaved(list);
    setDraft(list.channels);
    setForm(undefined);
    setMessage(undefined);
  }
  function load() {
    setLoadFailed(false);
    api.scanner().then(show, () => setLoadFailed(true));
  }
  useEffect(load, []);

  const entries = new Map(entryList?.entries.map((entry) => [entry.number, entry]));
  const entryOf = ({ car }: ScannerChannel) => (car ? entries.get(car) : undefined);

  function change(next: ScannerChannel[], text: string, before = draft) {
    setDraft(next);
    setMessage({ kind: 'note', text, undo: before });
  }

  /** Focus after the page has redrawn, with the whole of a form in view. */
  const focus = (selector: string) => requestAnimationFrame(() => {
    const target = page.current?.querySelector<HTMLElement>(selector);
    target?.focus();
    target?.closest('.scanner-form')?.scrollIntoView({ block: 'nearest' });
  });

  /** Puts the open form's channel on the list. Null, with the fields marked, when it isn't right. */
  function applyForm(): ScannerChannel[] | null {
    if (!form) return draft;
    if (!formChanged) { setForm(undefined); return draft; }
    const checked = checkChannel({ ...form, index: /^\d+$/.test(form.index.trim()) ? Number(form.index) : 0 });
    const errors = 'errors' in checked ? checked.errors : {};
    const rest = draft.filter(({ index }) => index !== form.original?.index);
    const taken = rest.find(({ index }) => index === Number(form.index));
    if (taken) errors.index = `Taken by ${taken.tag || 'a channel with no tag'}.`;
    if ('errors' in checked || taken) {
      setForm({ ...form, errors });
      focus('.scanner-form [aria-invalid="true"]');
      return null;
    }
    const { channel } = checked;
    const next = withChannel(rest, channel);
    // Typed and typed back: saying "changed" would swap the last change's Undo for one that does nothing.
    if (toCsv(next) === toCsv(draft)) { setForm(undefined); return draft; }
    change(next, `${called(channel)} ${form.original ? 'changed' : 'added'}.${lostPriority(next, channel) ?? ''}`);
    setForm(undefined);
    return next;
  }

  /** Said when a change leaves a bank with no priority channel: an import can't do that to the radio. */
  function lostPriority(next: ScannerChannel[], { index }: ScannerChannel) {
    const inBank = (c: ScannerChannel) => bankOf(c.index) === bankOf(index) && c.priority;
    if (draft.some(inBank) && !next.some(inBank)) return ` The radio keeps priority on in bank ${bankOf(index)} until you clear it in Bearpaw.`;
    return undefined;
  }

  function add(inBank: number, tag = '') {
    const list = applyForm();
    if (!list) return;
    const index = firstFree(list, inBank) ?? firstFree(list, 0);
    if (!index) { setMessage({ kind: 'error', text: `All ${CHANNELS} channels are used.` }); return; }
    // A bank's channels are usually alike, so the new one starts like the one before it.
    const like = list.filter((c) => bankOf(c.index) === bankOf(index)).findLast((c) => c.index < index);
    setForm(openForm(null, {
      index: String(index), frequency: '', modulation: like?.modulation ?? 'AUTO', tag, delay: like?.delay ?? 2, tone: null, lockout: false, priority: false,
    }));
    focus('.scanner-form [name="frequency"]');
  }

  function edit(channel: ScannerChannel) {
    if (!applyForm()) return;
    setForm(openForm(channel, { ...channel, index: String(channel.index) }));
    focus('.scanner-form [name="frequency"]');
  }

  function closeForm(index = form?.original?.index) {
    setForm(undefined);
    focus(index ? `[data-edit="${index}"]` : '[data-add]');
  }

  function remove(channel: ScannerChannel) {
    const next = draft.filter(({ index }) => index !== channel.index);
    if (form?.original?.index === channel.index) setForm(undefined);
    change(next, `${called(channel)} deleted.${lostPriority(next, channel) ?? ''}`);
    focus('[data-undo]');
  }

  function followList(list: ScannerChannel[]) {
    const row = list.find(({ index }) => index === form?.original?.index);
    if (form && row) setForm(followRow(form, row));
  }

  function toggle(channel: ScannerChannel, field: 'priority' | 'lockout') {
    const on = !channel[field];
    const next = withChannel(draft, { ...channel, [field]: on });
    const before = field === 'priority' && on && draft.find((c) => c.priority && bankOf(c.index) === bankOf(channel.index));
    followList(next);
    change(next, `${field === 'priority' ? 'Priority' : 'Lockout'} ${on ? 'on' : 'off'} for ${called(channel)}.${
      before ? ` ${called(before)} loses it.` : lostPriority(next, channel) ?? ''}`);
  }

  function undo(before: ScannerChannel[]) {
    setDraft(before);
    // What's being typed stays, unless its channel has just gone.
    if (form?.original && !before.some(({ index }) => index === form.original?.index)) setForm(undefined);
    else followList(before);
    setMessage(undefined);
    focus('[data-add]');
  }

  /** Saves the page's list, over a newer one only when told to. The saved list, or null. */
  async function save(over = false): Promise<ScannerList | null> {
    if (busy || !saved) return null;
    const channels = applyForm();
    if (!channels) return null;
    setBusy(true);
    try {
      const { revision } = over ? await api.scanner() : saved;
      const list = await api.saveScanner(revision, channels);
      setSaved(list);
      setMessage({ kind: 'note', text: 'Saved.' });
      return list;
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 409)) { setMessage(explain(error, 'saved')); return null; }
      // The newer list may be this one: a save that worked but whose answer was lost.
      const latest = await api.scanner().catch(() => null);
      if (latest && toCsv(latest.channels) === toCsv(channels)) {
        setSaved(latest);
        setMessage({ kind: 'note', text: 'Saved.' });
        return latest;
      }
      setMessage({ kind: 'stale' });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    const list = unsaved ? await save() : saved;
    if (!list || busy) return;
    setBusy(true);
    try {
      const csv = await api.exportScanner(list.revision);
      const today = new Date();
      const name = `Scanner-BC125AT-${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}.csv`;
      saveFile(name, csv);
      setMessage({ kind: 'note', text: `Downloaded ${name}. Use Import in Bearpaw.` });
    } catch (error) {
      setMessage(error instanceof ApiError && error.status === 409 ? { kind: 'stale' } : explain(error, 'downloaded'));
    } finally {
      setBusy(false);
    }
  }

  async function pick(chosen: File | undefined) {
    if (!chosen) return;
    if (chosen.size > MAX_FILE) { setMessage({ kind: 'error', text: `${chosen.name} is too big to be a channel file.` }); return; }
    try {
      setFile({ name: chosen.name, result: parseCsv(await chosen.text()) });
      focus('.scanner-import button');
    } catch {
      setMessage({ kind: 'error', text: `${chosen.name} could not be read.` });
    }
  }

  function takeFile(replace: boolean) {
    const list = applyForm();
    if (!list || !file) return;
    const { channels } = file.result;
    change(replace ? channels : channels.reduce(withChannel, list), `${count(channels.length, 'channel')} from ${file.name}.`, list);
    setFile(undefined);
    setQuery('');
    setBank(0);
    focus('[data-save]');
  }

  async function cleared() {
    if (!saved || busy) return;
    setBusy(true);
    try {
      const { removedSinceExport } = await api.clearedScanner(saved.removedSinceExport.map(({ index }) => index));
      // Only this: the revision may be another window's, and saving must still notice that.
      setSaved({ ...saved, removedSinceExport });
    } catch (error) {
      setMessage(explain(error, 'updated'));
    } finally {
      setBusy(false);
    }
  }

  // Command-S (Control-S) saves. Bound afresh each time, so it always sees the page as it is.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 's' || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      event.preventDefault();
      if (unsaved && !event.repeat) void save();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  const heading = <header className="imsa-event-header">
    <h1>Scanner</h1>
    <p className="secondary">Uniden BC125AT{saved && ` · ${count(draft.length, 'channel')}`}</p>
  </header>;
  if (!saved) return <>
    {heading}
    <div className="imsa-empty">
      <p role="status">{loadFailed ? 'The channel list could not load.' : 'Loading channels…'}</p>
      {loadFailed && <button type="button" onClick={load}>Try again</button>}
    </div>
  </>;

  const withCars = new Set(draft.map(({ car }) => car));
  const missing = draft.length ? entryList?.entries.filter(({ number }) => !withCars.has(number)) ?? [] : [];
  const used = banks.filter((n) => draft.some((c) => bankOf(c.index) === n));
  // With its button gone, an emptied bank would hide the rest with no way back.
  const picked = used.length > 1 && used.includes(bank) ? bank : 0;
  // The channel being edited stays in view whatever is searched for.
  const shown = draft.filter((c) => c.index === form?.original?.index || (!picked || bankOf(c.index) === picked) && matches(c, query, entryOf(c)));
  const formProps = form && { form, setForm, list: draft, onDone: () => { if (applyForm()) closeForm(); }, onCancel: () => closeForm() };

  return <div className="scanner" ref={page}>
    {heading}
    <div className="imsa-filters scanner-tools">
      <label>Find a channel
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Car number or name" />
      </label>
      <button type="button" data-add onClick={() => add(picked)}>Add channel</button>
      <button type="button" onClick={() => picker.current?.click()}>Import CSV</button>
      <button type="button" disabled={busy || !draft.length} onClick={() => void download()}>{unsaved ? 'Save and download CSV' : 'Download CSV'}</button>
      <input ref={picker} type="file" accept=".csv,text/csv" hidden aria-label="Channel file"
        onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
    </div>

    {file && <ImportPanel name={file.name} result={file.result} merge={!!draft.length} onUse={takeFile} onCancel={() => setFile(undefined)} />}

    {!!saved.removedSinceExport.length && <section className="scanner-box" aria-label="Channels to clear">
      <p><strong>Clear {saved.removedSinceExport.length === 1 ? 'this channel' : 'these channels'} in Bearpaw.</strong> Importing adds and overwrites, but never erases.</p>
      <ul className="scanner-removed">{saved.removedSinceExport.map((c) => <li key={c.index}><b>{c.index}</b> {c.tag}</li>)}</ul>
      <button type="button" disabled={busy} onClick={() => void cleared()}>I’ve cleared {saved.removedSinceExport.length === 1 ? 'it' : 'them'}</button>
    </section>}

    {!!missing.length && <section className="scanner-box" aria-label="Cars with no channel">
      <p><strong>{count(missing.length, 'car has', 'cars have')} no channel.</strong> From the {entryList!.name} entry list. Choose one to add it.</p>
      <div className="scanner-missing">{missing.map(({ number, classId, team }) => <button type="button" key={number} title={team} aria-label={`Add car ${number}, ${team}`}
        onClick={() => add(bankFor(classId, draft, entries), `#${number} `)}><CarNumber number={number} classId={classId} /></button>)}</div>
    </section>}

    {used.length > 1 && <div className="imsa-class-filters" role="group" aria-label="Bank">
      <button type="button" aria-pressed={!picked} onClick={() => setBank(0)}>All</button>
      {used.map((n) => <button type="button" key={n} aria-pressed={picked === n} onClick={() => setBank(n)}>Bank {n}</button>)}
    </div>}

    {formProps && !formProps.form.original && <section className="scanner-box" aria-label="New channel"><ChannelForm {...formProps} /></section>}

    {!draft.length && !form && <p className="imsa-empty">No channels yet. Import a CSV file or add a channel.</p>}
    {!!draft.length && !shown.length && <p className="imsa-empty" role="status">No channel matches.</p>}
    {banks.map((n) => {
      const channels = shown.filter((c) => bankOf(c.index) === n);
      if (!channels.length) return null;
      const all = draft.filter((c) => bankOf(c.index) === n);
      return <section key={n} className="scanner-bank" aria-labelledby={`scanner-bank-${n}`}>
        <header>
          <h2 id={`scanner-bank-${n}`}>Bank {n}</h2>
          <span className="secondary">{all.length} of {BANK_SIZE}</span>
          <button type="button" disabled={all.length === BANK_SIZE} aria-label={`Add to bank ${n}`} onClick={() => add(n)}>Add</button>
        </header>
        {!all.some((c) => c.priority) && <p className="secondary scanner-hint">No priority channel. If the radio has one in this bank, importing won’t take it away. Clear it in Bearpaw.</p>}
        <table className="imsa-timing scanner-table">
          <thead><tr>
            <th scope="col">Ch.</th><th scope="col">Tag</th><th scope="col" className="scanner-wide">MHz</th>
            <th scope="col" className="scanner-wide">Settings</th><th scope="col">Priority</th><th scope="col">Lockout</th>
            <th scope="col"><span className="visually-hidden">Edit</span></th>
          </tr></thead>
          <tbody>{channels.map((channel) => {
            const entry = entryOf(channel);
            if (formProps && form.original?.index === channel.index) {
              return <tr key={channel.index}><td colSpan={7}><ChannelForm {...formProps} onDelete={() => remove(channel)} /></td></tr>;
            }
            const settings = [channel.modulation, `Delay\u00a0${channel.delay}`, channel.tone !== null && `Tone\u00a0${toneText(channel.tone)}`].filter(Boolean).join(' · ');
            return <tr key={channel.index} className={channel.lockout ? 'imsa-row is-locked' : 'imsa-row'} style={entry && classStyle(entry.classId)}>
              <td className="scanner-index">{channel.index}</td>
              <th scope="row">
                <strong>{channel.tag || 'No tag'}</strong>
                {entry && <small className="secondary">{entry.team}</small>}
                <small className="scanner-narrow">{channel.frequency} · {settings}</small>
              </th>
              <td className="scanner-wide scanner-mhz">{channel.frequency}</td>
              <td className="scanner-wide secondary">{settings}</td>
              {(['priority', 'lockout'] as const).map((field) => <td key={field} className="scanner-switch">
                <label><input type="checkbox" role="switch" checked={channel[field]} onChange={() => toggle(channel, field)} />
                  <span className="visually-hidden">{field === 'priority' ? 'Priority' : 'Lockout'} for {called(channel)}</span></label>
              </td>)}
              <td className="scanner-actions">
                <button type="button" data-edit={channel.index} aria-label={`Edit ${called(channel)}`} onClick={() => edit(channel)}>Edit</button>
                <button type="button" className="scanner-wide" aria-label={`Delete ${called(channel)}`} onClick={() => remove(channel)}>Delete</button>
              </td>
            </tr>;
          })}</tbody>
        </table>
      </section>;
    })}

    <div className="scanner-save">
      <SaveMessage message={message} unsaved={unsaved}
        idle={saved.updatedAt ? `Saved ${savedAt.format(new Date(saved.updatedAt))}.` : ''}
        onUndo={undo}
        onReload={() => { setMessage(undefined); api.scanner().then(show, (error: unknown) => setMessage(explain(error, 'loaded'))); }}
        onOver={() => void save(true)} />
      <div className="scanner-save-buttons">
        <button type="button" disabled={!unsaved || busy}
          onClick={() => { change(saved.channels, 'Changes discarded.'); setForm(undefined); }}>Discard</button>
        <button type="button" data-save className="scanner-primary" disabled={!unsaved || busy} onClick={() => void save()}>{busy ? 'Working…' : 'Save'}</button>
      </div>
    </div>
  </div>;
}

function SaveMessage({ message, unsaved, idle, onUndo, onReload, onOver }: {
  message?: Message;
  unsaved: boolean;
  /** Said when there's nothing to report. */
  idle: string;
  onUndo: (before: ScannerChannel[]) => void;
  onReload: () => void;
  onOver: () => void;
}) {
  if (message?.kind === 'stale') return <div role="alert">
    <p className="error">The list was changed in another window{unsaved ? ', so yours wasn’t saved. Your changes are still here.' : '.'}</p>
    <p className="scanner-choices">
      <button type="button" onClick={onReload}>{unsaved ? 'Drop mine and load the other' : 'Load the new list'}</button>
      {unsaved && <button type="button" onClick={onOver}>Save mine over it</button>}
    </p>
  </div>;
  if (message?.kind === 'error') return <div role="alert">
    <p className="error">{message.text}</p>
    {!!message.details?.length && <ul>{message.details.map((text) => <li key={text}>{text}</li>)}</ul>}
  </div>;
  const before = message?.undo;
  // With no undo it's about the last save, which later changes make old news.
  const text = unsaved ? before && message.text : message?.text ?? idle;
  return <div role="status">
    <p>{unsaved && <strong>Not saved. </strong>}{text}{before && <> <button type="button" data-undo onClick={() => onUndo(before)}>Undo</button></>}</p>
  </div>;
}

export function ImportPanel({ name, result, merge, onUse, onCancel }: {
  name: string;
  result: CsvImport;
  /** There are channels already, so the file can be added to them. */
  merge: boolean;
  onUse: (replace: boolean) => void;
  onCancel: () => void;
}) {
  const { channels, problems, notes, empty } = result;
  const lines = (items: { line: number; message: string }[]) => <ul className="scanner-lines">{items.map(({ line, message }) => <li key={`${line}-${message}`}><b>Line {line}</b> {message}</li>)}</ul>;
  return <section className="scanner-box scanner-import" aria-label="Import">
    <p><strong>{name}</strong> has {count(channels.length, 'channel')}{!!empty && `, and ${count(empty, 'empty one')} skipped`}.</p>
    {!!problems.length && <><p className="error">{problems.length === 1 ? 'This line will be left out.' : `These ${problems.length} lines will be left out.`}</p>{lines(problems)}</>}
    {!!notes.length && lines(notes)}
    <div className="imsa-links">
      {!!channels.length && <button type="button" onClick={() => onUse(true)}>{merge ? 'Replace my list' : 'Use these channels'}</button>}
      {!!channels.length && merge && <button type="button" onClick={() => onUse(false)}>Add to my list</button>}
      <button type="button" onClick={onCancel}>{channels.length ? 'Cancel' : 'Close'}</button>
    </div>
    {!!channels.length && merge && <p className="secondary scanner-hint">Adding overwrites channels with the same number.</p>}
  </section>;
}

function ChannelForm({ form, setForm, list, onDone, onCancel, onDelete }: {
  form: Form;
  setForm: (form: Form) => void;
  list: ScannerChannel[];
  onDone: () => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const others = list.filter(({ index }) => index !== form.original?.index);
  const index = Number(form.index);
  const bank = Number.isInteger(index) && index >= 1 && index <= CHANNELS ? bankOf(index) : 0;
  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch, errors: Object.fromEntries(Object.entries(form.errors).filter(([field]) => !(field in patch))) });
  const field = (name: ChannelField, label: string, control: (props: object) => ReactNode) => {
    const error = form.errors[name];
    return <div className="scanner-field">
      <label>{label}{control({ name, 'aria-invalid': !!error || undefined, 'aria-describedby': error ? `scanner-error-${name}` : undefined })}</label>
      {error && <p id={`scanner-error-${name}`} className="error">{error}</p>}
    </div>;
  };
  /** Back to its own number when its own bank is picked again. */
  const move = (to: number) => {
    const own = form.original && bankOf(form.original.index) === to ? form.original.index : firstFree(others, to);
    if (own) set({ index: String(own) });
  };

  return <form className="scanner-form" noValidate
    onSubmit={(e: FormEvent) => { e.preventDefault(); onDone(); }}
    onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}>
    <div className="scanner-fields">
      {field('frequency', 'Frequency (MHz)', (props) => <input {...props} type="text" inputMode="decimal" autoComplete="off" placeholder="461.2000" value={form.frequency} onChange={(e) => set({ frequency: e.target.value })} />)}
      {field('tag', `Tag (${form.tag.trim().length} of ${TAG_LENGTH})`, (props) => <input {...props} type="text" autoComplete="off" spellCheck={false} placeholder="#23 Team" value={form.tag} onChange={(e) => set({ tag: e.target.value })} />)}
      <div className="scanner-field"><label>Bank
        <select value={bank} onChange={(e) => move(Number(e.target.value))}>
          {!bank && <option value={0}>None</option>}
          {banks.map((n) => <option key={n} value={n} disabled={n !== bank && !firstFree(others, n)}>{n}</option>)}
        </select>
      </label></div>
      {field('index', 'Channel', (props) => <input {...props} type="text" inputMode="numeric" autoComplete="off" value={form.index} onChange={(e) => set({ index: e.target.value })} />)}
      {field('modulation', 'Modulation', (props) => <select {...props} value={form.modulation} onChange={(e) => set({ modulation: e.target.value as Modulation })}>
        {MODULATIONS.map((name) => <option key={name}>{name}</option>)}
      </select>)}
      {field('delay', 'Delay (seconds)', (props) => <select {...props} value={form.delay} onChange={(e) => set({ delay: Number(e.target.value) })}>
        {DELAYS.map((seconds) => <option key={seconds} value={seconds}>{seconds}</option>)}
      </select>)}
      {field('tone', 'Tone (Hz)', (props) => <select {...props} value={form.tone ?? ''} onChange={(e) => set({ tone: e.target.value ? Number(e.target.value) : null })}>
        <option value="">None</option>
        {TONES.map((hz) => <option key={hz} value={hz}>{toneText(hz)}</option>)}
      </select>)}
    </div>
    <div className="scanner-checks">
      <label><input type="checkbox" role="switch" checked={form.priority} onChange={(e) => set({ priority: e.target.checked })} /> Priority</label>
      <label><input type="checkbox" role="switch" checked={form.lockout} onChange={(e) => set({ lockout: e.target.checked })} /> Lockout</label>
    </div>
    {form.original?.priority && !form.priority && <p className="secondary scanner-hint">The radio keeps priority here until another channel in bank {bankOf(form.original.index)} takes it, or you clear it in Bearpaw.</p>}
    <div className="imsa-links">
      <button type="submit" className="scanner-primary">{form.original ? 'Done' : 'Add'}</button>
      <button type="button" onClick={onCancel}>Cancel</button>
      {onDelete && <button type="button" className="scanner-delete" onClick={onDelete}>Delete channel</button>}
    </div>
  </form>;
}
