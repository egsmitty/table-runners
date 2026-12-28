// The rules of Table Runners. Only viewFor() output is ever sent to a player, so secrets stay secret.
import { randomInt } from 'node:crypto';
import { BACK, CAST, LANES, LENGTH, MULT, ranking, RUNNERS } from './public/shared.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const RACES = 3;
export { LENGTH, ranking };
const SLOTS = Array.from({ length: RUNNERS }, (_, i) => i);
// The race stops once for meddling, after this many cards, and only so many may meddle.
const MEDDLE_AT = 9;
const MEDDLERS = 3;
const DRAWN = 20; // racer cards in each deck, besides one second wind for everybody
const COINS = 10; // to start with
const WILDS = [4, 5, 6]; // wild cards in each deck: every race is madder than the last
const LAPS = 2; // times through the deck before dinner is served
const HAND = 3; // the decks and six hands must fit in the pantry
export const GADGETS = ['pepper', 'switch', 'honey', 'wrap', 'horn'];

// Every slip can be taken safe or risky. For a racer: what 1st, 2nd, 3rd and 4th pay. Nobody loses coins on a racer.
const SLIP_PAY = [
  { safe: [7, 5, 3, 0], bold: [10, 2, 1, 0] },
  { safe: [6, 4, 2, 0], bold: [8, 2, 1, 0] },
  { safe: [5, 3, 2, 0], bold: [6, 2, 1, 0] },
];
// Side bets: what being right and being wrong pays, for yes and for no. Only a risky one can cost you coins.
// Priced with scripts/balance.mjs, so that each is worth about the same as a racer.
// Safe is worth a little more on average: big swings win evenings, so equal averages would make risky the only sensible choice.
const kicked = (r) => r.racers.filter((x) => x.out).length;
// Two of these are drawn for each race.
export const SIDE = {
  smash: { test: (r) => kicked(r) >= 1, yes: { safe: [4, 0], bold: [5, -3] }, no: { safe: [9, 0], bold: [14, -2] } },
  clean: { test: (r) => r.clean, yes: { safe: [5, 0], bold: [8, -3] }, no: { safe: [5, 0], bold: [8, -3] } },
  slip: { test: (r) => r.slipped, yes: { safe: [6, 0], bold: [8, -2] }, no: { safe: [5, 0], bold: [8, -3] } },
  dinner: { test: (r) => r.rushed, yes: { safe: [6, 0], bold: [8, -2] }, no: { safe: [5, 0], bold: [8, -3] } },
};

export function shuffle(list, rnd = randomInt) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pantry() {
  const cards = [];
  // Only a few mishaps, so that about one racer falls off per race.
  const clumsy = randomInt(RUNNERS);
  const giddy = randomInt(RUNNERS);
  const quiet = shuffle(['nap', 'nap', 'wave']); // and for the other three something harmless
  const veer = (r) => ({ k: 'veer', r, d: randomInt(2) ? 1 : -1 });
  SLOTS.forEach((r) => {
    for (const n of [1, 1, 2, 2, 3, 3]) cards.push({ k: 'go', r, n });
    cards.push(veer(r), { k: r === clumsy ? 'trip' : quiet.pop(), r }, r === giddy ? { k: 'turn', r } : randomInt(2) ? veer(r) : { k: 'go', r, n: 2 });
  });
  const wilds = ['cat', 'cat', 'bell', 'bell', 'gravy', 'gravy', 'rocket', 'rocket', 'baguette', 'encore', 'encore', 'lazy', randomInt(2) ? 'yank' : 'lazy', randomInt(2) ? 'trade' : 'encore', 'lazy'].map((k) => ({ k }));
  return { cards: shuffle(cards), wilds: shuffle(wilds) };
}

/* ---------- The race ---------- */

export function newRace(deck, rnd = randomInt) {
  return {
    racers: SLOTS.map((i) => ({ lane: i + 1, y: 0, dir: 1, down: false, stuck: 0, nap: false, wrap: false, out: 0, place: 0 })),
    all: deck, deck: shuffle(deck, rnd), lap: 1, cardLap: 1, skipped: 0, last: null, gravy: [], placed: 0, falls: 0,
    slipped: false, rushed: false, clean: false, served: false, over: false, seq: 0, flips: 0, card: null, events: [],
  };
}

