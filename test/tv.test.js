// TV mode: a screen without a seat, and phones that never run ahead of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { io } from 'socket.io-client';
import * as g from '../game.js';
import { createFlat } from '../public/flat.js';
import { showTime } from '../public/shared.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what = String(fn)) => {
  for (let i = 0; i < 6000; i++) {
    if (await fn()) return;
    await sleep(5);
  }
  assert.fail(`timed out waiting for ${what}`);
};
const ask = (s, event, data = {}) => s.timeout(4000).emitWithAck(event, data);
const TV = 'f'.repeat(32);
const token = (i) => String(i).repeat(32);

// Every key that only one player may see. In the list of players `planted` is just yes or no.
function secretsIn(view) {
  const found = [];
  (function look(x, path) {
    if (!x || typeof x !== 'object') return;
    for (const [k, v] of Object.entries(x)) {
      if (['hand', 'gadget', 'open', 'id', 'deck', 'all'].includes(k) && !(k === 'id' && /^\.market/.test(path))) found.push(`${path}.${k}`);
      if (k === 'planted' && typeof v !== 'boolean') found.push(`${path}.${k}`);
      look(v, `${path}.${k}`);
    }
  })(view, '');
  return found;
}

test('a spectator sees nothing that belongs to one player', () => {
  const game = g.createGame();
  g.addPlayer(game, token(1), 'Robin');
  g.addPlayer(game, token(2), 'Sam');
  const seen = new Set();
  const check = () => {
    seen.add(game.phase);
    const view = g.spectatorView(game, { host: 0 });
    assert.deepEqual(secretsIn(view), []);
    assert.equal(view.me, -1);
    const text = JSON.stringify(view);
    assert.ok(!text.includes(token(1)) && !text.includes(token(2)), 'no tokens');
    // Other secrets, same picture.
    if (game.phase === 'lobby' || game.meddling) return;
    const other = structuredClone(game);
    for (const p of other.players) Object.assign(p, { hand: [{ k: 'cat' }, { k: 'bell' }, { k: 'yank' }], gadget: 'horn', ...(p.planted && { planted: { k: 'cat' } }) });
    if (other.race.deck) other.race.deck.reverse();
    assert.deepEqual(g.spectatorView(other, { host: 0 }), view);
  };
  check();
  g.start(game);
  while (game.phase !== 'final') {
    check();
    if (game.phase === 'plant') g.plant(game, game.players.findIndex((p) => !p.planted), 1);
    else if (game.phase === 'bet') g.bet(game, g.turnOf(game), g.available(game.market, g.turnOf(game))[0].id);
    else if (game.phase === 'payout') g.ready(game, game.players.findIndex((p) => !p.ready));
    else g.advance(game);
  }
  check();
  assert.deepEqual([...seen], ['lobby', 'plant', 'bet', 'race', 'payout', 'final']);
});

test('a phone tells what happened only after the TV has shown it', { timeout: 10000 }, async () => {
  const pace = 0.05;
  const racers = [0, 1, 2, 3].map((lane) => ({ lane, y: 0, dir: 1, down: false, stuck: 0, nap: false, wrap: false, out: 0, place: 0 }));
  const told = [];
  let begin = Date.now();
  const note = (what) => told.push([what, Date.now() - begin]);
  const flat = createFlat({ card: () => note('card'), event: (ev) => note(ev.e), board: () => {}, done: (r) => note(`done ${r.seq}`) }, pace);
  await flat.sync(1, { seq: 0, racers, events: [] });
  const race = { seq: 1, racers, card: { k: 'trip', r: 0 }, events: [{ e: 'topple', i: 0 }, { e: 'fall', i: 1 }] };
  begin = Date.now();
  const busy = flat.sync(1, race);
  assert.ok(flat.busy);
  await busy;
  assert.deepEqual(told.map(([w]) => w), ['done 0', 'card', 'topple', 'fall', 'done 1']);
  const at = Object.fromEntries(told);
  assert.ok(at.topple >= (1500 + 1200) * pace, `topple at ${at.topple}`);
  assert.ok(at.fall >= (1500 + 1200 + 3200) * pace, `fall at ${at.fall}`);
  assert.ok(at['done 1'] < showTime(race) * pace + 60, 'and it does not fall behind either');
  // A refresh in the middle of a card: nothing until the TV is done with it.
  told.length = 0;
  begin = Date.now();
  const fresh = createFlat({ card: () => note('card'), event: () => note('event'), board: () => note('board'), done: () => note('done') }, pace);
  const wait = fresh.sync(1, { ...race, show: 200 });
  assert.ok(fresh.busy);
  await wait;
  assert.deepEqual(told.map(([w]) => w), ['done']);
  assert.ok(told[0][1] >= 195, `after ${told[0][1]}`);
});

