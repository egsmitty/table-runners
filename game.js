// The rules of Table Runners. Only viewFor() output is ever sent to a player, so secrets stay secret.
import { randomInt } from 'node:crypto';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const LANES = 6;
export const LENGTH = 9; // reach this row and you are over the finish line
export const RACES = 3;
export const RACERS = ['Dame Dribble', 'Prickly Keith', 'Popsworth', 'Wattson'];
const DRAWN = 25; // cards from the pantry in each race
const LAPS = 2; // times through the deck before dinner is served
const HAND = 3; // DRAWN + HAND x MAX_PLAYERS must fit in the pantry

// A racer slip pays by finishing place: 1st, 2nd, 3rd, anything else.
const SLIP_PAY = [[9, 4, 1, -4], [7, 3, 1, -3], [5, 2, 1, -2]];
export const SIDE = {
  smash: { win: 4, lose: -2, test: (r) => r.racers.filter((x) => x.out).length >= 2 },
  tidy: { win: 9, lose: -2, test: (r) => r.racers.filter((x) => x.out).length === 0 },
  slip: { win: 3, lose: -2, test: (r) => r.slipped },
  dinner: { win: 7, lose: -2, test: (r) => r.served },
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
  RACERS.forEach((_, r) => {
    for (const n of [1, 1, 2, 2, 3, 3]) cards.push({ k: 'go', r, n });
    cards.push({ k: 'veer', r, d: randomInt(2) ? 1 : -1 }, { k: 'trip', r });
    if (randomInt(2)) cards.push({ k: 'turn', r });
    else cards.push({ k: 'veer', r, d: randomInt(2) ? 1 : -1 });
  });
  cards.push({ k: 'cat' }, { k: 'cat' }, { k: 'bell' }, { k: 'bell' }, { k: 'gravy' }, { k: 'gravy' });
  cards.push({ k: 'tilt', d: -1 }, { k: 'tilt', d: 1 });
  return cards;
}

/* ---------- The race ---------- */

export function newRace(deck, rnd = randomInt) {
  return {
    racers: RACERS.map((_, i) => ({ lane: i + 1, y: 0, dir: 1, down: false, out: 0, place: 0 })),
    all: deck, deck: shuffle(deck, rnd), lap: 1, gravy: [], placed: 0, falls: 0,
    slipped: false, served: false, over: false, seq: 0, card: null, events: [],
  };
}

const running = (x) => !x.out && !x.place;

function settle(race, i) {
  const x = race.racers[i];
  if (x.y >= LENGTH) {
    x.place = ++race.placed;
    race.events.push({ e: 'finish', i, place: x.place });
  } else if (x.lane < 0 || x.lane >= LANES || x.y < 0) {
    x.out = ++race.falls;
    race.events.push({ e: 'fall', i });
  }
}

// Move one square. Anyone in the way is shoved along in the same direction.
function step(race, i, dx, dy, shoved = false) {
  const x = race.racers[i];
  const blocker = race.racers.findIndex((o, j) => j !== i && running(o) && o.lane === x.lane + dx && o.y === x.y + dy);
  if (blocker >= 0) step(race, blocker, dx, dy, true);
  x.lane += dx;
  x.y += dy;
  race.events.push({ e: shoved ? 'shove' : 'move', i, lane: x.lane, y: x.y });
  settle(race, i);
}

function topple(race, i) {
  race.racers[i].down = true;
  race.events.push({ e: 'topple', i });
}

function checkGravy(race) {
  race.racers.forEach((x, i) => {
    if (!running(x) || x.down) return;
    const at = race.gravy.findIndex((g) => g.lane === x.lane && g.y === x.y);
    if (at < 0) return;
    race.gravy.splice(at, 1);
    race.slipped = true;
    race.events.push({ e: 'slip', i, lane: x.lane, y: x.y });
    topple(race, i);
  });
}

function tilt(race, d) {
  race.events.push({ e: 'tilt', d });
  race.racers.forEach((x, i) => {
    if (!running(x)) return;
    x.lane += d;
    race.events.push({ e: 'slide', i, lane: x.lane, y: x.y });
    settle(race, i);
  });
}

