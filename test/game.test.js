import test from 'node:test';
import assert from 'node:assert/strict';
import * as g from '../game.js';
import { applyEvent, SHOW } from '../public/shared.js';
import { choosePlant, chooseSlip, hunch } from '../bot.js';

const stacked = (...cards) => ({ ...g.newRace(cards), deck: [...cards].reverse() });
const run = (race, n) => { for (let i = 0; i < n; i++) g.flip(race); return race; };

test('running over someone knocks them down, and running over them again kicks them off', () => {
  const race = stacked({ k: 'veer', r: 0, d: 1 }, { k: 'go', r: 1, n: 1 }, { k: 'turn', r: 1 }, { k: 'go', r: 1, n: 1 }, { k: 'cat' });
  run(race, 2); // 0 stands at lane 2, row 1 ; 1 lands on them and carries on to row 2
  const [a, b] = race.racers;
  assert.deepEqual([a.lane, a.y, a.down, b.lane, b.y, b.down], [2, 1, true, 2, 2, false]);
  run(race, 2); // 1 turns round and comes back
  assert.ok(a.out && !b.out);
  assert.deepEqual([b.lane, b.y], [2, 1]);
  assert.deepEqual(race.events.map((ev) => ev.e), ['move', 'kick', 'fall']);
});

test('one dash runs over somebody only once, and nobody ever shares a square', () => {
  const race = run(stacked({ k: 'veer', r: 0, d: 1 }, { k: 'go', r: 1, n: 3 }, { k: 'cat' }), 2);
  assert.deepEqual([race.racers[0].down, race.racers[0].out, race.racers[1].y], [true, 0, 3]);
});

test('on the floor every move is one square, and only a second wind gets you up', () => {
  const race = run(stacked({ k: 'trip', r: 2 }, { k: 'go', r: 2, n: 3 }, { k: 'veer', r: 2, d: 1 }, { k: 'bell' }, { k: 'turn', r: 2 }, { k: 'go', r: 2, n: 2 }, { k: 'up', r: 2 }, { k: 'cat' }), 2);
  const at = () => (({ lane, y, dir, down }) => [lane, y, dir, down])(race.racers[2]);
  assert.deepEqual(at(), [3, 1, 1, true]);
  run(race, 1);
  assert.deepEqual(at(), [4, 2, 1, true], 'sidesteps still work');
  run(race, 1);
  assert.deepEqual(at(), [4, 3, 1, true], 'the bell too');
  run(race, 2);
  assert.deepEqual(at(), [4, 2, -1, true], 'and turning round');
  run(race, 1);
  assert.deepEqual(at(), [4, 3, 1, false]);
  const cork = run(stacked({ k: 'trip', r: 3 }, { k: 'bell' }, { k: 'rocket' }, { k: 'cat' }), 3);
  assert.deepEqual([cork.racers[3].down, cork.racers[3].y], [true, 4]);
});

test('bubble wrap takes the knock, and leaves honey as it was on both sides', () => {
  const race = stacked({ k: 'veer', r: 0, d: 1 }, { k: 'cat' });
  Object.assign(race.racers[1], { stuck: 2, wrap: true, y: 1 });
  const copy = structuredClone(race.racers);
  g.flip(race);
  race.events.forEach((ev) => applyEvent(copy, ev));
  assert.ok(race.events.some((ev) => ev.e === 'popped'));
  assert.deepEqual([race.racers[1].stuck, race.racers[1].wrap, race.racers[1].down], [2, false, false]);
  assert.equal(copy[1].stuck, 2);
});

test('the three secret cards are always different, even at a full table', () => {
  for (let t = 0; t < 1500; t++) {
    const { players } = newGame(6);
    for (const { hand } of players) {
      assert.equal(hand.length, 3);
      assert.equal(new Set(hand.map(({ k, r, n, d }) => [k, r, n, d].join())).size, 3, JSON.stringify(hand));
    }
  }
});

test('a nap costs the next card, a second wind ends it, and waving costs only itself', () => {
  const race = run(stacked({ k: 'nap', r: 1 }, { k: 'trip', r: 1 }, { k: 'go', r: 1, n: 2 }, { k: 'wave', r: 1 }, { k: 'nap', r: 1 }, { k: 'up', r: 1 }, { k: 'cat' }), 2);
  const x = race.racers[1];
  assert.deepEqual([x.nap, x.down, x.y], [false, false, 0], 'they slept through the trip');
  run(race, 2);
  assert.equal(x.y, 2);
  run(race, 1);
  assert.ok(x.nap);
  run(race, 1);
  assert.deepEqual([x.nap, x.y], [false, 3]);
});

