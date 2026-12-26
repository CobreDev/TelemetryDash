import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { LiveStatus } from './api';
import { setFailing } from './freshness';
import { RaceHeader } from './RaceHeader';

const card = {
  header: { raceName: 'Coke 600', venue: 'Charlotte' }, statusLines: [{ label: 'Stage 3', value: '1' }], flag: 'red' as const, progress: { lap: 100, totalLaps: 400, lapsToGo: 300, stage: 3 },
  flagSegments: [], stageEnds: [], final: false, updatedAt: Date.now() - 8 * 3600_000,
} as never;
const live = { seriesId: 'cup', active: true } as LiveStatus;
const header = (status: LiveStatus | null, stale = false) =>
  renderToStaticMarkup(<RaceHeader seriesId="cup" card={card} cardError={null} live={status} stale={stale} age={4000} />);

describe('race header for an unfinished session', () => {
  it('is live with its age while the session runs', () => {
    expect(header(live)).toContain('Live');
    expect(header(live)).toContain('Updated 4s ago');
  });

  it('is out of date, with its age, once the server no longer counts it as running', () => {
    const html = header({ ...live, active: false });
    expect(html).toContain('Out of date · last: Red flag');
    expect(html).toContain('Updated 4s ago');
    expect(html).not.toContain('>Live<');
  });

  it('keeps an age when the server is on another series', () => {
    expect(header({ ...live, seriesId: 'truck' })).toContain('Updated 8h ago');
  });

  it('claims nothing before the first live answer', () => {
    expect(header(null)).not.toContain('Out of date');
  });
});

describe('race header while a session runs', () => {
  const running = (flag: number) => ({ ...live, flag }) as LiveStatus;

  it("shows the session's flag as soon as it changes, ahead of the card", () => {
    expect(header(running(2))).toContain('Caution');
    expect(header(running(2))).not.toContain('Red flag');
  });

  it('keeps that flag as the last one once the connection drops', () => {
    expect(header(running(2), true)).toContain('Out of date · last: Caution');
  });

  it('is out of date, with that age, once a view has stopped refreshing', () => {
    const view = {};
    setFailing(view, Date.now() - 120_000);
    const html = header(running(1));
    setFailing(view, null);
    expect(html).toContain('Out of date');
    expect(html).toContain('Updated 2m ago');
  });

  it('rides out one missed refresh', () => {
    const view = {};
    // Asked a minute ago: one refresh timed out and the next is due.
    setFailing(view, Date.now() - 60_000);
    const html = header(running(1));
    setFailing(view, null);
    expect(html).not.toContain('Out of date');
  });
});

describe('race header when the session changes before the card does', () => {
  const show = (cardPatch: object, status: object) => renderToStaticMarkup(
    <RaceHeader seriesId="cup" card={{ ...(card as object), ...cardPatch } as never} cardError={null} live={{ ...live, ...status } as LiveStatus} stale={false} age={4000} />,
  );

  it('keeps another session’s flag off the card', () => {
    const practice = { raceId: 7, runName: 'Practice', flag: 'green' };
    const html = show(practice, { raceId: 7, runName: 'Race', flag: 3 });
    expect(html).not.toContain('Red flag');
    expect(html).toContain('Out of date');
    expect(show(practice, { raceId: 7, runName: 'Practice', flag: 3 })).toContain('Red flag');
  });

  it('shows the finish over a stage’s flag', () => {
    expect(show({ flag: 'stage-green' }, { flag: 9 })).toContain('Checkered flag');
  });
});
