// The rules of Table Runners. Only viewFor() output is ever sent to a player, so secrets stay secret.
import { randomInt } from 'node:crypto';
import { CAST, LANES, LENGTH, MULT, ranking, RUNNERS } from './public/shared.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const RACES = 3;
export { LENGTH, ranking };
const SLOTS = Array.from({ length: RUNNERS }, (_, i) => i);
// The race stops for meddling after this many cards, and only so many may meddle each time.
const MEDDLE_AT = [7, 18];
const MEDDLERS = 2;
const DRAWN = 20; // racer cards in each deck
const WILDS = [4, 5, 6]; // wild cards in each deck: every race is madder than the last
const LAPS = 2; // times through the deck before dinner is served
const HAND = 3; // the decks and six hands must fit in the pantry
export const GADGETS = ['cork', 'pepper', 'switch', 'honey'];

// A racer slip pays by finishing place: 1st, 2nd, 3rd, anything else.
const SLIP_PAY = [[9, 4, 1, -4], [7, 3, 1, -3], [5, 2, 1, -2]];
export const SIDE = {
  smash: { win: 2, lose: -2, test: (r) => r.racers.filter((x) => x.out).length >= 2 },
  tidy: { win: 6, lose: -1, test: (r) => r.racers.filter((x) => x.out).length === 0 },
  slip: { win: 3, lose: -1, test: (r) => r.slipped },
  dinner: { win: 6, lose: -1, test: (r) => r.served },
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
  SLOTS.forEach((r) => {
    for (const n of [1, 1, 2, 2, 3, 3]) cards.push({ k: 'go', r, n });
    cards.push({ k: 'veer', r, d: randomInt(2) ? 1 : -1 }, { k: 'trip', r });
    if (randomInt(2)) cards.push({ k: 'turn', r });
    else cards.push({ k: 'veer', r, d: randomInt(2) ? 1 : -1 });
  });
  const wilds = ['cat', 'cat', 'bell', 'bell', 'gravy', 'gravy', 'jelly', 'jelly', 'rocket', 'rocket', 'lazy', 'yank'].map((k) => ({ k }));
  wilds.push({ k: 'tilt', d: -1 }, { k: 'tilt', d: 1 });
  return { cards: shuffle(cards), wilds: shuffle(wilds) };
}

/* ---------- The race ---------- */

export function newRace(deck, rnd = randomInt) {
  return {
    racers: SLOTS.map((i) => ({ lane: i + 1, y: 0, dir: 1, down: false, stuck: 0, out: 0, place: 0 })),
    all: deck, deck: shuffle(deck, rnd), lap: 1, cardLap: 1, skipped: 0, gravy: [], jelly: [], placed: 0, falls: 0,
    slipped: false, served: false, over: false, seq: 0, flips: 0, card: null, events: [],
  };
}

const running = (x) => !x.out && !x.place;

