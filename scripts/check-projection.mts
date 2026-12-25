// How far off the projected finish is, on a season's finished points races, against simply
// taking the running order. Files come from NASCAR once and are kept under DATA_DIR.
//   DATA_DIR=/some/spare/folder npx tsx scripts/check-projection.mts 2025
import { type FeedLapTimes, type FeedPitStop, type FeedRace, type FeedWeekendRace, NO_TIME } from '../src/data/nascar/feed';
import { buildOverview, postedResults } from '../src/data/nascar/overview';
import { finishRange, noProjection, PROJECT_FROM, projectFinish, rangeBand } from '../src/data/nascar/projection';
import { BASE, cachedJson } from '../server/sources/nascarReplay';

const year = Number(process.argv[2]);
const STEPS = [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95];

interface Miss { race: string; plate: boolean; date: string; step: number; model: number; order: number; projected: number; in: boolean; band: string }
const misses: Miss[] = [];
let used = 0;
const skipped: string[] = [];

/** The race as it stood just before the leader finished the lap after `lap`: nothing later is used. */
function asOf(lapTimes: FeedLapTimes, lap: number) {
  const cars = lapTimes.laps.map((car) => {
    const byLap = new Map(car.Laps.map((l) => [l.Lap, l]));
    const elapsed = [0];
    for (let n = 1; ; n++) {
      const time = byLap.get(n)?.LapTime;
      if (!time || time >= NO_TIME) break;
      elapsed.push(elapsed[n - 1]! + time);
    }
    return { car, byLap, elapsed };
  });
  const leader = cars.find((c) => c.byLap.get(lap)?.RunningPos === 1);
  const now = leader?.elapsed[lap + 1];
  if (now === undefined) return null;
  return {
    flags: lapTimes.flags.filter((f) => f.LapsCompleted <= lap),
    laps: cars.map(({ car, elapsed }) => ({ ...car, Laps: car.Laps.filter((l) => l.Lap === 0 || (l.Lap <= lap && (elapsed[l.Lap] ?? Infinity) < now)) })),
  };
}

for (const feed of [1, 2, 3]) {
  const list = await cachedJson<Record<string, FeedRace[]>>(`${year}/race_list_basic.json`, `${BASE}/${year}/race_list_basic.json`, 86_400_000);
  for (const race of (list[`series_${feed}`] ?? []).filter((r) => (r.race_type_id ?? 1) === 1)) {
    const dir = `${year}/${feed}/${race.race_id}`;
    const file = <T,>(name: string) => cachedJson<T>(`${dir}/${name}`, `${BASE}/${dir}/${name}`).catch(() => undefined);
    const lapTimes = await file<FeedLapTimes>('lap-times.json');
    const pits = await file<FeedPitStop[]>('live-pit-data.json');
    const weekend = await file<{ weekend_race: FeedWeekendRace[] }>('weekend-feed.json');
    const results = lapTimes && postedResults(weekend?.weekend_race[0], 0);
    const ran = results?.find((r) => r.finishing_position === 1)?.laps_completed;
    // As the server has it during the race: the scheduled distance, not how far the race went.
    const total = race.scheduled_laps;
    if (!lapTimes?.laps.length || !results || !ran || !total) {
      skipped.push(`${race.race_name.trim()} (files)`);
      continue;
    }
    let any = false;
    for (const step of STEPS) {
      const lap = Math.round(total * step);
      // Cut short before this point: the race was over, so nothing was being projected.
      if (lap >= ran) continue;
      const seen = asOf(lapTimes, lap);
      if (!seen) continue;
      const known = (pits ?? []).filter((p) => p.lap_count > 0 && (p.leader_lap ?? p.lap_count) <= lap);
      const feedOrder = new Map(seen.laps.map((c) => [c.Number, { position: c.Laps.at(-1)?.RunningPos || 99 }]));
      const order = buildOverview(seen, known, lap, new Set(), feedOrder);
      const projected = projectFinish(order, seen, known, lap, total);
      if (!projected) continue;
      any = true;
      const finish = new Map([...results].sort((a, b) => a.finishing_position - b.finishing_position).map((r, i) => [r.car_number, i + 1]));
      for (const car of projected) {
        const at = finish.get(car.carNumber);
        if (!at) continue;
        const [low, high] = finishRange(car.projected, lap, total, order.length);
        misses.push({ race: dir, plate: noProjection(race, 0, total) !== 'too-early', date: race.race_date, step, model: at - car.projected, order: at - car.position, projected: car.projected, in: at >= low && at <= high, band: rangeBand(car.projected, lap, total) });
      }
    }
    if (any) used++;
    else skipped.push(`${race.race_name.trim()} (red flag without lap times)`);
  }
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : NaN);
/** The mean over races of each race's mean miss, so a big field doesn't count more. */
const byRace = (list: Miss[], of: 'model' | 'order') => mean([...Map.groupBy(list, (m) => m.race).values()].map((l) => mean(l.map((m) => Math.abs(m[of])))));
const quantile = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))]!;

console.log(`${year}: ${used} races used; left out: ${skipped.join(', ') || 'none'}`);
for (const plate of [false, true]) {
  console.log(plate ? '\nRestrictor-plate races (never projected)' : '\nOther tracks');
  console.log('run   races  miss  running order  in range  winner');
  for (const step of STEPS) {
    const list = misses.filter((m) => m.plate === plate && m.step === step);
    if (!list.length) continue;
    const races = new Set(list.map((m) => m.race)).size;
    const winner = (list.filter((m) => m.projected === 1 && m.model === 0).length / races) * 100;
    console.log(`${step * 100}%`.padEnd(6), String(races).padEnd(6), byRace(list, 'model').toFixed(2).padEnd(6), byRace(list, 'order').toFixed(2).padEnd(14), `${(mean(list.map((m) => +m.in)) * 100).toFixed(0)}%`.padEnd(9), `${winner.toFixed(0)}%`);
  }
}
const shown = misses.filter((m) => !m.plate && m.step >= PROJECT_FROM);
const gains = [...Map.groupBy(shown, (m) => m.race).values()].map((l) => mean(l.map((m) => Math.abs(m.order) - Math.abs(m.model))));
const spread = Math.sqrt(mean(gains.map((g) => (g - mean(gains)) ** 2)) / gains.length) * 1.96;
console.log(`\nWhere shown: ${byRace(shown, 'model').toFixed(2)} places off; running order ${byRace(shown, 'order').toFixed(2)}. Better by ${mean(gains).toFixed(2)} ± ${spread.toFixed(2)}, in ${gains.filter((g) => g > 0).length} of ${gains.length} races. ${(mean(shown.map((m) => +m.in)) * 100).toFixed(0)}% of cars finished in their range.`);
console.log('10th and 90th percentile of finish less projection, by band:');
for (const [band, list] of [...Map.groupBy(shown, (m) => m.band)].sort()) console.log(` ${band.padEnd(12)} ${quantile(list.map((m) => m.model), 0.1)} ${quantile(list.map((m) => m.model), 0.9)}  (${list.length}, ${(mean(list.map((m) => +m.in)) * 100).toFixed(0)}% in range)`);