const running = (x) => !x.out && !x.place;

// `by` is whoever pushed them there, so the page can say whose fault it was.
function settle(race, i, by, how) {
  const x = race.racers[i];
  if (x.y >= LENGTH) {
    x.place = ++race.placed;
    if (!race.falls) race.clean = true;
    race.events.push({ e: 'finish', i, place: x.place });
  } else if (x.lane < 0 || x.lane >= LANES || x.y < -BACK) {
    x.out = ++race.falls;
    race.events.push({ e: 'fall', i, by, edge: how ?? (x.y < -BACK ? 'back' : 'side') });
  }
}

// Move one square. Whoever is there gets run over: knocked flat, or kicked off the table if they were already down.
function step(race, i, dx, dy, shoved = false) {
  const x = race.racers[i];
  x.lane += dx;
  x.y += dy;
  x.stuck = 0; // being thrown about frees you from honey
  race.events.push({ e: shoved ? 'shove' : 'move', i, lane: x.lane, y: x.y });
  settle(race, i);
  runOver(race, i);
}

const under = (race, i) => race.racers.findIndex((o, j) => j !== i && running(o) && o.lane === race.racers[i].lane && o.y === race.racers[i].y);

// Bubble wrap takes one knock, and is gone.
function saved(race, i) {
  const x = race.racers[i];
  if (!x.wrap) return false;
  x.wrap = false;
  race.events.push({ e: 'popped', i });
  return true;
}

function runOver(race, i) {
  const j = running(race.racers[i]) ? under(race, i) : -1;
  if (j < 0) return;
  const o = race.racers[j];
  if (saved(race, j)) return;
  o.stuck = 0;
  if (o.down) {
    o.lane = o.lane < LANES / 2 ? -1 : LANES; // off the nearest side
    race.events.push({ e: 'kick', i: j, by: i, lane: o.lane, y: o.y });
    settle(race, j, i);
  } else {
    o.down = true;
    race.events.push({ e: 'trample', i: j, by: i });
  }
}

// Nobody stops on top of somebody: carry on to the first free square, but never off the back edge.
function moveClear(race, i, dy) {
  while (running(race.racers[i]) && under(race, i) >= 0) {
    if (race.racers[i].y + dy < -BACK) dy = 1;
    step(race, i, 0, dy, true);
  }
}

// Toppling while already on the floor sends you rolling off the nearest side.
function topple(race, i) {
  const x = race.racers[i];
  if (saved(race, i)) return;
  if (x.down) {
    x.lane = x.lane < LANES / 2 ? -1 : LANES;
    x.stuck = 0;
    race.events.push({ e: 'roll', i, lane: x.lane, y: x.y });
    return settle(race, i, undefined, 'roll');
  }
  x.down = true;
  race.events.push({ e: 'topple', i });
}

// Several at once: whoever is on their feet topples together, and then come the ones who were down or wrapped up.
function flatten(race, list, ev) {
  const hits = list.filter((i) => !race.racers[i].down && !race.racers[i].wrap);
  const others = list.filter((i) => !hits.includes(i));
  hits.forEach((i) => (race.racers[i].down = true));
  race.events.push({ ...ev, hits });
  others.forEach((i) => topple(race, i));
}

// Say who a wild card had no effect on, or it looks like a mistake.
function spare(race, list) {
  if (list.length) race.events.push({ e: 'spared', list });
}

// Gravy topples you, and is used up.
function checkSpills(race) {
  race.racers.forEach((x, i) => {
    const spot = running(x) ? race.gravy.findIndex((g) => g.lane === x.lane && g.y === x.y) : -1;
    if (spot < 0) return;
    race.gravy.splice(spot, 1);
    race.slipped = true;
    race.events.push({ e: 'slip', i, lane: x.lane, y: x.y });
    topple(race, i);
  });
}