// `by` is whoever pushed them there, so the page can say whose fault it was.
function settle(race, i, by) {
  const x = race.racers[i];
  if (x.y >= LENGTH) {
    x.place = ++race.placed;
    race.events.push({ e: 'finish', i, place: x.place });
  } else if (x.lane < 0 || x.lane >= LANES || x.y < 0) {
    x.out = ++race.falls;
    race.events.push({ e: 'fall', i, by, edge: x.y < 0 ? 'back' : 'side' });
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

function runOver(race, i) {
  const j = running(race.racers[i]) ? under(race, i) : -1;
  if (j < 0) return;
  const o = race.racers[j];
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
    if (race.racers[i].y + dy < 0) dy = 1;
    step(race, i, 0, dy, true);
  }
}

function topple(race, i) {
  race.racers[i].down = true;
  race.events.push({ e: 'topple', i });
}

// Say who a wild card had no effect on, or it looks like a mistake.
function spare(race, list) {
  if (list.length) race.events.push({ e: 'spared', list });
}

// Gravy topples you, jelly throws you two squares on. Both are used up, so this always ends.
function checkSpills(race) {
  for (let again = true; again; ) {
    again = false;
    race.racers.forEach((x, i) => {
      if (!running(x)) return;
      const on = (list) => list.findIndex((g) => g.lane === x.lane && g.y === x.y);
      const gravy = on(race.gravy);
      const jelly = on(race.jelly);
      if (gravy >= 0 && !x.down) {
        race.gravy.splice(gravy, 1);
        race.slipped = again = true;
        race.events.push({ e: 'slip', i, lane: x.lane, y: x.y });
        topple(race, i);
      } else if (jelly >= 0) {
        race.jelly.splice(jelly, 1);
        again = true;
        leap(race, i, 2, 'bounce');
      }
    });
  }
}

// Fly over everybody toward the finish, and squash whoever is in the landing spot.
function leap(race, i, squares, e) {
  const x = race.racers[i];
  const y = Math.min(x.y + squares, LENGTH);
  race.events.push({ e, i, from: { lane: x.lane, y: x.y }, lane: x.lane, y });
  Object.assign(x, { y, down: false, stuck: 0 });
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

function spill(race, kind, count, rnd) {
  const spots = [];
  for (let lane = 0; lane < LANES; lane++) for (let y = 2; y < LENGTH - 1; y++) {
    const taken = [...race.gravy, ...race.jelly].some((g) => g.lane === lane && g.y === y) || race.racers.some((o) => running(o) && o.lane === lane && o.y === y);
    if (!taken) spots.push({ lane, y });
  }
  for (const g of shuffle(spots, rnd).slice(0, count)) {
    race[kind].push(g);
    race.events.push({ e: kind, ...g });
  }
}

const byDistance = (race) => race.racers.map((_, i) => i).filter((i) => running(race.racers[i])).sort((a, b) => race.racers[b].y - race.racers[a].y || a - b);

// Gadgets are aimed by a player in the middle of a race.
function gadget(race, kind, i) {
  const x = race.racers[i];
  if (!running(x)) return race.events.push({ e: 'fizzle', i, why: 'gone' });
  if (kind === 'cork') leap(race, i, 3, 'cork');
  else if (kind === 'pepper') {
    race.events.push({ e: 'sneeze', i });
    for (let n = 0; n < 2 && running(x); n++) step(race, i, 0, -1, true);
    moveClear(race, i, -1);
  } else if (kind === 'honey') {
    x.stuck = 2;
    race.events.push({ e: 'honey', i });
  } else {
    const order = byDistance(race);
    const at = order.indexOf(i);
    const j = order[at - 1] ?? order[at + 1]; // whoever is just ahead; the leader gets the one behind
    if (j === undefined) return race.events.push({ e: 'fizzle', i, why: 'alone' });
    const o = race.racers[j];
    [x.lane, x.y, o.lane, o.y] = [o.lane, o.y, x.lane, x.y];
    x.stuck = o.stuck = 0;
    race.events.push({ e: 'swap', i, j });
  }
}

function finishStep(race) {
  checkSpills(race);
  const left = race.racers.filter(running).length;
  let why = race.placed >= 3 ? 'three' : !left ? 'nobody' : null;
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
  if (rush) race.deck = shuffle(race.all, rnd);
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
  const x = race.racers[card.r];
  if (card.k === 'cat') {
    const lead = byDistance(race)[0];
    race.events.push({ e: 'cat', i: lead, lane: race.racers[lead].lane, y: race.racers[lead].y });
    for (let n = 0; n < 2 && running(race.racers[lead]); n++) step(race, lead, 0, -1, true);
    moveClear(race, lead, -1);
  } else if (card.k === 'bell') {
    race.events.push({ e: 'bell' });
    spare(race, byDistance(race).filter((i) => race.racers[i].down || race.racers[i].stuck).map((i) => ({ i, why: race.racers[i].down ? 'down' : 'honey' })));
    for (const i of byDistance(race)) {
      const o = race.racers[i];
      if (!running(o) || o.down || o.stuck) continue;
      step(race, i, 0, o.dir);
      moveClear(race, i, o.dir);
    }
  } else if (card.k === 'tilt') tilt(race, card.d);
  else if (card.k === 'gravy' || card.k === 'jelly') spill(race, card.k, 3, rnd);
  else if (card.k === 'rocket') leap(race, byDistance(race).at(-1), 3, 'cork');
  else if (card.k === 'lazy') {
    for (const o of race.racers) if (running(o)) Object.assign(o, { lane: LANES - 1 - o.lane, stuck: 0 });
    race.events.push({ e: 'lazy', to: race.racers.map((o) => (running(o) ? { lane: o.lane, y: o.y } : null)) });
  } else if (card.k === 'yank') {
    const near = byDistance(race).slice(0, -1);
    const hits = near.filter((i) => !race.racers[i].down && !race.racers[i].stuck);
    hits.forEach((i) => (race.racers[i].down = true));
    race.events.push({ e: 'yank', hits });
    spare(race, near.filter((i) => race.racers[i].stuck).map((i) => ({ i, why: 'honey' })));
  } else if (!running(x)) race.events.push({ e: 'dud', i: card.r, why: 'gone' });
  else if (x.stuck) {
    x.stuck--;
    race.events.push({ e: 'stuck', i: card.r, left: x.stuck });
  } else if (card.k === 'trip') x.down ? race.events.push({ e: 'dud', i: card.r, why: 'down' }) : topple(race, card.r);
  else if (x.down) {
    x.down = false;
    race.events.push({ e: 'rise', i: card.r });
  } else if (card.k === 'turn') {
    x.dir *= -1;
    race.events.push({ e: 'turn', i: card.r, dir: x.dir });
  } else if (card.k === 'veer') {
    step(race, card.r, card.d, x.dir);
    moveClear(race, card.r, x.dir);
  } else {
    for (let n = card.n + race.lap - 1; n > 0 && running(x); n--) step(race, card.r, 0, x.dir); // sugar rush: one more square
    moveClear(race, card.r, x.dir);
  }
  finishStep(race);
}

export function worth(slip, race, order = ranking(race)) {
  if (slip.side) return SIDE[slip.side].test(race) ? SIDE[slip.side].win : SIDE[slip.side].lose;
  const x = race.racers[slip.r];
  return x.out ? slip.pay[3] : slip.pay[Math.min(order.indexOf(slip.r), 3)];
}

/* ---------- The evening ---------- */

// Four of the twelve, picked with the table itself so that everybody in the lobby already sees who is running.
const deal = () => shuffle(CAST.map((_, i) => i)).slice(0, RUNNERS);
export const createGame = () => ({ phase: 'lobby', players: [], raceNo: 0, first: 0, cast: deal() });

export function addPlayer(game, id, name, bot = false) {
  if (game.players.length >= MAX_PLAYERS) return false;
  game.players.push({ id, name, bot, coins: 5, thump: true, gadget: null, slips: [], hand: [], planted: null, ready: false, gain: 0, raw: 0, history: [] });
  return true;
}

export function toLobby(game) {
  if (game.phase !== 'final') return false;
  Object.assign(game, { phase: 'lobby', race: null, cast: deal() });
  return true;
}

export function start(game) {
  for (const p of game.players) Object.assign(p, { coins: 5, thump: true, history: [] });
  game.raceNo = 0;
  game.best = null;
  game.first = randomInt(game.players.length);
  nextRace(game);
}

function nextRace(game) {
  game.raceNo++;
  const { cards, wilds } = pantry();
  game.deck = [...cards.splice(0, DRAWN), ...wilds.splice(0, WILDS[game.raceNo - 1])];
  const rest = shuffle([...cards, ...wilds]);
  game.pending = [];
  game.meddling = null;
  for (const p of game.players) Object.assign(p, { slips: [], hand: rest.splice(0, HAND), gadget: GADGETS[randomInt(GADGETS.length)], planted: null, ready: false, gain: 0 });
  game.market = [
    ...SLOTS.flatMap((r) => SLIP_PAY.map((pay, tier) => ({ id: `r${r}-${tier}`, r, tier, pay, owner: null }))),
    ...Object.entries(SIDE).map(([side, s]) => ({ id: side, side, win: s.win, lose: s.lose, owner: null })),
  ];
  game.race = newRace(game.deck);
  const n = game.players.length;
  const order = game.players.map((_, i) => (game.first + game.raceNo - 1 + i) % n);
  game.order = [...order, ...[...order].reverse()]; // last to choose first time chooses first the second time
  game.pick = 0;
  game.phase = 'plant'; // everyone sneaks a card in first, and then bets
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
    if (!race.over && MEDDLE_AT.includes(race.flips)) game.meddling = { slots: MEDDLERS, passed: [] };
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
  }
  // The bet of the evening, for bragging rights.
  for (const s of game.market) if (s.owner !== null && s.paid > (game.best?.paid ?? 0)) game.best = { seat: s.owner, who: game.cast[s.r], side: s.side, paid: s.paid, raceNo: game.raceNo };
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
    return { steps: mine.reduce((n, c) => n + (c.k === 'go' ? c.n : c.k === 'veer' ? 1 : 0), 0), veers: mine.filter((c) => c.k === 'veer').length, mishaps: mine.filter((c) => c.k === 'trip' || c.k === 'turn').length };
  });
}

export function viewFor(game, seat, ctx = {}) {
  const me = game.players[seat];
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
      turn: turnOf(game), market: game.market.map((s) => (game.phase === 'race' && s.owner !== null ? { ...s, now: worth(s, race, order) * MULT[game.raceNo - 1] } : s)), open: available(game.market).map((s) => s.id), round: game.pick < game.players.length ? 1 : 2,
      order: game.order, pick: game.pick, best: game.best, wilds: WILDS[game.raceNo - 1], form: formGuide(game.deck), hand: me.hand, planted: me.planted, gadget: me.gadget, queued: game.pending.map((s) => ({ kind: s.kind, seat: s.seat, target: s.target, d: s.d })), result: game.phase === 'payout' || game.phase === 'final' ? game.result : null,
      race: { racers: race.racers, gravy: race.gravy, jelly: race.jelly, seq: race.seq, card: race.card, events: race.events, lap: race.cardLap, left: race.deck?.length ?? 0, total: race.all.length, skipped: race.skipped, over: race.over, served: race.served, meddleIn: Math.min(...MEDDLE_AT.filter((n) => n > race.flips)) - race.flips || 0 },
    }),
  };
}
