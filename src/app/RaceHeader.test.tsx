import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { LiveStatus } from './api';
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
