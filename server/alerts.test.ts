// Made-up sessions, and a stand-in for ntfy: nothing is sent.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { alertDetector, LEAD_AGAIN, LEAD_HOLD, LOOK_GAP, type AlertCar, type AlertState } from '../src/data/alerts';
import { imsaFlag } from '../src/data/imsa/live';
import { alertSettings, alertWatcher, saveAlertSettings } from './alerts';
import { app } from './app';
import { config } from './config';

const car = (number: string, classPosition: number, inPit = false): AlertCar => ({ number, classId: 'GTP', classPosition, inPit });
const race = (patch: Partial<AlertState> = {}): AlertState => ({
  seriesId: 'weathertech', session: 'Daytona/Race', isRace: true, flag: 'green', asOf: 0, cars: [car('10', 1), car('31', 2)], ...patch,
});

/** Looks at each state five seconds apart and returns what each look raised. */
function run(states: AlertState[], pins = ['10', '31'], step = 5_000) {
  const look = alertDetector();
  return states.map((state, i) => look({ ...state, asOf: state.asOf || i + 1 }, new Set(pins), i * step).map((alert) => alert.text));
}

describe('what raises an alert', () => {
  it('reports a red flag and the green after it once, and no start', () => {
    const flags = ['yellow', 'green', 'red', 'red', null, 'yellow', 'green', 'green'] as const;
    expect(run(flags.map((flag) => race({ flag })), [], 30_000).flat()).toEqual(['Green flag', 'Red flag', 'Green flag']);
    expect(run([race({ flag: null }), race()]).flat()).toEqual([]);
  });

  it('reports a pinned car going into the pits, only in a race and not for a flicker', () => {
    const inPits = race({ cars: [car('10', 1, true), car('31', 2)] });
    expect(run([race(), inPits, inPits, race(), inPits]).flat()).toEqual(['#10 is in the pits']);
    expect(run([race(), inPits], ['31']).flat()).toEqual([]);
    expect(run([race({ isRace: false }), { ...inPits, isRace: false }]).flat()).toEqual([]);
    expect(run([race({ flag: 'red' }), { ...inPits, flag: 'red' }]).flat()).toEqual(['Red flag']);
  });

  it('reports a class lead once it has held', () => {
    const swapped = race({ cars: [car('31', 1), car('10', 2)] });
    const holding = Array.from({ length: LEAD_HOLD / 5_000 + 3 }, () => swapped);
    expect(run([race(), ...holding]).flat()).toEqual(['#31 took the GTP lead']);
    expect(run([race(), ...holding], ['10']).flat()).toEqual(['#10 lost the GTP lead']);
    expect(run([race(), swapped, race(), race()]).flat()).toEqual([]);
  });

  it('waits for a newer feed update and reports one car\'s lead only now and then', () => {
    const swapped = race({ cars: [car('31', 1), car('10', 2)] });
    const stuck = Array.from({ length: 12 }, () => ({ ...swapped, asOf: 7 }));
    expect(run([race(), ...stuck]).flat()).toEqual([]);
    const trading = Array.from({ length: 40 }, (_, i) => (Math.floor(i / 6) % 2 ? race() : swapped));
    expect(run([race(), ...trading], ['10']).flat()).toEqual(['#10 lost the GTP lead']);
  });

  it('reports a red flag on a first look, after a restart', () => {
    expect(run([race({ flag: 'red' }), race({ flag: 'red' })]).flat()).toEqual(['Red flag']);
  });

  it('reports a retaken or lost lead once it has held, inside the repeat guard', () => {
    const swapped = race({ cars: [car('31', 1), car('10', 2)] });
    const times = (state: AlertState, ms: number) => Array.from({ length: ms / 5_000 + 2 }, () => state);
    // #10 loses it (said), retakes it (said once it has really held), then loses it briefly and retakes it.
    const states = [race(), ...times(swapped, LEAD_HOLD), ...times(race(), LEAD_AGAIN), ...times(swapped, LEAD_HOLD), ...times(race(), LEAD_AGAIN)];
    expect(run(states, ['10']).flat()).toEqual(['#10 lost the GTP lead', '#10 took the GTP lead']);
    const soon = [race(), ...times(swapped, LEAD_HOLD), ...times(race(), LEAD_AGAIN - 20_000)];
    expect(run(soon, ['10']).flat()).toEqual(['#10 lost the GTP lead']);
  });

  it('does not repeat a red flag left over from before a restart, but reports a current one', () => {
    const at = 24 * 3600_000;
    const red = (changedAt: number) => race({ flag: 'red', changedAt });
    const look = alertDetector();
    expect(look(red(at - 3600_000), new Set(), at)).toEqual([]);
    expect(look(race({ flag: null }), new Set(), at + 5_000)).toEqual([]);
    // The feed turns out to be showing it now.
    expect(look(red(at + 10_000), new Set(), at + 10_000).map((a) => a.text)).toEqual(['Red flag']);
    // Once seen, an unchanging feed doesn't matter.
    expect(alertDetector()(red(at - 60_000), new Set(), at)).toHaveLength(1);
  });

  it('reports the green that ends a left-over red', () => {
    const at = 24 * 3600_000;
    const look = alertDetector();
    look(race({ flag: 'red', changedAt: at - 3600_000 }), new Set(), at);
    expect(look(race({ flag: 'green' }), new Set(), at + 5_000).map((a) => a.text)).toEqual(['Green flag']);
  });

  it('reports a retake that had held when the race finished', () => {
    const swapped = race({ cars: [car('31', 1), car('10', 2)] });
    const times = (state: AlertState, ms: number) => Array.from({ length: ms / 5_000 + 2 }, () => state);
    const states = [race(), ...times(swapped, LEAD_HOLD), ...times(race(), LEAD_HOLD + 20_000), race({ flag: 'checkered' })];
    expect(run(states, ['10']).flat()).toEqual(['#10 lost the GTP lead', '#10 took the GTP lead']);
  });

  it('reads IMSA flag words one way', () => {
    expect(['Checkered', 'Red', 'FCY', 'Caution', 'Full Course Yellow', 'White', 'Green', '', null].map(imsaFlag))
      .toEqual(['checkered', 'red', 'yellow', 'yellow', 'yellow', 'white', 'green', null, null]);
  });

  it('starts over after a new session or a long gap', () => {
    const look = alertDetector();
    const pins = new Set<string>();
    const inPits = [car('10', 1, true)];
    look(race(), new Set(['10']), 0);
    expect(look(race({ cars: inPits }), new Set(['10']), LOOK_GAP + 1)).toEqual([]);
    look(race({ flag: 'yellow' }), pins, LOOK_GAP + 2);
    expect(look(race({ session: 'Daytona/Practice', flag: 'green' }), pins, LOOK_GAP + 3)).toEqual([]);
  });
});

