import type { StatusLine } from '../format/format';
import type { RaceProgress } from '../format/format';
import type { StatusFlag } from '../cards/paceRankings.model';

export const FLAG_LABEL: Record<StatusFlag, string> = {
  green: 'Green flag',
  yellow: 'Caution',
  red: 'Red flag',
  white: 'White flag',
  checkered: 'Checkered flag',
  'stage-green': 'End of stage',
  'stage-yellow': 'End of stage under caution',
  none: 'No flag',
};

/**
 * The scoreboard: a band in the flag's color naming the flag and stage, over the laps to go in
 * the largest type on the page. Practice and qualifying show laps run; a finished race only
 * the band.
 */
export function RaceStatus({ lines, flag, progress, final, stale }: {
  lines: StatusLine[]; flag: StatusFlag; progress: RaceProgress | null; final?: boolean; stale?: boolean;
}) {
  if (lines.length === 0 && !final) return null;
  // A race can be final short of its distance: show the laps it ran, not laps to go.
  const done = !!progress && (final || progress.lap >= progress.totalLaps);
  // Practice and qualifying have one line: the session and "N laps".
  const session = progress || final ? undefined : lines[0];
  const stage = progress && !done && progress.stage !== null ? lines[0] : undefined;
  const label = final ? 'Final' : stale ? `Out of date · last: ${FLAG_LABEL[flag]}` : FLAG_LABEL[flag];
  const detail = stage ?? session;
  return (
    <div className="scoreboard" role="group" aria-label={`Race status, ${label}`}>
      <div className="flag-band" data-flag={final ? 'checkered' : stale ? 'stale' : flag}>
        <strong>{label}</strong>
        {detail && <span>{detail.label}{stage && <> · <ScoreValue value={stage.value} /></>}</span>}
      </div>
      {progress && (
        <p className="score-clock">
          <b>{done ? progress.lap : progress.lapsToGo}</b>
          <span className="score-unit">{done ? 'laps run' : `${progress.lapsToGo === 1 ? 'lap' : 'laps'} to go`}</span>
          <span className="score-lap">Lap <ScoreValue value={`${progress.lap}|${progress.totalLaps}`} /></span>
        </p>
      )}
      {session && (
        <p className="score-clock">
          <b>{session.value.split(' ')[0]}</b>
          <span className="score-unit">{session.value.split(' ')[1]} run</span>
        </p>
      )}
    </div>
  );
}

/** "54|85" with a dimmed separator. */
function ScoreValue({ value }: { value: string }) {
  const [now, total] = value.split('|');
  return total === undefined ? <>{value}</> : <>{now}<span className="race-status-sep">|</span>{total}</>;
}