test('running backwards off the table is out', () => {
  const race = run(stacked({ k: 'turn', r: 2 }, { k: 'go', r: 2, n: 2 }, { k: 'go', r: 2, n: 1 }, { k: 'cat' }), 2);
  assert.deepEqual([race.racers[2].out, race.racers[2].y], [0, -2], 'two spare squares behind the start');
  run(race, 1);
  assert.ok(race.racers[2].out);
});

test('gravy topples and is used up, and the race ends at three finishers', () => {
  const race = stacked({ k: 'go', r: 0, n: 2 }, { k: 'trip', r: 2 }, { k: 'trip', r: 3 });
  race.gravy = [{ lane: 1, y: 2 }];
  g.flip(race);
  assert.ok(race.racers[0].down && race.slipped && !race.gravy.length);
  const sprint = run(stacked(...[0, 1, 2].map((r) => ({ k: 'go', r, n: g.LENGTH })), { k: 'cat' }), 3);
  assert.ok(sprint.over && !sprint.served);
  assert.deepEqual(g.ranking(sprint).slice(0, 3), [0, 1, 2]);
});

test('toppling twice without getting up means rolling off the table', () => {
  const race = run(stacked({ k: 'trip', r: 2 }, { k: 'trip', r: 2 }, { k: 'cat' }), 2);
  assert.ok(race.racers[2].out);
  assert.deepEqual(race.events.map((ev) => ev.e), ['roll', 'fall']);
  const up = run(stacked({ k: 'trip', r: 2 }, { k: 'up', r: 2 }, { k: 'trip', r: 2 }, { k: 'cat' }), 3);
  assert.ok(up.racers[2].down && !up.racers[2].out, 'getting up in between saves them');
});

test('a second wind gets you up, turned round and moving', () => {
  const race = run(stacked({ k: 'go', r: 1, n: 3 }, { k: 'turn', r: 1 }, { k: 'trip', r: 1 }, { k: 'up', r: 1 }, { k: 'cat' }), 4);
  assert.deepEqual((({ y, dir, down }) => [y, dir, down])(race.racers[1]), [4, 1, false]);
  const game = newGame(3);
  assert.deepEqual(game.deck.filter((c) => c.k === 'up').map((c) => c.r).sort(), [0, 1, 2, 3], 'one each in every deck');
});

test('the fallen fill up from 4th, and the last one standing takes what is left', () => {
  const twice = (r) => [{ k: 'trip', r }, { k: 'trip', r }];
  const race = run(stacked({ k: 'go', r: 0, n: g.LENGTH }, ...twice(1), ...twice(2), { k: 'cat' }), 5);
  assert.ok(race.over);
  assert.deepEqual(g.ranking(race), [0, 3, 2, 1]);
  assert.equal(race.racers[3].place, 2);
});

test('only a risky side bet can cost coins', () => {
  const race = run(stacked(...[0, 1, 2].map((r) => ({ k: 'go', r, n: g.LENGTH })), { k: 'cat' }), 3);
  const { market, players } = newGame(2);
  assert.ok(players.every((p) => p.coins === 10));
  for (const s of market) for (const risky of [false, true]) {
    const n = g.worth({ ...s, risky }, race);
    assert.ok(n >= 0 || (s.side && risky), s.id);
  }
  const [yes, no] = ['yes', 'no'].map((a) => ({ side: 'smash', yes: a === 'yes', ...g.SIDE.smash[a], risky: false }));
  assert.deepEqual([g.worth(yes, race), g.worth({ ...yes, risky: true }, race) < 0, g.worth(no, race) > 0], [0, true, true]);
});

test('nobody can answer both yes and no', () => {
  const game = newGame(2);
  g.plant(game, 0, 0), g.plant(game, 1, 0);
  const a = g.turnOf(game);
  const { side } = game.market.find((s) => s.side);
  g.bet(game, a, `${side}-yes`, true);
  assert.ok(game.market.find((s) => s.id === `${side}-yes`).risky);
  assert.ok(g.available(game.market, 1 - a).some((s) => s.id === `${side}-no`));
  assert.ok(!g.available(game.market, a).some((s) => s.id === `${side}-no`));
});