// Fly over everybody toward the finish, and squash whoever is in the landing spot.
function leap(race, i, squares) {
  const x = race.racers[i];
  const y = Math.min(x.y + squares, LENGTH);
  race.events.push({ e: 'cork', i, lane: x.lane, y });
  Object.assign(x, { y, stuck: 0 });
  settle(race, i);
  runOver(race, i);
  moveClear(race, i, 1);
}

function tilt(race, d) {
  race.events.push({ e: 'tilt', d });
  // From the low side up. Honey holds, and whoever slides into someone stuck stays put too.
  const order = race.racers.map((_, i) => i).filter((i) => running(race.racers[i])).sort((a, b) => d * (race.racers[b].lane - race.racers[a].lane));
  const moved = [];
  const held = [];
  for (const i of order) {
    const x = race.racers[i];
    if (x.stuck || race.racers.some((o) => o !== x && running(o) && o.lane === x.lane + d && o.y === x.y)) {
      held.push({ i, why: x.stuck ? 'honey' : 'blocked' });
      continue;
    }
    x.lane += d;
    race.events.push({ e: 'slide', i, lane: x.lane, y: x.y });
    moved.push(i);
  }
  spare(race, held);
  moved.forEach((i) => settle(race, i));
}

function spill(race, count, rnd) {
  const spots = [];
  for (let lane = 0; lane < LANES; lane++) for (let y = 2; y < LENGTH - 1; y++) {
    const taken = race.gravy.some((g) => g.lane === lane && g.y === y) || race.racers.some((o) => running(o) && o.lane === lane && o.y === y);
    if (!taken) spots.push({ lane, y });
  }
  // Two on the final stretch, in somebody's lane, or hardly anyone would ever step in it.
  const mixed = shuffle(spots, rnd);
  const late = mixed.filter((g) => g.y >= LENGTH - 5 && race.racers.some((o) => running(o) && o.lane === g.lane && o.y < g.y)).slice(0, 2);
  const rest = mixed.filter((g) => !late.includes(g));
  for (const g of [...late, ...rest].slice(0, count)) {
    race.gravy.push(g);
    race.events.push({ e: 'gravy', ...g });
  }
}

const byDistance = (race) => race.racers.map((_, i) => i).filter((i) => running(race.racers[i])).sort((a, b) => race.racers[b].y - race.racers[a].y || a - b);

function trade(race, i, j) {
  const [x, o] = [race.racers[i], race.racers[j]];
  [x.lane, x.y, o.lane, o.y] = [o.lane, o.y, x.lane, x.y];
  x.stuck = o.stuck = 0;
  race.events.push({ e: 'swap', i, j });
}

// Gadgets are aimed by a player in the middle of a race.
function gadget(race, kind, i) {
  const x = race.racers[i];
  if (!running(x)) return race.events.push({ e: 'fizzle', i, why: 'gone' });
  if (kind === 'pepper') {
    race.events.push({ e: 'sneeze', i });
    for (let n = 0; n < 2 && running(x); n++) step(race, i, 0, -1, true);
    moveClear(race, i, -1);
  } else if (kind === 'honey') {
    x.stuck = 2;
    race.events.push({ e: 'honey', i });
  } else if (kind === 'wrap') {
    x.wrap = true;
    race.events.push({ e: 'wrap', i });
  } else if (kind === 'horn') {
    x.dir *= -1;
    race.events.push({ e: 'horn', i }, { e: 'turn', i, dir: x.dir });
  } else {
    const order = byDistance(race);
    const at = order.indexOf(i);
    const j = order[at - 1] ?? order[at + 1]; // whoever is just ahead; the leader gets the one behind
    if (j === undefined) return race.events.push({ e: 'fizzle', i, why: 'alone' });
    trade(race, i, j);
  }
}

