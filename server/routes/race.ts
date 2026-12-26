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
  type Bundle,
} from '../bundle';
import type { SeriesProfile } from '../../src/series/types';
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

/** A race-only view of the bundle, labelled with the session it came from. */
const racesOnly = (view: (profile: SeriesProfile, b: Bundle) => object) =>
  withBundle((c, profile, b) =>
    isLive(b) && !b.isRace ? c.json({ error: 'not a race' }, 404) : c.json({ ...view(profile, b), session: sessionLabel(b) }));

/** The inputs the race-only views share. */
const raceInputs = (profile: SeriesProfile, b: Bundle) =>
  ({ profile, lapTimes: b.lapTimes, pits: b.pits, atLap: b.atLap, totalLaps: raceLength(b), order: orderOf(b) });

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
      const session = sessionLabel(b);
      // Over on the live feed counts too: official results can take a while.
      const final = session.state === 'final';
      return cc.json({
        ...buildPaceRankings(data, p, config.attributionHandle, opts),
        // Which session this is, so the header doesn't put another one's flag over it.
        raceId: b.race.race_id,
        runName: isLive(b) ? b.runName : undefined,
        updatedAt: isLive(b) ? b.updatedAt : null,
        final,
        // The day a final result is from.
        raceDate: b.race.race_date.slice(0, 10),
        showNextRace,
        session,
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
  api.get('/series/:id/rankings', racesOnly((profile, b) => buildRankingsView({ ...raceInputs(profile, b), stageEnds: stageEndsOf(b) })));

  /** An estimate of where each running car finishes, or why there isn't one. Races only. */
  api.get('/series/:id/projection', racesOnly((profile, b) => buildProjectionView({ ...raceInputs(profile, b), race: b.race })));

  /** Who each caution helped and caught out, newest first. Races only. */
  api.get(
    '/series/:id/cautions',
    racesOnly((profile, b) =>
      buildCautionsView({
        ...raceInputs(profile, b),
        stageEnds: stageEndsOf(b),
        live: isLive(b) && !b.over,
        notes: b.lapNotes,
        currentFlag: isLive(b) ? b.currentFlag : undefined,
      })),
  );

  /** Race notes and flag changes, newest first. Races only. */
  api.get(
    '/series/:id/race-control',
    racesOnly((_profile, b) => {
      const finished = b.atLap >= raceLength(b);
      const lapFlags = lapFlagsOf(b);
      // Live, the lap in progress counts too, so a caution shows the moment it's thrown.
      if (isLive(b) && !finished) lapFlags.push(flagFromFeed(b.currentFlag));
      return buildRaceControlView(b.lapNotes, lapFlags, isLive(b) ? Infinity : b.atLap, finished ? b.atLap : undefined, {
        cautions: isLive(b) ? b.cautions : undefined,
        stages: stageResults(b),
      });
    }),
  );

  /** Penalties read from the race notes, newest first. Races only. */
  api.get(
    '/series/:id/penalties',
    racesOnly((profile, b) => {
      const names = new Map(b.lapTimes.laps.map((car) => [car.Number, car.FullName]));
      return buildPenaltiesView(profile.id, b.lapNotes, lapFlagsOf(b, b.atLap + 1), names, isLive(b) ? Infinity : b.atLap);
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
