// node scripts/balance.mjs : how often things happen, for tuning payouts.
import * as g from '../game.js';
import { chooseSlip, choosePlant, chooseStunt } from '../bot.js';
import { REVEAL, showTime } from '../public/shared.js';
let ms = 0;
const N = Number(process.argv[2]) || 400;
const stat = { races: 0, flips: 0, falls: 0, placed: 0, places: Array.from({ length: 4 }, () => [0, 0, 0, 0]) };
const pay = {}; const side = {}; const finals = []; let spread = 0;
for (let t = 0; t < N; t++) {
  const game = g.createGame();
  for (let i = 0; i < 5; i++) g.addPlayer(game, `${i}`, `${i}`, true);
  g.start(game);
  while (game.phase !== 'final') {
    if (game.phase === 'bet') g.bet(game, g.turnOf(game), chooseSlip(g.viewFor(game, g.turnOf(game)), 15));
    else if (game.phase === 'plant') game.players.forEach((_, i) => g.plant(game, i, choosePlant(g.viewFor(game, i))));
    else if (game.phase === 'race') {
      const i = stat.flips % 5;
      const s = game.race.seq > 3 && chooseStunt(g.viewFor(game, i));
      if (s?.type === 'fire') g.fire(game, i, s.target);
      if (s?.type === 'thump') g.thump(game, i, s.d);
      g.advance(game);
      stat.flips++;
      ms += REVEAL + 450 + showTime(game.race.events);
    }
    else {
      const { race } = game; stat.races++;
      stat.falls += race.falls; stat.placed += race.placed;
      race.racers.forEach((x, i) => stat.places[i][x.out ? 3 : Math.min(game.result.indexOf(i), 3)]++);
      for (const [k, s] of Object.entries(g.SIDE)) side[k] = (side[k] ?? 0) + (s.test(race) ? 1 : 0);
      for (const s of game.market) if (s.owner !== null) { const k = s.side ?? `tier${s.tier}`; (pay[k] ??= []).push(s.paid / game.raceNo); }
      game.players.forEach((_, i) => g.ready(game, i));
    }
  }
  const c = game.players.map((p) => p.coins); finals.push(...c); spread += Math.max(...c) - Math.min(...c);
}
const avg = (a) => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(2);
console.log('seconds/race', (ms / stat.races / 1000).toFixed(0), 'flips/race', (stat.flips / stat.races).toFixed(1), 'falls', (stat.falls / stat.races).toFixed(2), 'finishers', (stat.placed / stat.races).toFixed(2));
console.log('places by racer [1,2,3,else]%', stat.places.map((p) => p.map((n) => Math.round((n / stat.races) * 100)).join('/')).join('  '));
console.log('side bets hit %', Object.fromEntries(Object.entries(side).map(([k, n]) => [k, Math.round((n / stat.races) * 100)])));
console.log('avg pay when bought', Object.fromEntries(Object.entries(pay).map(([k, a]) => [k, `${avg(a)} x${a.length}`])));
console.log('final coins avg', avg(finals), 'spread', (spread / N).toFixed(1));