function finishStep(race) {
  checkGravy(race);
  const left = race.racers.filter(running).length;
  if (race.placed >= 3 || !left) race.over = true;
  else if (race.deck?.length === 0) {
    if (race.lap < LAPS) {
      race.lap++;
      race.deck = null; // reshuffled on the next flip
    } else race.over = race.served = true;
  }
  race.seq++;
}

// Turn over the next card.
export function flip(race, rnd = randomInt) {
  if (race.over) return;
  if (!race.deck) race.deck = shuffle(race.all, rnd);
  // Cards for racers who are gone are thrown away unseen.
  let card = race.deck.pop();
  const wasted = (c) => c.r !== undefined && !running(race.racers[c.r]);
  while (wasted(card) && race.deck.length) card = race.deck.pop();
  race.card = card;
  race.events = [];
  const x = race.racers[card.r];
  if (card.k === 'cat') {
    const up = race.racers.map((o, i) => i).filter((i) => running(race.racers[i]));
    const lead = up.sort((a, b) => race.racers[b].y - race.racers[a].y)[0];
    race.events.push({ e: 'cat', i: lead, lane: race.racers[lead].lane, y: race.racers[lead].y });
    for (let n = 0; n < 2 && running(race.racers[lead]); n++) step(race, lead, 0, -1, true);
  } else if (card.k === 'bell') {
    race.events.push({ e: 'bell' });
    const order = race.racers.map((_, i) => i).sort((a, b) => race.racers[b].y - race.racers[a].y);
    for (const i of order) if (running(race.racers[i]) && !race.racers[i].down) step(race, i, 0, race.racers[i].dir);
  } else if (card.k === 'tilt') tilt(race, card.d);
  else if (card.k === 'gravy') {
    const spots = [];
    for (let lane = 1; lane < LANES - 1; lane++) for (let y = 2; y < LENGTH - 1; y++) {
      const taken = race.gravy.some((g) => g.lane === lane && g.y === y) || race.racers.some((o) => running(o) && o.lane === lane && o.y === y);
      if (!taken) spots.push({ lane, y });
    }
    for (const g of shuffle(spots, rnd).slice(0, 3)) {
      race.gravy.push(g);
      race.events.push({ e: 'gravy', ...g });
    }
  } else if (!running(x)) race.events.push({ e: 'dud', i: card.r });
  else if (card.k === 'trip') x.down ? race.events.push({ e: 'dud', i: card.r }) : topple(race, card.r);
  else {
    if (x.down) {
      x.down = false;
      race.events.push({ e: 'rise', i: card.r });
    } else if (card.k === 'turn') {
      x.dir *= -1;
      race.events.push({ e: 'turn', i: card.r, dir: x.dir });
    } else if (card.k === 'veer') step(race, card.r, card.d, x.dir);
    else for (let n = 0; n < card.n && running(x); n++) step(race, card.r, 0, x.dir);
  }
  finishStep(race);
}

// Best to worst: finishers, then whoever is still on the table by distance, then the last to fall.
export function ranking(race) {
  const score = (x) => (x.place ? 1000 - x.place : x.out ? x.out - 100 : x.y * 10 + (x.down ? 0 : 5) - Math.abs(x.lane - 2.5));
  return race.racers.map((_, i) => i).sort((a, b) => score(race.racers[b]) - score(race.racers[a]) || a - b);
}

export function worth(slip, race, order = ranking(race)) {
  if (slip.side) return SIDE[slip.side].test(race) ? SIDE[slip.side].win : SIDE[slip.side].lose;
  const x = race.racers[slip.r];
  return x.out ? slip.pay[3] : slip.pay[Math.min(order.indexOf(slip.r), 3)];
}

/* ---------- The evening ---------- */

export const createGame = () => ({ phase: 'lobby', players: [], raceNo: 0, first: 0 });

export function addPlayer(game, id, name, bot = false) {
  if (game.players.length >= MAX_PLAYERS) return false;
  game.players.push({ id, name, bot, coins: 5, thump: true, slips: [], hand: [], planted: null, ready: false, gain: 0 });
  return true;
}

export function toLobby(game) {
  if (game.phase !== 'final') return false;
  Object.assign(game, { phase: 'lobby', race: null });
  return true;
}

