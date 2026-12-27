// Bots know what a player knows: the form guide, the open slips and their own secret card.
import { randomInt } from 'node:crypto';
import { flip, newRace, worth } from './game.js';

export const BOT_NAMES = ['Auntie Crumb', 'Uncle Gravy', 'Lady Doily', 'Sir Spoon', 'Napkin Ned', 'Old Mustard'];

// Rebuild a plausible deck from the public form guide, then run it a few times.
function guessDeck(view) {
  const cards = [{ k: 'cat' }, { k: 'bell' }, { k: 'gravy' }, { k: 'tilt', d: randomInt(2) ? 1 : -1 }];
  view.form.forEach((f, r) => {
    for (let i = 0; i < f.veers; i++) cards.push({ k: 'veer', r, d: randomInt(2) ? 1 : -1 });
    for (let i = 0; i < f.mishaps; i++) cards.push({ k: randomInt(2) ? 'trip' : 'turn', r });
    for (let left = f.steps - f.veers; left > 0; ) {
      const n = Math.min(left, 1 + randomInt(3));
      cards.push({ k: 'go', r, n });
      left -= n;
    }
  });
  if (view.planted) cards.push(view.planted);
  return cards;
}

export function chooseSlip(view, runs = 40) {
  const open = view.market.filter((s) => view.open.includes(s.id));
  const totals = open.map(() => randomInt(runs)); // a little personality
  for (let n = 0; n < runs; n++) {
    const race = newRace(guessDeck(view));
    while (!race.over) flip(race);
    open.forEach((s, i) => (totals[i] += worth(s, race)));
  }
  return open[totals.indexOf(Math.max(...totals))].id;
}

export function choosePlant(view) {
  const mine = view.market.filter((s) => s.owner === view.me).map((s) => s.r);
  const score = (c) => {
    const good = c.k === 'go' ? c.n : c.k === 'veer' ? 0 : c.r === undefined ? 0.5 : -2;
    return c.r === undefined ? good : mine.includes(c.r) ? good : -good / 2;
  };
  return view.hand.map((c, i) => [score(c), i]).sort((a, b) => b[0] - a[0])[0][1];
}