test('every race draws two different questions, and all four come up', () => {
  const seen = new Set();
  for (let i = 0; i < 100; i++) {
    const sides = newGame(2).market.filter((s) => s.side);
    const topics = new Set(sides.map((s) => s.side));
    assert.deepEqual([sides.length, topics.size], [4, 2]);
    topics.forEach((s) => seen.add(s));
  }
  assert.equal(seen.size, 4);
});

test('a bot always picks a slip it may take, and rarely a risky one', () => {
  let risky = 0;
  for (let i = 0; i < 300; i++) {
    const game = newGame(2);
    g.plant(game, 0, 0), g.plant(game, 1, 0);
    const seat = g.turnOf(game);
    const pick = hunch(g.viewFor(game, seat));
    assert.equal(g.bet(game, seat, pick.id, pick.risky) ?? null, null);
    risky += pick.risky;
  }
  assert.ok(risky > 5 && risky < 70, `${risky} of 300`);
});

test('thumping while the deck waits to be shuffled is safe', () => {
  const game = newGame(2);
  game.phase = 'race';
  game.race = run(stacked({ k: 'trip', r: 0 }), 1);
  game.meddling = { slots: 2, passed: [] };
  assert.equal(game.race.deck, null);
  assert.equal(g.thump(game, 0, 1), null);
  assert.ok(g.thump(game, 0, 1), 'only once');
  g.advance(game); // the thump
  assert.equal(game.race.racers[0].lane, 2);
  g.advance(game); // the last card
  assert.ok(game.race.served);
});

test('gadgets: pepper, honey and the switch', () => {
  const game = newGame(4);
  game.phase = 'race';
  assert.ok(g.fire(game, 0, 0), 'not before the first card');
  game.race = stacked(...Array.from({ length: 9 }, () => ({ k: 'go', r: 3, n: 1 })));
  const { racers } = game.race;
  const open = () => (game.meddling = { slots: 2, passed: [] });
  open();
  ['wrap', 'pepper', 'honey', 'switch'].forEach((k, i) => (game.players[i].gadget = k));
  assert.equal(g.fire(game, 0, 0), null);
  assert.ok(g.fire(game, 0, 0), 'one each');
  g.advance(game);
  assert.ok(racers[0].wrap);
  racers[0].y = 3;
  assert.ok(g.fire(game, 1, 0), 'only when the race stops for it');
  open();
  g.fire(game, 1, 0);
  g.advance(game);
  assert.equal(racers[0].y, 1);
  open();
  g.fire(game, 2, 3);
  g.advance(game);
  run(game.race, 2);
  assert.equal(racers[3].y, 0, 'honey eats two cards');
  run(game.race, 1);
  assert.equal(racers[3].y, 1);
  open();
  g.fire(game, 3, 1); // swaps with the racer just ahead, here Admiral Squeak
  g.advance(game);
  assert.deepEqual([racers[1].y, racers[1].lane, racers[3].lane], [1, 4, 2]);
});

test('encore plays the last racer card again, and first and last can trade places', () => {
  const race = run(stacked({ k: 'encore' }, { k: 'go', r: 2, n: 2 }, { k: 'encore' }, { k: 'bell' }, { k: 'trade' }, { k: 'cat' }), 1);
  assert.equal(race.events[0].card, null, 'nothing to repeat yet');
  run(race, 2);
  assert.equal(race.racers[2].y, 4);
  run(race, 2);
  assert.deepEqual([race.racers[2].y, race.racers[2].lane, race.racers[3].y, race.racers[3].lane], [1, 4, 5, 3]);
  const twice = run(stacked({ k: 'trip', r: 1 }, { k: 'encore' }, { k: 'cat' }), 2);
  assert.ok(twice.racers[1].out, 'tripping twice is a roll off the table');
});

test('the baguette flattens one lane, and bubble wrap takes one knock', () => {
  const race = stacked({ k: 'baguette' }, { k: 'trip', r: 0 }, { k: 'trip', r: 0 }, { k: 'cat' });
  g.flip(race, () => 0);
  assert.deepEqual(race.racers.map((x) => x.down), [true, false, false, false]);
  race.racers[0].wrap = true;
  g.flip(race);
  assert.deepEqual([race.racers[0].out, race.racers[0].wrap], [0, false]);
  g.flip(race);
  assert.ok(race.racers[0].out);
});