function finishStep(race) {
  checkSpills(race);
  const left = race.racers.filter(running).length;
  let why = null;
  if (left === 1 && race.placed < 3) {
    // The last one standing takes whatever place is left: the fallen fill up from 4th, the finishers from 1st.
    const i = race.racers.findIndex(running);
    race.racers[i].place = ++race.placed;
    race.events.push({ e: 'finish', i, place: race.placed, last: true });
    why = 'last';
  } else if (left <= 1) why = left ? 'three' : 'nobody';
  if (why) race.over = true;
  else if (race.deck?.length === 0) {
    if (race.lap < LAPS) {
      race.lap++;
      race.deck = null; // reshuffled on the next flip
    } else {
      race.over = race.served = true;
      why = 'served';
    }
  }
  if (why) race.events.push({ e: 'end', why });
  race.seq++;
}

// Turn over the next card.
export function flip(race, rnd = randomInt) {
  if (race.over) return;
  const rush = !race.deck;
  if (rush) Object.assign(race, { deck: shuffle(race.all, rnd), rushed: true });
  // Cards for racers who are gone are thrown away unseen.
  let card = race.deck.pop();
  const wasted = (c) => c.r !== undefined && !running(race.racers[c.r]);
  race.skipped = 0;
  while (wasted(card) && race.deck.length) {
    card = race.deck.pop();
    race.skipped++;
  }
  race.card = card;
  race.cardLap = race.lap;
  race.events = rush ? [{ e: 'rush' }] : [];
  if (card.k === 'encore') {
    const again = race.last && running(race.racers[race.last.r]) ? race.last : null;
    race.events.push({ e: 'encore', i: again?.r, card: again });
    if (!again) return finishStep(race);
    card = again;
  }
  if (card.r !== undefined) race.last = card;
  const x = race.racers[card.r];
  if (card.k === 'cat') {
    const lead = byDistance(race)[0];
    race.events.push({ e: 'cat', i: lead, lane: race.racers[lead].lane, y: race.racers[lead].y });
    for (let n = 0; n < 2 && running(race.racers[lead]); n++) step(race, lead, 0, -1, true);
    moveClear(race, lead, -1);
  } else if (card.k === 'bell') {
    race.events.push({ e: 'bell' });
    spare(race, byDistance(race).filter((i) => race.racers[i].stuck).map((i) => ({ i, why: 'honey' })));
    for (const i of byDistance(race)) {
      const o = race.racers[i];
      if (!running(o) || o.stuck) continue;
      step(race, i, 0, o.dir);
      moveClear(race, i, o.dir);
    }
  } else if (card.k === 'gravy') spill(race, 4, rnd);
  else if (card.k === 'rocket') leap(race, byDistance(race).at(-1), 3);
  else if (card.k === 'trade') trade(race, byDistance(race).at(-1), byDistance(race)[0]);
  else if (card.k === 'baguette') {
    // Down the lane of somebody on their feet, if anybody is, so it never rolls for nothing.
    const alive = byDistance(race);
    const standing = alive.filter((i) => !race.racers[i].down);
    const aim = standing.length ? standing : alive;
    const { lane } = race.racers[aim[rnd(aim.length)]];
    flatten(race, alive.filter((i) => race.racers[i].lane === lane), { e: 'baguette', lane });
  }
  else if (card.k === 'lazy') {
    for (const o of race.racers) if (running(o)) Object.assign(o, { lane: LANES - 1 - o.lane, stuck: 0 });
    race.events.push({ e: 'lazy', to: race.racers.map((o) => (running(o) ? { lane: o.lane, y: o.y } : null)) });
  } else if (card.k === 'yank') {
    const near = byDistance(race).slice(0, -1);
    const loose = near.filter((i) => !race.racers[i].stuck);
    flatten(race, loose, { e: 'yank' });
    spare(race, near.filter((i) => race.racers[i].stuck).map((i) => ({ i, why: 'honey' })));
  } else if (!running(x)) race.events.push({ e: 'dud', i: card.r, why: 'gone' });
  else if (card.k === 'up') {
    if (x.down || x.stuck || x.nap || x.dir < 0) race.events.push({ e: 'recover', i: card.r });
    Object.assign(x, { down: false, stuck: 0, nap: false, dir: 1 });
    step(race, card.r, 0, 1);
    moveClear(race, card.r, 1);
  } else if (x.stuck) {
    x.stuck--;
    race.events.push({ e: 'stuck', i: card.r, left: x.stuck });
  } else if (x.nap) {
    x.nap = false; // slept through it, whatever it was
    race.events.push({ e: 'wake', i: card.r });
  } else if (card.k === 'nap') {
    x.nap = true;
    race.events.push({ e: 'nap', i: card.r });
  } else if (card.k === 'wave') race.events.push({ e: 'wave', i: card.r });
  else if (card.k === 'trip') topple(race, card.r);
  else if (card.k === 'turn') {
    x.dir *= -1;
    race.events.push({ e: 'turn', i: card.r, dir: x.dir });
  } else if (card.k === 'veer') {
    step(race, card.r, card.d, x.dir);
    moveClear(race, card.r, x.dir);
  } else {
    // On the floor you can only crawl: one square, whatever the card says. Only a second wind gets you up.
    for (let n = x.down ? 1 : card.n + race.lap - 1; n > 0 && running(x); n--) step(race, card.r, 0, x.dir); // sugar rush: one more square
    moveClear(race, card.r, x.dir);
  }
  finishStep(race);
}

