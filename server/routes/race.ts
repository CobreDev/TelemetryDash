// Views of a race (live or finished): header and pace, running order, Chase,
// the data tabs, race control and penalties, and the season's Chase.
import type { Hono } from 'hono';
import { buildCautionsView } from '../../src/cards/cautions.model';
import { buildChaseView } from '../../src/cards/chase.model';
import { buildChaseSeasonView } from '../../src/cards/chaseSeason.model';
import { buildOverviewView, buildPracticeView } from '../../src/cards/overview.model';
import { buildPaceRankings } from '../../src/cards/paceRankings.model';
import { buildPenaltiesView } from '../../src/cards/penalties.model';
import { buildRaceControlView } from '../../src/cards/raceControl.model';
import { buildProjectionView } from '../../src/cards/projection.model';
import { buildRankingsView } from '../../src/cards/rankings.model';
import { buildFuelView, buildLapsView, buildPitRoadView, buildStrategyView, buildTopSpeedView, type Inputs } from '../../src/cards/tabs.model';
import { flagFromFeed } from '../../src/data/nascar/feed';
import { chaseStandings, finishPointsTable } from '../../src/data/nascar/points';
import { replayPaceDataset } from '../../src/data/nascar/replay';
import { etDateKey } from '../../src/data/nascar/weekend';
import { isTemplateEnabled } from '../../src/series/profiles';
import {
  getProfile,
  isLive,
  lapFlagsOf,
  liveChaseEntries,
  orderOf,
  raceLength,
  runningOrder,
  sessionLabel,
  stageEndsOf,
  stageResults,
  stagesComplete,
  withBundle,
} from '../bundle';
import { config } from '../config';
import { liveBundle } from '../sources/nascarLive';
import { chaseRaces } from '../sources/nascarReplay';

/** Data tabs that share one input set: Pit road, Strategy, Fuel, Compare (laps), Fastest driver. */
const TAB_VIEWS = {
  'pit-road': buildPitRoadView,
  strategy: buildStrategyView,
  fuel: buildFuelView,
  laps: buildLapsView,
  'top-speed': (i: Inputs) => buildTopSpeedView(i),
} satisfies Record<string, (i: Inputs) => unknown>;

