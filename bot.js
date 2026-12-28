// Bots know what a player knows: the form guide, the open slips and their own secret card.
import { randomInt } from 'node:crypto';
import { flip, newRace, worth } from './game.js';
import { LANES } from './public/shared.js';

export const BOT_NAMES = ['Auntie Crumb', 'Uncle Gravy', 'Lady Doily', 'Sir Spoon', 'Napkin Ned', 'Old Mustard'];

// Rebuild a plausible deck from the public form guide, then run it a few times.
function guessDeck(view) {
  const cards = [{ k: 'cat' }, { k: 'bell' }, { k: 'gravy' }, { k: 'rocket' }, { k: 'baguette' }, { k: 'encore' }];
  view.form.forEach((f, r) => {
    cards.push({ k: 'up', r });
    for (let i = 0; i < f.veers; i++) cards.push({ k: 'veer', r, d: randomInt(2) ? 1 : -1 });
    for (let i = 0; i < f.mishaps; i++) cards.push({ k: ['trip', 'turn', 'nap', 'wave'][randomInt(4)], r });
    for (let left = f.steps - f.veers; left > 0; ) {
      const n = Math.min(left, 1 + randomInt(3));
      cards.push({ k: 'go', r, n });
      left -= n;
    }
  });
  if (view.planted) cards.push(view.planted);
  return cards;
}

// `careful` is for a person who is away: a bot never gambles their coins.
export function chooseSlip(view, runs = 40, careful = false) {
  const open = view.market.filter((s) => view.open.includes(s.id)).flatMap((s) => (careful ? [false] : [false, true]).map((risky) => ({ ...s, risky })));
  const totals = open.map(() => randomInt(runs)); // a little personality
  for (let n = 0; n < runs; n++) {
    const race = newRace(guessDeck(view));
    while (!race.over) flip(race);
    open.forEach((s, i) => (totals[i] += worth(s, race)));
  }
  const { id, risky } = open[totals.indexOf(Math.max(...totals))];
  return { id, risky };
}

export function choosePlant(view) {
  // Betting comes later, so the most useful secret is one that changes a racer's chances a lot.
  const score = (c) => (c.k === 'go' ? c.n : c.r === undefined ? 1.2 : c.k === 'veer' || c.k === 'wave' ? 0.5 : c.k === 'nap' ? 1 : 2) + randomInt(100) / 80;
  return view.hand.map((c, i) => [score(c), i]).sort((a, b) => b[0] - a[0])[0][1];
}

// Now and then a bot does something about the race.
export function chooseStunt(view) {
  const { racers } = view.race;
  const alive = racers.map((_, i) => i).filter((i) => !racers[i].out && !racers[i].place);
  if (!alive.length || view.race.over) return null;
  const mine = view.market.filter((s) => s.owner === view.me && !s.side).map((s) => s.r);
  const friends = alive.filter((i) => mine.includes(i));
  const lead = [...alive].sort((a, b) => racers[b].y - racers[a].y)[0];
  const rival = mine.includes(lead) ? undefined : lead;
  if (view.gadget) {
    const helps = view.gadget === 'wrap' || (view.gadget === 'switch' && friends.length && !friends.includes(lead));
    const lost = view.gadget === 'horn' && friends.find((i) => racers[i].dir < 0); // turn a friend back the right way
    const target = Number.isInteger(lost) ? lost : helps ? friends[0] : view.gadget === 'horn' && racers[rival]?.dir < 0 ? undefined : rival;
    if (target !== undefined && randomInt(2) === 0) return { type: 'fire', target };
  }
  if (view.players[view.me].thump && randomInt(4) === 0) {
    for (const d of [-1, 1]) {
      const edge = d < 0 ? 0 : LANES - 1;
      if (alive.some((i) => racers[i].lane === edge && !mine.includes(i)) && !friends.some((i) => racers[i].lane === edge)) return { type: 'thump', d };
    }
  }
  return null;
}

// How the bots themselves bet: like somebody who glances at the form guide, has a hunch and seldom takes a risk.
// chooseSlip plays the race out many times first, which no person can, and won far too often.
const LUCK = 20; // squares' worth of hunch
const DARE = 10; // % of bets that are risky
export function hunch(view) {
  const open = view.market.filter((s) => view.open.includes(s.id));
  const like = (s) => (s.side ? 4 : view.form[s.r].steps - 2.5 * view.form[s.r].mishaps - 1.5 * s.tier) + (randomInt(1000) / 1000) * LUCK;
  const { id } = open.map((s) => [like(s), s]).sort((a, b) => b[0] - a[0])[0][1];
  return { id, risky: randomInt(100) < DARE };
}
