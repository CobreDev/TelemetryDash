// Made-up sessions, and a stand-in for ntfy: nothing is sent.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { alertDetector, LEAD_AGAIN, LEAD_HOLD, LOOK_GAP, type AlertCar, type AlertState } from '../src/data/alerts';
import { imsaFlag } from '../src/data/imsa/live';
import { alertSettings, alertWatcher, CAR_ALERT_EXPIRES, CAR_ALERTS_A_DAY, RED_RETRY, saveAlertSettings } from './alerts';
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

  const pitting = race({ cars: [car('10', 1, true), car('31', 2)] });
  const pinned = { enabled: true, pins: { weathertech: ['10', '31'] } };
  /** An ntfy that holds on to one message until it's let go. */
  const stuckOn = (message: string) => {
    const sent: string[] = [];
    let release = () => {};
    const fetcher = (async (_: string, init: { body: string }) => {
      const body = JSON.parse(init.body) as { message: string };
      sent.push(body.message);
      if (body.message === message) await new Promise<void>((resolve) => { release = resolve; });
      return new Response('{}');
    }) as unknown as typeof fetch;
    return { sent, fetcher, release: () => release() };
  };

  it('sends a flag past a stuck car alert, and nothing still waiting once turned off', async () => {
    const { sent, fetcher, release } = stuckOn('#10 is in the pits');
    let state = race();
    const tick = alertWatcher(() => [state], fetcher);
    await saveAlertSettings(pinned);
    await tick(0);
    state = pitting;
    void tick(5_000);
    await vi.waitFor(() => expect(sent).toEqual(['#10 is in the pits']));
    state = race({ cars: [car('10', 1, true), car('31', 2, true)] });
    void tick(10_000);
    state = { ...state, flag: 'red' };
    const done = tick(15_000);
    await vi.waitFor(() => expect(sent).toContain('Red flag'));
    await saveAlertSettings({ enabled: false });
    release();
    await done;
    expect(sent).toEqual(['#10 is in the pits', 'Red flag']);
  });

  it.each(['car', 'red'])('does not try a failed %s alert again once turned off', async (kind) => {
    let tries = 0;
    const fetcher = (async () => {
      tries++;
      await saveAlertSettings({ enabled: false });
      return new Response('', { status: 503 });
    }) as unknown as typeof fetch;
    let state = race();
    const tick = alertWatcher(() => [state], fetcher);
    await saveAlertSettings(pinned);
    await tick(0);
    state = kind === 'car' ? pitting : race({ flag: 'red' });
    await tick(5_000);
    expect(tries).toBe(1);
  }, 10_000);

  it('does not try a failed red again once its session is over', async () => {
    let tries = 0;
    let state = race();
    const fetcher = (async () => {
      tries++;
      state = race({ session: 'Daytona/Practice', isRace: false, flag: null });
      void tick(10_000);
      return new Response('', { status: 503 });
    }) as unknown as typeof fetch;
    const tick = alertWatcher(() => [state], fetcher);
    await saveAlertSettings(pinned);
    await tick(0);
    state = race({ flag: 'red' });
    await tick(5_000);
    expect(tries).toBe(1);
  }, 10_000);

  it('drops a car alert that has waited too long', async () => {
    const { sent, fetcher, release } = stuckOn('#10 is in the pits');
    let state = race();
    const tick = alertWatcher(() => [state], fetcher);
    await saveAlertSettings(pinned);
    await tick(0);
    state = pitting;
    void tick(5_000);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    state = race({ cars: [car('10', 1, true), car('31', 2, true)] });
    void tick(10_000);
    const done = tick(10_000 + CAR_ALERT_EXPIRES + 1);
    release();
    await done;
    expect(sent).toEqual(['#10 is in the pits']);
  });

  it('rings a red once across a restart, and again for the next one', async () => {
    const { sent, fetcher } = ntfy();
    await saveAlertSettings({ enabled: true });
    let state = race({ flag: 'red' });
    await alertWatcher(() => [state], fetcher)(0);
    const restarted = alertWatcher(() => [state], fetcher);
    await restarted(60_000);
    expect(sent.map((a) => a.message)).toEqual(['Red flag']);
    state = race({ flag: 'green' });
    await restarted(65_000);
    state = race({ flag: 'red' });
    await restarted(300_000);
    expect(sent.map((a) => a.message)).toEqual(['Red flag', 'Green flag', 'Red flag']);
    // A red seen long ago says nothing about one now.
    await alertWatcher(() => [state], fetcher)(3600_000);
    expect(sent).toHaveLength(4);
  });

  it('sends no red from a saved session until the feed confirms it', async () => {
    const { sent, fetcher } = ntfy();
    await saveAlertSettings({ enabled: true });
    let state = race({ flag: 'red', confirmed: false });
    const tick = alertWatcher(() => [state], fetcher);
    await tick(0);
    await tick(RED_RETRY);
    expect(sent).toEqual([]);
    state = race({ flag: 'red', confirmed: true });
    await tick(2 * RED_RETRY);
    expect(sent.map((a) => a.message)).toEqual(['Red flag']);
  });

  it('retries a red that never got through, also after a restart, until it has', async () => {
    let down = true;
    let tries = 0;
    const delivered: string[] = [];
    const fetcher = (async (_: string, init: { body: string }) => {
      tries++;
      if (down) return new Response('', { status: 429 });
      delivered.push(JSON.parse(init.body).message);
      return new Response('{}');
    }) as unknown as typeof fetch;
    await saveAlertSettings({ enabled: true });
    const state = race({ flag: 'red' });
    const first = alertWatcher(() => [state], fetcher);
    await first(0);
    await first(5_000);
    expect(tries).toBe(1);
    await first(5_000 + RED_RETRY);
    expect(tries).toBe(2);
    down = false;
    const restarted = alertWatcher(() => [state], fetcher);
    await restarted(2 * RED_RETRY);
    await restarted(4 * RED_RETRY);
    expect(delivered).toEqual(['Red flag']);
  });

  it('sends a red that an outage of over ten minutes kept from getting through', async () => {
    let down = true;
    const delivered: string[] = [];
    const fetcher = (async (_: string, init: { body: string }) => {
      if (down) throw new Error('offline');
      delivered.push(JSON.parse(init.body).message);
      return new Response('{}');
    }) as unknown as typeof fetch;
    await saveAlertSettings({ enabled: true });
    // The same detector throughout: the outage is the internet's, and the red goes unseen.
    let states = [race({ flag: 'red' })];
    const tick = alertWatcher(() => states, fetcher);
    await tick(0);
    states = [];
    await tick(5_000);
    down = false;
    states = [race({ flag: 'red' })];
    await tick(12 * 60_000);
    expect(delivered).toEqual(['Red flag']);
  });

  /** An ntfy that fails as `failure` says until it is cleared. */
  const unreliable = () => {
    const feed = { failure: null as null | 'offline' | 'timeout' | 'refused', tries: 0, delivered: [] as string[] };
    const fetcher = (async (_: string, init: { body: string }) => {
      feed.tries++;
      if (feed.failure === 'offline') throw new Error('offline');
      if (feed.failure === 'timeout') throw new DOMException('timed out', 'TimeoutError');
      if (feed.failure === 'refused') return new Response('', { status: 429 });
      feed.delivered.push(JSON.parse(init.body).message);
      return new Response('{}');
    }) as unknown as typeof fetch;
    return { feed, fetcher };
  };

  it('keeps a red that has not got through over a brief green', async () => {
    const { feed, fetcher } = unreliable();
    await saveAlertSettings({ enabled: true, kinds: ['red'] });
    let state = race();
    const tick = alertWatcher(() => [state], fetcher);
    await tick(0);
    feed.failure = 'refused';
    state = race({ flag: 'red' });
    await tick(5_000);
    feed.failure = null;
    state = race({ flag: 'green' });
    await tick(10_000);
    state = race({ flag: 'red' });
    await tick(40_000);
    await tick(5_000 + RED_RETRY);
    expect(feed.delivered).toEqual(['Red flag']);
  });

  it('drops an undelivered red once the green has really stood', async () => {
    const { feed, fetcher } = unreliable();
    await saveAlertSettings({ enabled: true, kinds: ['red'] });
    let state = race({ flag: 'red' });
    const tick = alertWatcher(() => [state], fetcher);
    feed.failure = 'refused';
    await tick(0);
    feed.failure = null;
    state = race({ flag: 'green' });
    // Nothing goes out while it isn't red, however due the retry is.
    for (let at = 5_000; at <= 105_000; at += 5_000) await tick(at);
    expect(feed.delivered).toEqual([]);
    expect(JSON.parse(await readFile(join(dir, 'alerts-sent.json'), 'utf8')).reds).toEqual({});
  });

  it('slows a red that keeps timing out, also over a restart', async () => {
    const { feed, fetcher } = unreliable();
    await saveAlertSettings({ enabled: true });
    feed.failure = 'timeout';
    const state = race({ flag: 'red' });
    const first = alertWatcher(() => [state], fetcher);
    await first(0);
    const restarted = alertWatcher(() => [state], fetcher);
    for (let i = 1; i <= 5; i++) await restarted(i * RED_RETRY);
    // Three quick tries, then one every five minutes: a dead connection times out too.
    const quick = feed.tries;
    expect(quick).toBeLessThanOrEqual(4);
    await restarted(5 * RED_RETRY + 30_000);
    expect(feed.tries).toBe(quick);
    feed.failure = null;
    await restarted(11 * RED_RETRY);
    await restarted(17 * RED_RETRY);
    expect(feed.delivered).toEqual(['Red flag']);
  }, 15_000);

  it.each(['refused', 'offline'] as const)('keeps retrying a red that was %s, then delivers it once', async (failure) => {
    const { feed, fetcher } = unreliable();
    await saveAlertSettings({ enabled: true });
    feed.failure = failure;
    const state = race({ flag: 'red' });
    const tick = alertWatcher(() => [state], fetcher);
    for (let i = 0; i < 5; i++) await tick(i * RED_RETRY);
    expect(feed.tries).toBeGreaterThanOrEqual(5);
    feed.failure = null;
    await tick(5 * RED_RETRY);
    await tick(6 * RED_RETRY);
    expect(feed.delivered).toEqual(['Red flag']);
  }, 15_000);

  it('keeps the day\'s car alert count over a restart', async () => {
    const { sent, fetcher } = ntfy();
    await saveAlertSettings(pinned);
    let state = race();
    const full = async () => {
      await writeFile(join(dir, 'alerts-sent.json'), JSON.stringify({ cars: Array.from({ length: CAR_ALERTS_A_DAY }, () => 1_000), reds: {} }));
    };
    await full();
    const tick = alertWatcher(() => [state], fetcher);
    await tick(2_000);
    state = pitting;
    await tick(7_000);
    expect(sent).toEqual([]);
  });

  it('keeps both of two settings changes made at once, and nothing from one that failed to save', async () => {
    await alertSettings();
    await Promise.all([saveAlertSettings({ enabled: true }), saveAlertSettings({ kinds: ['red'] })]);
    expect(await alertSettings()).toMatchObject({ enabled: true, kinds: ['red'] });

    // A folder where the file goes makes the write fail.
    await rm(join(dir, 'alerts.json'));
    await mkdir(join(dir, 'alerts.json'));
    await expect(saveAlertSettings({ enabled: false })).rejects.toThrow();
    expect(await alertSettings()).toMatchObject({ enabled: true });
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