export function worth(slip, race, order = ranking(race)) {
  const pay = slip.risky ? slip.bold : slip.safe;
  return pay[slip.side ? (Boolean(SIDE[slip.side].test(race)) === slip.yes ? 0 : 1) : order.indexOf(slip.r)];
}

/* ---------- The evening ---------- */

// Four of the twelve, picked with the table itself so that everybody in the lobby already sees who is running.
const deal = () => shuffle(CAST.map((_, i) => i)).slice(0, RUNNERS);
export const createGame = () => ({ phase: 'lobby', players: [], raceNo: 0, first: 0, cast: deal() });

export function addPlayer(game, id, name, bot = false) {
  if (game.players.length >= MAX_PLAYERS) return false;
  game.players.push({ id, name, bot, coins: COINS, thump: true, gadget: null, slips: [], hand: [], planted: null, ready: false, gain: 0, raw: 0, history: [], bets: [] });
  return true;
}

export function toLobby(game) {
  if (game.phase !== 'final') return false;
  Object.assign(game, { phase: 'lobby', race: null, cast: deal(), players: game.players.filter((p) => !p.left) }); // no ghosts of people who went home
  return true;
}

export function start(game) {
  for (const p of game.players) Object.assign(p, { coins: COINS, thump: true, history: [], bets: [] });
  game.raceNo = 0;
  game.best = null;
  game.first = randomInt(game.players.length);
  nextRace(game);
}

// Three different cards to choose from. There are always enough left: no card has more than three copies.
function dealHand(rest) {
  const hand = [];
  const same = (a, b) => a.k === b.k && a.r === b.r && a.n === b.n && a.d === b.d;
  while (hand.length < HAND) hand.push(...rest.splice(rest.findIndex((c) => !hand.some((h) => same(h, c))), 1));
  return hand;
}

function nextRace(game) {
  game.raceNo++;
  const { cards, wilds } = pantry();
  game.deck = [...SLOTS.map((r) => ({ k: 'up', r })), ...cards.splice(0, DRAWN), ...wilds.splice(0, WILDS[game.raceNo - 1])];
  const rest = shuffle([...cards, ...wilds]);
  game.pending = [];
  game.meddling = null;
  for (const p of game.players) Object.assign(p, { slips: [], hand: dealHand(rest), gadget: GADGETS[randomInt(GADGETS.length)], planted: null, ready: false, gain: 0 });
  game.market = [
    ...SLOTS.flatMap((r) => SLIP_PAY.map((pay, tier) => ({ id: `r${r}-${tier}`, r, tier, ...pay, risky: false, owner: null }))),
    ...shuffle(Object.entries(SIDE)).slice(0, 2).flatMap(([side, s]) => ['yes', 'no'].map((a) => ({ id: `${side}-${a}`, side, yes: a === 'yes', ...s[a], risky: false, owner: null }))),
  ];
  game.race = newRace(game.deck);
  const n = game.players.length;
  const order = game.players.map((_, i) => (game.first + game.raceNo - 1 + i) % n);
  game.order = [...order, ...[...order].reverse()]; // last to choose first time chooses first the second time
  game.pick = 0;
  game.phase = 'plant'; // everyone sneaks a card in first, and then bets
}

