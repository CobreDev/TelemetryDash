// The flag periods of one IMSA session, as far as this server saw them. IMSA's feed only has
// the flag now, so the history is built from each look at it, live or replayed from recordings.
import { imsaFlag, toLive, type FeedResults, type FeedSession, type ImsaFlag } from '../../src/data/imsa/live';

export interface FlagPeriod {
  flag: ImsaFlag;
  /** Epoch ms of the first look that showed it. */
  from: number;
  /** When the next one was first seen; null while it is the latest. */
  to: number | null;
  /** Nothing was seen for a while before this began: it may have started earlier. */
  gapBefore: boolean;
}

/** Looks further apart than this may have missed a flag coming and going. */
export const FLAG_GAP = 5 * 60_000;

export function flagTracker() {
  const periods: FlagPeriod[] = [];
  let heardAt = -Infinity;
  return {
    /** `at` is when the flag file changed; `heard` when the feed last answered for it. */
    observe(results: FeedResults, session: FeedSession | null, at: number, heard = at) {
      const flag = imsaFlag(toLive(results, session, at).flag);
      if (!flag || heard < heardAt) return;
      const gap = heard - heardAt > FLAG_GAP;
      heardAt = heard;
      const last = periods.at(-1);
      // After a gap the same flag is a new period: another may have come and gone.
      if (last?.flag === flag && !gap) return;
      const from = last ? Math.max(at, last.from) : at;
      if (last) last.to = from;
      periods.push({ flag, from, to: null, gapBefore: gap });
    },
    periods: (): FlagPeriod[] => periods.map((period) => ({ ...period })),
  };
}

export type FlagTracker = ReturnType<typeof flagTracker>;