test('the party horn turns a racer round, and back again', () => {
  const game = newGame(2);
  game.phase = 'race';
  game.race = stacked({ k: 'cat' });
  for (const dir of [-1, 1]) {
    game.players[0].gadget = 'horn';
    game.meddling = { slots: 2, passed: [] };
    g.fire(game, 0, 2);
    g.advance(game);
    assert.equal(game.race.racers[2].dir, dir);
  }
});

test('the race stops once for meddling, a few at a time', () => {
  const game = newGame(4);
  for (let i = 0; i < 4; i++) g.plant(game, i, 0);
  while (game.phase === 'bet') g.bet(game, g.turnOf(game), g.available(game.market, g.turnOf(game))[0].id);
  game.race = stacked(...Array.from({ length: 40 }, () => ({ k: 'turn', r: 0 })));
  const stops = [];
  for (let i = 1; i <= 25; i++) {
    g.advance(game);
    if (game.meddling) stops.push(i);
  }
  assert.deepEqual(stops, [9]);
  game.meddling = { slots: 2, passed: [] };
  assert.equal(g.fire(game, 0, 1), null);
  assert.ok(g.thump(game, 0, 1), 'once each');
  assert.equal(g.pass(game, 1), null);
  assert.equal(g.fire(game, 2, 1), null);
  assert.equal(game.meddling, null);
  assert.ok(g.fire(game, 3, 1), 'the places are taken');
});

test('the race does not stop when nobody has anything left to use', () => {
  const game = newGame(3);
  for (let i = 0; i < 3; i++) g.plant(game, i, 0);
  while (game.phase === 'bet') g.bet(game, g.turnOf(game), g.available(game.market, g.turnOf(game))[0].id);
  game.race = stacked(...Array.from({ length: 40 }, () => ({ k: 'turn', r: 0 })));
  for (const p of game.players) Object.assign(p, { gadget: null, thump: false });
  for (let i = 1; i <= 20; i++) {
    g.advance(game);
    assert.equal(game.meddling, null);
  }
});

test('people who left are gone from the next lobby', () => {
  const game = newGame(3);
  Object.assign(game.players[1], { bot: true, left: true });
  game.phase = 'final';
  g.toLobby(game);
  assert.equal(game.players.length, 2);
});

test('a bot never gambles for somebody who is away', () => {
  const game = newGame(2);
  g.plant(game, 0, 0);
  g.plant(game, 1, 0);
  for (let i = 0; i < 15; i++) assert.equal(chooseSlip(g.viewFor(game, g.turnOf(game)), 2, true).risky, false);
});

test('everybody sees the same racers from the lobby on', () => {
  const game = g.createGame();
  g.addPlayer(game, 'a', 'Ann');
  g.addPlayer(game, 'b', 'Ben');
  const seen = [0, 1].map((seat) => g.viewFor(game, seat).cast);
  assert.equal(seen[0].length, 4);
  assert.deepEqual(seen[0], seen[1]);
  g.start(game);
  assert.deepEqual(g.viewFor(game, 1).cast, seen[0], 'and they are the ones who run');
});

test('four of the twelve run, the same four all evening', () => {
  const game = newGame(2);
  const cast = [...game.cast];
  assert.equal(new Set(cast).size, 4);
  assert.ok(cast.every((who) => who >= 0 && who < 12));
  while (game.phase !== 'final') {
    assert.deepEqual(game.cast, cast);
    if (game.phase === 'plant') game.players.forEach((_, i) => g.plant(game, i, 0));
    else if (game.phase === 'bet') g.bet(game, g.turnOf(game), g.available(game.market, g.turnOf(game))[0].id);
    else if (game.phase === 'race') g.advance(game);
    else game.players.forEach((_, i) => g.ready(game, i));
  }
});

test('honey survives a thump, and the second lap is a sugar rush', () => {
  const game = newGame(2);
  game.phase = 'race';
  const race = (game.race = stacked({ k: 'go', r: 0, n: 3 }));
  race.racers[1].stuck = 2;
  g.flip(race);
  game.meddling = { slots: 2, passed: [] };
  g.thump(game, 0, -1);
  g.advance(game);
  assert.deepEqual(race.racers.map((x) => x.lane), [0, 2, 3, 4], 'those behind the stuck one are held up');
  g.flip(race);
  assert.equal(race.events[0].e, 'rush');
});