export const turnOf = (game) => (game.phase === 'bet' ? game.order[game.pick] : -1);

// Only the best slip left on each racer can be taken, and nobody can say both yes and no.
export const available = (market, seat) => market.filter((s) => s.owner === null && (s.side ? !market.some((o) => o.side === s.side && o.owner === seat) : !market.some((o) => o.r === s.r && o.tier < s.tier && o.owner === null)));

export function bet(game, seat, id, risky = false) {
  if (turnOf(game) !== seat) return 'It is not your turn.';
  const slip = available(game.market, seat).find((s) => s.id === id);
  if (!slip) return 'That slip is gone.';
  slip.owner = seat;
  slip.risky = risky === true;
  game.players[seat].slips.push(slip.id);
  game.pick++;
  if (game.pick === game.order.length) game.phase = 'race';
  return null;
}

export function plant(game, seat, index) {
  const p = game.players[seat];
  if (game.phase !== 'plant' || p.planted) return 'Not now.';
  if (!Number.isInteger(index) || !p.hand[index]) return 'Pick a card.';
  p.planted = p.hand[index];
  if (game.players.every((q) => q.planted)) {
    game.race = newRace([...game.deck, ...game.players.map((q) => q.planted)]);
    game.phase = 'bet';
  }
  return null;
}

// What happens next in a race: whatever a player has queued up, or else the next card.
export function advance(game) {
  const { race } = game;
  game.meddling = null;
  const stunt = game.pending.shift();
  if (stunt) {
    race.skipped = 0;
    race.cardLap = race.lap;
    race.card = { k: stunt.kind, seat: stunt.seat, d: stunt.d, r: stunt.target, stunt: true };
    race.events = [];
    if (stunt.kind === 'thump') tilt(race, stunt.d);
    else gadget(race, stunt.kind, stunt.target);
    finishStep(race);
  } else {
    flip(race);
    race.flips++;
    if (!race.over && race.flips === MEDDLE_AT) {
      game.meddling = { slots: MEDDLERS, passed: [] };
      settleMeddling(game); // no stop when nobody has anything left to use
    }
  }
  afterStep(game);
}

const closed = (game) => (game.phase !== 'race' || !game.meddling ? 'You can only meddle when the race stops for it.' : null);
// The race goes on once the places are taken or nobody else wants one.
function settleMeddling(game) {
  const { slots, passed } = game.meddling;
  if (!slots || game.players.every((p, i) => passed.includes(i) || (!p.gadget && !p.thump))) game.meddling = null;
}
function meddle(game, seat, stunt) {
  game.pending.push({ ...stunt, seat });
  game.meddling.slots--;
  if (!game.meddling.passed.includes(seat)) game.meddling.passed.push(seat); // once each
  settleMeddling(game);
}
export function pass(game, seat) {
  if (closed(game)) return closed(game);
  if (!game.meddling.passed.includes(seat)) game.meddling.passed.push(seat);
  settleMeddling(game);
  return null;
}

export function thump(game, seat, d) {
  const p = game.players[seat];
  if (closed(game)) return closed(game);
  if (game.meddling.passed.includes(seat)) return 'You have had your turn at meddling.';
  if (!p.thump) return 'You already thumped the table tonight.';
  if (d !== 1 && d !== -1) return 'Left or right?';
  p.thump = false;
  meddle(game, seat, { kind: 'thump', d });
  return null;
}

export function fire(game, seat, target) {
  const p = game.players[seat];
  if (closed(game)) return closed(game);
  if (game.meddling.passed.includes(seat)) return 'You have had your turn at meddling.';
  if (!p.gadget) return 'You already used your gadget.';
  if (!Number.isInteger(target) || !game.race.racers[target] || !running(game.race.racers[target])) return 'Pick someone who is still running.';
  const kind = p.gadget;
  p.gadget = null;
  meddle(game, seat, { kind, target });
  return null;
}

