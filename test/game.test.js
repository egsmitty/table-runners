import test from 'node:test';
import assert from 'node:assert/strict';
import * as g from '../game.js';
import { choosePlant, chooseSlip } from '../bot.js';

const stacked = (...cards) => ({ ...g.newRace(cards), deck: [...cards].reverse() });
const run = (race, n) => { for (let i = 0; i < n; i++) g.flip(race); return race; };

test('running into someone shoves them, and the edge is final', () => {
  const race = stacked({ k: 'veer', r: 0, d: 1 }, { k: 'go', r: 1, n: 1 }, { k: 'veer', r: 1, d: -1 }, { k: 'tilt', d: -1 }, { k: 'tilt', d: -1 });
  run(race, 2); // 0 stands at lane 2, row 1 ; 1 steps up to lane 2, row 1 and shoves
  assert.deepEqual([race.racers[0].lane, race.racers[0].y, race.racers[1].y], [2, 2, 1]);
  run(race, 1);
  assert.equal(race.racers[1].lane, 1);
  run(race, 2);
  assert.ok(race.racers[1].out && !race.racers[0].out);
});

test('toppled racers spend a card getting up, and running backwards off the table is out', () => {
  const race = run(stacked({ k: 'trip', r: 2 }, { k: 'go', r: 2, n: 3 }, { k: 'turn', r: 2 }, { k: 'go', r: 2, n: 1 }, { k: 'cat' }), 2);
  assert.deepEqual([race.racers[2].down, race.racers[2].y], [false, 0]);
  run(race, 2);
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

test('thumping while the deck waits to be shuffled is safe', () => {
  const game = newGame(2);
  game.phase = 'race';
  game.race = run(stacked({ k: 'trip', r: 0 }), 1);
  assert.equal(game.race.deck, null);
  assert.equal(g.thump(game, 0, 1), null);
  assert.ok(g.thump(game, 0, 1), 'only once');
  g.advance(game);
  assert.ok(game.race.served);
});

function newGame(n) {
  const game = g.createGame();
  for (let i = 0; i < n; i++) g.addPlayer(game, `${i}`, `P${i}`);
  g.start(game);
  return game;
}

test('secrets stay secret, and turns are enforced', () => {
  const game = newGame(5);
  assert.ok(g.bet(game, (g.turnOf(game) + 1) % 5, 'r0-0'));
  assert.ok(g.bet(game, g.turnOf(game), 'r0-1'), 'the best slip goes first');
  for (let i = 0; i < 5; i++) assert.equal(g.bet(game, g.turnOf(game), `r${i % 4}-${i >> 2}`), null);
  assert.equal(game.phase, 'plant');
  g.plant(game, 0, 1);
  const view = g.viewFor(game, 1);
  assert.equal(view.players[0].planted, true);
  assert.ok(!('hand' in view.players[0]) && !('deck' in view) && !('deck' in view.race) && !('all' in view.race));
  assert.equal(view.planted, null);
});

test('200 whole games with 2 to 6 players end properly', () => {
  for (let t = 0; t < 200; t++) {
    const game = newGame(2 + (t % 5));
    let steps = 0;
    while (game.phase !== 'final') {
      assert.ok(++steps < 2000);
      const seats = game.players.map((_, i) => i);
      if (game.phase === 'bet') assert.equal(g.bet(game, g.turnOf(game), chooseSlip(g.viewFor(game, g.turnOf(game)), 2)), null);
      else if (game.phase === 'plant') seats.forEach((i) => assert.equal(g.plant(game, i, choosePlant(g.viewFor(game, i))), null));
      else if (game.phase === 'race') {
        if (steps % 23 === 0) g.thump(game, t % game.players.length, 1);
        else g.advance(game);
        const spots = game.race.racers.filter((x) => !x.out && !x.place).map((x) => `${x.lane},${x.y}`);
        assert.equal(new Set(spots).size, spots.length, 'nobody shares a square');
      } else seats.forEach((i) => g.ready(game, i));
    }
    assert.ok(game.players.every((p) => p.coins >= 0) && game.raceNo === 3);
  }
});