test('the page can replay every event and end up exactly where the rules did', () => {
  for (let t = 0; t < 300; t++) {
    const race = g.newRace(Array.from({ length: 34 }, (_, i) => [{ k: 'go', r: i % 4, n: 1 + (i % 3) }, { k: 'veer', r: i % 4, d: i % 8 < 4 ? 1 : -1 }, { k: ['trip', 'turn', 'up', 'nap', 'wave'][(i + t) % 5], r: (i >> 1) % 4 }, { k: ['cat', 'bell', 'gravy', 'baguette', 'rocket', 'lazy', 'yank', 'encore', 'trade'][(i + t) % 9] }][i % 5 % 4]));
    if (t % 2) race.racers.forEach((x) => (x.wrap = true));
    while (!race.over) {
      const copy = structuredClone(race.racers);
      g.flip(race);
      race.events.forEach((ev) => applyEvent(copy, ev));
      copy.forEach((x, i) => assert.deepEqual([x.lane, x.y, x.dir, x.down, x.stuck, x.nap, x.wrap, Boolean(x.out), x.place], (({ lane, y, dir, down, stuck, nap, wrap, out, place }) => [lane, y, dir, down, stuck, nap, wrap, Boolean(out), place])(race.racers[i]), JSON.stringify(race.events)));
      const spots = race.racers.filter((x) => !x.out && !x.place).map((x) => `${x.lane},${x.y}`);
      assert.equal(new Set(spots).size, spots.length, 'two racers on one square');
      for (const { e } of race.events) assert.ok(e in SHOW, `${e} needs a length`);
    }
    assert.equal(race.events.at(-1).e, 'end');
  }
});

function newGame(n) {
  const game = g.createGame();
  for (let i = 0; i < n; i++) g.addPlayer(game, `${i}`, `P${i}`);
  g.start(game);
  return game;
}

test('secrets stay secret, and turns are enforced', () => {
  const game = newGame(5);
  assert.equal(game.phase, 'plant');
  assert.ok(g.bet(game, 0, 'r0-0'), 'cards go in before bets');
  g.plant(game, 0, 1);
  const secret = g.viewFor(game, 1);
  assert.ok(secret.players[0].planted && secret.planted === null);
  assert.deepEqual(secret.form, g.formGuide(game.deck), 'the public counts leave the secret cards out');
  for (let i = 1; i < 5; i++) g.plant(game, i, 0);
  assert.equal(game.phase, 'bet');
  assert.ok(g.bet(game, (g.turnOf(game) + 1) % 5, 'r0-0'));
  assert.ok(g.bet(game, g.turnOf(game), 'r0-1'), 'the best slip goes first');
  for (let i = 0; i < 5; i++) assert.equal(g.bet(game, g.turnOf(game), `r${i % 4}-${i >> 2}`), null);
  assert.equal(game.phase, 'bet', 'a second round of bets');
  const view = g.viewFor(game, 1);
  assert.equal(view.players[0].planted, true);
  assert.ok(!('hand' in view.players[0]) && !('deck' in view) && !('deck' in view.race) && !('all' in view.race));
});

test('200 whole games with 2 to 6 players end properly', () => {
  for (let t = 0; t < 200; t++) {
    const game = newGame(2 + (t % 5));
    let steps = 0;
    while (game.phase !== 'final') {
      assert.ok(++steps < 2000);
      const seats = game.players.map((_, i) => i);
      if (game.phase === 'bet') { const { id, risky } = chooseSlip(g.viewFor(game, g.turnOf(game)), 2); assert.equal(g.bet(game, g.turnOf(game), id, risky), null); }
      else if (game.phase === 'plant') seats.forEach((i) => assert.equal(g.plant(game, i, choosePlant(g.viewFor(game, i))), null));
      else if (game.phase === 'race') {
        if (steps % 7 === 0) g.thump(game, t % game.players.length, 1);
        if (steps % 5 === 0) g.fire(game, steps % game.players.length, steps % 4);
        g.advance(game);
        const spots = game.race.racers.filter((x) => !x.out && !x.place).map((x) => `${x.lane},${x.y}`);
        assert.equal(new Set(spots).size, spots.length, 'nobody shares a square');
      } else seats.forEach((i) => g.ready(game, i));
    }
    assert.ok(game.players.every((p) => p.coins >= 0) && game.raceNo === 3);
  }
});