function afterStep(game) {
  if (!game.race.over) return;
  const order = ranking(game.race);
  game.result = order;
  // A thump that came too late is handed back.
  for (const s of game.pending) if (s.kind === 'thump') game.players[s.seat].thump = true;
  game.pending = [];
  for (const s of game.market) if (s.owner !== null) s.paid = worth(s, game.race, order) * MULT[game.raceNo - 1];
  for (const [i, p] of game.players.entries()) {
    const before = p.coins;
    p.raw = game.market.filter((s) => s.owner === i).reduce((n, s) => n + s.paid, 0);
    p.coins = Math.max(0, p.coins + p.raw);
    p.gain = p.coins - before;
    p.history.push(p.gain);
    p.bets.push(...p.slips.map((id) => game.market.find((s) => s.id === id)).map((s) => ({ who: game.cast[s.r], side: s.side, yes: s.yes, risky: s.risky, paid: s.paid }))); // for the trophy cabinet
  }
  // The bet of the evening, for bragging rights.
  for (const s of game.market) if (s.owner !== null && s.paid > (game.best?.paid ?? 0)) game.best = { seat: s.owner, who: game.cast[s.r], side: s.side, yes: s.yes, risky: s.risky, paid: s.paid, raceNo: game.raceNo };
  game.phase = 'payout';
}

export function ready(game, seat) {
  if (game.phase !== 'payout') return 'Not now.';
  game.players[seat].ready = true;
  if (game.players.every((p) => p.ready)) game.raceNo >= RACES ? (game.phase = 'final') : nextRace(game);
  return null;
}

// What everyone may know about the deck: how much is in it for each racer, never the order.
export function formGuide(deck) {
  return SLOTS.map((r) => {
    const mine = deck.filter((c) => c.r === r);
    return { steps: mine.reduce((n, c) => n + (c.k === 'go' ? c.n : c.k === 'veer' ? 1 : 0), 0), veers: mine.filter((c) => c.k === 'veer').length, mishaps: mine.filter((c) => ['trip', 'turn', 'nap', 'wave'].includes(c.k)).length };
  });
}

export function viewFor(game, seat, ctx = {}) {
  const me = game.players[seat] ?? {}; // nobody, when it is for a TV
  const playing = game.phase !== 'lobby';
  const { race } = game;
  const order = playing && ranking(race);
  return {
    phase: game.phase, me: seat, host: ctx.host, cast: game.cast, raceNo: game.raceNo, races: RACES,
    players: game.players.map((p, i) => ({
      name: p.name, bot: p.bot, coins: p.coins, thump: p.thump, slips: p.slips, planted: Boolean(p.planted), ready: p.ready, gain: p.gain, raw: p.raw, history: p.history,
      online: ctx.online?.[i] ?? true,
    })),
    ...(playing && {
      meddling: game.meddling && { slots: game.meddling.slots, passed: game.meddling.passed.includes(seat) },
      turn: turnOf(game), market: game.market.map((s) => (game.phase === 'race' && s.owner !== null ? { ...s, now: worth(s, race, order) * MULT[game.raceNo - 1] } : s)), open: available(game.market, seat).map((s) => s.id), round: game.pick < game.players.length ? 1 : 2,
      order: game.order, pick: game.pick, best: game.best, wilds: WILDS[game.raceNo - 1], form: formGuide(game.deck), hand: me.hand, planted: me.planted, gadget: me.gadget, queued: game.pending.map((s) => ({ kind: s.kind, seat: s.seat, target: s.target, d: s.d })), result: game.phase === 'payout' || game.phase === 'final' ? game.result : null,
      race: { racers: race.racers, gravy: race.gravy, seq: race.seq, card: race.card, events: race.events, lap: race.cardLap, left: race.deck?.length ?? 0, total: race.all.length, skipped: race.skipped, over: race.over, served: race.served, meddleIn: Math.max(MEDDLE_AT - race.flips, 0) },
    }),
  };
}

// For a TV that everybody looks at: what all players may know, and nothing that belongs to one of them.
export function spectatorView(game, ctx) {
  const { hand, planted, gadget, open, ...shared } = viewFor(game, -1, ctx);
  return shared;
}