export function start(game) {
  for (const p of game.players) Object.assign(p, { coins: 5, thump: true });
  game.raceNo = 0;
  game.first = randomInt(game.players.length);
  nextRace(game);
}

function nextRace(game) {
  game.raceNo++;
  const cards = shuffle(pantry());
  game.deck = cards.splice(0, DRAWN);
  for (const p of game.players) Object.assign(p, { slips: [], hand: cards.splice(0, HAND), planted: null, ready: false, gain: 0 });
  game.market = [
    ...RACERS.flatMap((_, r) => SLIP_PAY.map((pay, tier) => ({ id: `r${r}-${tier}`, r, tier, pay, owner: null }))),
    ...Object.entries(SIDE).map(([side, s]) => ({ id: side, side, win: s.win, lose: s.lose, owner: null })),
  ];
  game.race = newRace(game.deck);
  const n = game.players.length;
  const order = game.players.map((_, i) => (game.first + game.raceNo - 1 + i) % n);
  game.order = [...order, ...[...order].reverse()]; // last to choose first time chooses first the second time
  game.pick = 0;
  game.phase = 'bet';
}

export const turnOf = (game) => (game.phase === 'bet' ? game.order[game.pick] : -1);

// Only the best slip left on each racer can be taken.
export const available = (market) => market.filter((s) => !s.owner && s.owner !== 0 && (s.side || !market.some((o) => o.r === s.r && o.tier < s.tier && o.owner === null)));

export function bet(game, seat, id) {
  if (turnOf(game) !== seat) return 'It is not your turn.';
  const slip = available(game.market).find((s) => s.id === id);
  if (!slip) return 'That slip is gone.';
  slip.owner = seat;
  game.players[seat].slips.push(slip.id);
  game.pick++;
  if (game.pick === game.players.length) game.phase = 'plant';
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

export function advance(game) {
  flip(game.race);
  afterStep(game);
}

export function thump(game, seat, d) {
  const p = game.players[seat];
  if (game.phase !== 'race' || game.race.over) return 'Only during a race.';
  if (!p.thump) return 'You already thumped the table tonight.';
  if (d !== 1 && d !== -1) return 'Left or right?';
  p.thump = false;
  const { race } = game;
  race.card = { k: 'thump', d, seat };
  race.events = [];
  tilt(race, d);
  finishStep(race);
  afterStep(game);
  return null;
}

function afterStep(game) {
  if (!game.race.over) return;
  const order = ranking(game.race);
  game.result = order;
  for (const s of game.market) if (s.owner !== null) s.paid = worth(s, game.race, order) * game.raceNo;
  for (const [i, p] of game.players.entries()) {
    const before = p.coins;
    p.coins = Math.max(0, p.coins + game.market.filter((s) => s.owner === i).reduce((n, s) => n + s.paid, 0));
    p.gain = p.coins - before;
  }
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
  return RACERS.map((_, r) => {
    const mine = deck.filter((c) => c.r === r);
    return { steps: mine.reduce((n, c) => n + (c.k === 'go' ? c.n : c.k === 'veer' ? 1 : 0), 0), veers: mine.filter((c) => c.k === 'veer').length, mishaps: mine.filter((c) => c.k === 'trip' || c.k === 'turn').length };
  });
}

export function viewFor(game, seat, ctx = {}) {
  const me = game.players[seat];
  const playing = game.phase !== 'lobby';
  const { race } = game;
  return {
    phase: game.phase, me: seat, host: ctx.host, raceNo: game.raceNo, races: RACES,
    players: game.players.map((p, i) => ({
      name: p.name, bot: p.bot, coins: p.coins, thump: p.thump, slips: p.slips, planted: Boolean(p.planted), ready: p.ready, gain: p.gain,
      online: ctx.online?.[i] ?? true,
    })),
    ...(playing && {
      turn: turnOf(game), market: game.market, open: available(game.market).map((s) => s.id), round: game.pick < game.players.length ? 1 : 2,
      form: formGuide(game.deck), hand: me.hand, planted: me.planted, result: game.phase === 'payout' || game.phase === 'final' ? game.result : null,
      race: { racers: race.racers, gravy: race.gravy, seq: race.seq, card: race.card, events: race.events, lap: race.lap, left: race.deck?.length ?? race.all.length, over: race.over, served: race.served },
    }),
  };
}
