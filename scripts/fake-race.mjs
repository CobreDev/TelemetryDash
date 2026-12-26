// A made-up IMSA race for trying alerts. Run it, then start the server with
// IMSA_FEED_URL=http://localhost:9099/ and a spare DATA_DIR, so nothing real is mixed with it.
//   node scripts/fake-race.mjs [pinned car, default 10]
// Pin that car first. Over three minutes it pits, loses the class lead, then a red and a
// green flag follow: four alerts, once each. The clock starts when the server first asks.
import { createServer } from 'node:http';

const mine = process.argv[2] ?? '10';
const other = mine === '31' ? '10' : '31';
let start;

function at(seconds) {
  const lost = seconds >= 70;
  const car = (position, number, extra) => ({
    A: position, N: number, C: 'GTP', PIC: position, F: 'Test Driver', L: 10, PS: 0, P: 0,
    DIC: position === 1 ? '--.---' : '1.200', GIC: position === 1 ? '--.---' : '1.200', ...extra,
  });
  const pitting = { P: seconds >= 30 && seconds < 50 ? 1 : 0 };
  return {
    RaceResults: {
      R: 1, S: 'WeatherTech Championship - Race', E: 'Made-up race',
      B: lost ? [car(1, other), car(2, mine, pitting)] : [car(1, mine, pitting), car(2, other)],
    },
    SessionInfo: { R: 1, F: seconds >= 120 && seconds < 150 ? 'Red' : 'Green', TR: '01:00:00' },
  };
}

createServer((request, response) => {
  start ??= Date.now();
  const name = request.url.includes('RaceResults') ? 'RaceResults' : 'SessionInfo';
  const body = JSON.stringify(at((Date.now() - start) / 1000)[name]);
  response.writeHead(200, { 'last-modified': new Date().toUTCString() });
  response.end(`cb(${body});`);
}).listen(9099, () => console.log(`Made-up race on :9099, car ${mine}`));