describe('sending alerts', () => {
  let dir: string;
  const realDir = config.dataDir;
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'td-alerts-')); config.dataDir = dir; });
  afterEach(async () => { config.dataDir = realDir; await rm(dir, { recursive: true, force: true }); });

  const ntfy = () => {
    const sent: { topic: string; title: string; message: string }[] = [];
    const fetcher = (async (_: string, init: { body: string }) => {
      sent.push(JSON.parse(init.body));
      return new Response('{}');
    }) as unknown as typeof fetch;
    return { sent, fetcher };
  };

  it('sends only what was asked for, to the saved topic', async () => {
    const { sent, fetcher } = ntfy();
    let state = race();
    const tick = alertWatcher(() => [state], fetcher);
    await tick(0);
    state = race({ flag: 'red' });
    await tick(5_000);
    expect(sent).toEqual([]);

    const { topic } = await saveAlertSettings({ enabled: true, kinds: ['green'] });
    state = race({ flag: 'green' });
    await tick(10_000);
    state = race({ flag: 'red' });
    await tick(200_000);
    expect(sent).toMatchObject([{ topic, title: 'IMSA', message: 'Green flag' }]);
  });

  it('starts again from a damaged settings file', async () => {
    await writeFile(join(dir, 'alerts.json'), '{"topic":');
    expect((await alertSettings()).enabled).toBe(false);
    expect(await saveAlertSettings({ enabled: true })).toMatchObject({ enabled: true });
  });

  it('keeps its settings, ignores junk and keeps the topic', async () => {
    const before = await alertSettings();
    const res = await app.request('/api/v1/alerts', {
      method: 'PUT',
      body: JSON.stringify({ enabled: true, kinds: ['pit', 'nonsense'], topic: 'mine', pins: { weathertech: ['023', 'x'], other: ['1'] } }),
    });
    expect(await res.json()).toMatchObject({ enabled: true, kinds: ['pit'], topic: before.topic, pins: { weathertech: ['023'], cup: [] } });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect((await app.request('/api/v1/alerts', { method: 'PUT', body: 'no' })).status).toBe(400);
  });
});