async function boot(t, port, env = {}) {
  const server = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], { env: { ...process.env, PORT: port, PACE: '0.002', ...env } });
  server.stderr.on('data', (d) => assert.fail(`server error: ${d}`));
  const sockets = [];
  t.after(() => (sockets.forEach((s) => s.close()), server.kill()));
  await once(server.stdout, 'data');
  return {
    get: async (path) => (await fetch(`http://localhost:${port}${path}`)).json(),
    connect() {
      const s = io(`http://localhost:${port}`, { forceNew: true });
      s.on('state', (v) => {
        s.state = v;
        s.seen?.(v);
        if (!s.auto) return;
        if (v.phase === 'bet' && v.turn === v.me) s.emit('bet', { id: v.open[0] });
        if (v.phase === 'plant' && !v.planted) s.emit('plant', { index: 0 });
        if (v.phase === 'payout' && !v.players[v.me].ready) s.emit('ready', {});
      });
      s.on('removed', () => (s.removed = true));
      s.on('react', (r) => (s.react = r));
      sockets.push(s);
      return s;
    },
  };
}
async function table(on) {
  const tv = on.connect();
  const { code } = await ask(tv, 'create', { tv: true, token: TV });
  const phones = [on.connect(), on.connect()];
  for (const [i, name] of ['Robin', 'Sam'].entries()) assert.equal((await ask(phones[i], 'join', { code, name, token: token(i + 1) })).code, code);
  return { tv, phones, code };
}

test('two phones play a whole game on a TV, which never gets to see a secret', { timeout: 60000 }, async (t) => {
  const on = await boot(t, 34894);
  const tv = on.connect();
  const phases = new Set();
  tv.seen = (v) => {
    phases.add(v.phase);
    assert.deepEqual(secretsIn(v), []);
    assert.equal(v.me, -1);
  };
  const { code } = await ask(tv, 'create', { tv: true, token: TV });
  await until(() => tv.state);
  assert.equal(tv.state.players.length, 0, 'the TV takes no seat');
  assert.equal(await on.get(`/tv/${code}`), true);
  assert.equal(await on.get('/tv/XXXXX'), false);
  await ask(tv, 'lobby', { change: 'bot' });
  await ask(tv, 'lobby', { change: 'bot' });
  assert.match((await ask(tv, 'lobby', { change: 'start' })).error, /phone/, 'not without any people');
  await ask(tv, 'lobby', { change: 'remove', seat: 1 });
  const [robin, sam] = [on.connect(), on.connect()];
  assert.equal((await ask(robin, 'visit', { code, token: token(1) })).tv, true);
  await ask(robin, 'join', { code, name: 'Robin', token: token(1) });
  await ask(sam, 'join', { code, name: 'Sam', token: token(2) });
  await until(() => tv.state.players.length === 3);
  assert.equal(tv.state.players[tv.state.host].name, 'Robin', 'the first person to sit down');
  // The TV cannot play, whatever it sends.
  sam.emit('lobby', { change: 'start' });
  for (const [event, data] of [['plant', { index: 0 }], ['bet', { id: 'r0-0' }], ['ready', {}], ['react', { emoji: '🎉' }]]) tv.emit(event, data);
  await ask(robin, 'lobby', { change: 'start' }); // from a phone
  await until(() => [tv, robin, sam].every((x) => x.state?.phase === 'plant')); // they do not all hear it at the same moment
  assert.equal(robin.state.hand.length, 3);
  assert.deepEqual(robin.state.tv, { on: true, phones: false });
  sam.emit('react', { emoji: '🎉' });
  await until(() => tv.react && robin.react);
  robin.auto = sam.auto = true;
  robin.emit('plant', { index: 0 });
  sam.emit('plant', { index: 0 });
  await until(() => tv.state.phase === 'final', 'the final');
  assert.deepEqual([...phases], ['lobby', 'plant', 'bet', 'race', 'payout', 'final']);
  await ask(tv, 'lobby', { change: 'open' }); // and again, from the TV
  await until(() => robin.state.phase === 'lobby');
});