export function raceRoutes(api: Hono) {
  /** The header and Pace tab. `?limit=10` gives a top-N list. */
  api.get('/series/:id/cards/pace-rankings', async (c) => {
    const profile = getProfile(c.req.param('id'));
    if (!profile) return c.json({ error: 'unknown series' }, 404);
    if (!isTemplateEnabled(profile, 'pace-rankings')) return c.json({ error: 'template disabled for series' }, 404);
    const limit = Number(c.req.query('limit'));
    const opts = limit > 0 ? { limit } : {};
    return withBundle((cc, p, b) => {
      const data = replayPaceDataset(p.id, b.race, b.lapTimes, b.pits, b.atLap, b.track, {
        source: 'live',
        session: isLive(b) && !b.isRace ? b.runName : undefined,
        currentFlag: isLive(b) ? b.currentFlag : undefined,
        lapsToGo: isLive(b) ? b.lapsToGo : undefined,
      });
      // From the day after a finished race (ET), the Overview also shows the next race.
      const showNextRace = !!b.finished && etDateKey(Date.now()) > b.race.race_date.slice(0, 10);
      // Over on the live feed counts too: official results can take a while.
      const final = !!b.finished || (isLive(b) && b.over);
      return cc.json({
        ...buildPaceRankings(data, p, config.attributionHandle, opts),
        updatedAt: isLive(b) ? b.updatedAt : null,
        final,
        // Called on a stage's last lap, a finished race still ended under the checkered.
        ...(final && { flag: 'checkered' }),
        // The day a final result is from.
        raceDate: b.race.race_date.slice(0, 10),
        showNextRace,
        session: sessionLabel(b),
      });
    })(c);
  });

  api.get(
    '/series/:id/overview',
    withBundle((c, profile, b) =>
      c.json(isLive(b) && !b.isRace ? buildPracticeView(b.lapTimes, profile, b.carInfo) : buildOverviewView(orderOf(b), profile, b.atLap, b.carInfo)),
    ),
  );

  api.get(
    '/series/:id/chase',
    withBundle((c, profile, b) => {
      if (!b.livePoints?.some((d) => d.is_in_chase)) return c.json({ error: 'no Chase data for this race' }, 404);
      if (isLive(b)) return c.json(buildChaseView(liveChaseEntries(b), profile));
      if (!b.results) return c.json({ error: 'no results for this race' }, 404);
      const entries = chaseStandings(b.livePoints, finishPointsTable(b.livePoints, b.results), runningOrder(b), stagesComplete(b));
      return c.json(buildChaseView(entries, profile));
    }),
  );

  for (const [path, build] of Object.entries(TAB_VIEWS)) {
    api.get(
      `/series/:id/${path}`,
      withBundle((c, profile, b) =>
        c.json({
          ...build({
            profile,
            lapTimes: b.lapTimes,
            pits: b.pits,
            atLap: b.atLap,
            totalLaps: raceLength(b),
            stageEnds: stageEndsOf(b),
            order: orderOf(b),
            carInfo: b.carInfo,
            live: isLive(b) && b.isRace && !b.over,
          }),
          session: sessionLabel(b),
        }),
      ),
    );
  }

  /** Restart rankings for the race. Races only. */
  api.get(
    '/series/:id/rankings',
    withBundle((c, profile, b) => {
      if (isLive(b) && !b.isRace) return c.json({ error: 'not a race' }, 404);
      const view = buildRankingsView({
        profile,
        lapTimes: b.lapTimes,
        pits: b.pits,
        atLap: b.atLap,
        totalLaps: raceLength(b),
        stageEnds: stageEndsOf(b),
        order: orderOf(b),
      });
      return c.json({ ...view, session: sessionLabel(b) });
    }),
  );

  /** An estimate of where each running car finishes, or why there isn't one. Races only. */
  api.get(
    '/series/:id/projection',
    withBundle((c, profile, b) => {
      if (isLive(b) && !b.isRace) return c.json({ error: 'not a race' }, 404);
      const view = buildProjectionView({
        profile,
        race: b.race,
        lapTimes: b.lapTimes,
        pits: b.pits,
        atLap: b.atLap,
        // A race ended early has nothing left to estimate.
        totalLaps: isLive(b) && b.over ? b.atLap : raceLength(b),
        order: orderOf(b),
      });
      return c.json({ ...view, session: sessionLabel(b) });
    }),
  );

  /** Who each caution helped and caught out, newest first. Races only. */
  api.get(
    '/series/:id/cautions',
    withBundle((c, profile, b) => {
      if (isLive(b) && !b.isRace) return c.json({ error: 'not a race' }, 404);
      const view = buildCautionsView({
        profile,
        lapTimes: b.lapTimes,
        pits: b.pits,
        atLap: b.atLap,
        totalLaps: raceLength(b),
        stageEnds: stageEndsOf(b),
        order: orderOf(b),
        live: isLive(b) && !b.over,
        notes: b.lapNotes,
        currentFlag: isLive(b) ? b.currentFlag : undefined,
      });
      return c.json({ ...view, session: sessionLabel(b) });
    }),
  );

  /** Race notes and flag changes, newest first. Races only. */
  api.get(
    '/series/:id/race-control',
    withBundle((c, _profile, b) => {
      if (isLive(b) && !b.isRace) return c.json({ error: 'not a race' }, 404);
      const finished = isLive(b) ? b.over : b.atLap >= raceLength(b);
      const lapFlags = lapFlagsOf(b);
      // Live, the lap in progress counts too, so a caution shows the moment it's thrown.
      if (isLive(b) && !finished) lapFlags.push(flagFromFeed(b.currentFlag));
      const view = buildRaceControlView(b.lapNotes, lapFlags, isLive(b) ? Infinity : b.atLap, finished ? b.atLap : undefined, {
        cautions: isLive(b) ? b.cautions : undefined,
        stages: stageResults(b),
      });
      return c.json({ ...view, session: sessionLabel(b) });
    }),
  );

  /** Penalties read from the race notes, newest first. Races only. */
  api.get(
    '/series/:id/penalties',
    withBundle((c, profile, b) => {
      if (isLive(b) && !b.isRace) return c.json({ error: 'not a race' }, 404);
      const names = new Map(b.lapTimes.laps.map((car) => [car.Number, car.FullName]));
      const view = buildPenaltiesView(profile.id, b.lapNotes, lapFlagsOf(b, b.atLap + 1), names, isLive(b) ? Infinity : b.atLap);
      return c.json({ ...view, session: sessionLabel(b) });
    }),
  );

  /** The whole Chase: standings (as they run during a Chase race), results by race, points by race. */
  api.get('/series/:id/chase/season', async (c) => {
    const profile = getProfile(c.req.param('id'));
    if (!profile) return c.json({ error: 'unknown series' }, 404);
    try {
      const races = await chaseRaces(profile.id);
      const b = await liveBundle(profile.id);
      const running = b?.isRace && !b.over && races.some((r) => r.race.race_id === b.race.race_id) && b.livePoints?.some((d) => d.is_in_chase);
      const live = running ? { raceId: b.race.race_id, livePoints: b.livePoints!, entries: liveChaseEntries(b) } : undefined;
      return c.json(buildChaseSeasonView(profile, races, live));
    } catch (e) {
      return c.json({ error: `Chase data unavailable: ${(e as Error).message}` }, 503);
    }
  });
}