test('the race waits for a TV that was refreshed', { timeout: 20000 }, async (t) => {
  const on = await boot(t, 34895, { PACE: '0.05' });
  const { tv, phones, code } = await table(on);
  phones.forEach((p) => (p.auto = true));
  await ask(tv, 'lobby', { change: 'start' });
  await until(() => phones[0].state.phase === 'race' && phones[0].state.race.seq === 1);
  tv.close();
  await until(() => phones[0].state.tv.on === false);
  const { seq } = phones[0].state.race;
  await sleep(1200);
  phones[1].emit('react', { emoji: '🎉' });
  assert.equal(phones[0].state.race.seq, seq, 'no more cards while nobody can see them');
  const back = on.connect();
  assert.equal((await ask(back, 'visit', { code, token: TV })).status, 'tv');
  await until(() => phones[0].state.race.seq > seq);
  assert.equal(phones[0].state.tv.on, true);
  assert.equal(back.state.me, -1);
  // Phones that go to sleep do not stop the race on the TV.
  const from = back.state.race.seq;
  phones.forEach((p) => p.close());
  await until(() => back.state.race.seq > from + 1 || back.state.phase === 'payout');
});

test('players carry on without a TV that is gone, and it can come back', { timeout: 20000 }, async (t) => {
  const on = await boot(t, 34896, { PACE: '0.05' });
  const { tv, phones: [robin, sam], code } = await table(on);
  robin.auto = sam.auto = true;
  assert.ok((await ask(robin, 'phones')).error, 'not while the TV is there');
  await ask(robin, 'lobby', { change: 'start' });
  await until(() => robin.state.phase === 'race' && robin.state.race.seq === 1);
  tv.close();
  await until(() => robin.state.tv.on === false);
  assert.ok((await ask(sam, 'phones')).ok);
  await until(() => robin.state.race.seq > 2);
  assert.equal(robin.state.tv.phones, true);
  assert.equal(await on.get(`/tv/${code}`), false, 'so a phone loads the 3D again');
  const back = on.connect();
  await ask(back, 'visit', { code, token: TV });
  await until(() => robin.state.tv.on && !robin.state.tv.phones);
  // Stopping on purpose is for good.
  await ask(back, 'leave');
  await until(() => !('tv' in robin.state));
  assert.equal((await ask(on.connect(), 'visit', { code, token: TV })).status, 'playing');
  const { seq } = robin.state.race;
  await until(() => robin.state.race.seq !== seq || robin.state.phase !== 'race');
});

test('a TV on its own is not a game, and its table is cleared', { timeout: 20000 }, async (t) => {
  const on = await boot(t, 34897, { EMPTY_MS: '700' });
  const { tv, phones, code } = await table(on);
  assert.equal(await on.get('/playing'), 1);
  phones[0].auto = phones[1].auto = true;
  await ask(tv, 'lobby', { change: 'start' });
  await until(() => tv.state.phase !== 'lobby');
  for (const p of phones) await ask(p, 'leave');
  await until(() => tv.state.phase === 'lobby' && tv.state.players.length === 0, 'a fresh table');
  assert.equal(await on.get('/playing'), 1, 'somebody may be about to scan the code');
  await until(async () => (await on.get('/playing')) === 0);
  await until(() => tv.removed);
  assert.equal((await ask(tv, 'visit', { code, token: TV })).status, 'missing');
  // Stopping an empty one clears it at once.
  const other = await ask(tv, 'create', { tv: true, token: TV });
  await ask(tv, 'leave');
  assert.equal((await ask(tv, 'visit', { code: other.code, token: TV })).status, 'missing');
});
