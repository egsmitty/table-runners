// Boots the real server and plays over real sockets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { io } from 'socket.io-client';

const until = async (fn, what = String(fn)) => {
  for (let i = 0; i < 6000; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.fail(`timed out waiting for ${what}`);
};
const ask = (s, event, data) => s.timeout(4000).emitWithAck(event, data);

test('a family of five plays a whole game, with one dropout and one reconnect', { timeout: 60000 }, async (t) => {
  const port = 34891;
  const server = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], { env: { ...process.env, PORT: port, PACE: '0.002', AWAY_MS: '300' } });
  server.stderr.on('data', (d) => assert.fail(`server error: ${d}`));
  const sockets = [];
  t.after(() => (sockets.forEach((s) => s.close()), server.kill()));
  await once(server.stdout, 'data');
  const play = (s) => {
    const v = s.state;
    if (v.phase === 'bet' && v.turn === v.me) s.emit('bet', { id: v.open[0] });
    if (v.phase === 'plant' && !v.planted) s.emit('plant', { index: 0 });
    if (v.phase === 'payout' && !v.players[v.me].ready) s.emit('ready', {});
  };
  const connect = () => {
    const s = io(`http://localhost:${port}`, { forceNew: true });
    s.on('state', (v) => ((s.state = v), s.auto && play(s)));
    sockets.push(s);
    return s;
  };
  const token = (i) => String(i).repeat(32);
  const s = Array.from({ length: 5 }, connect);
  const { code } = await ask(s[0], 'create', { name: 'Ann', token: token(0) });
  for (let i = 1; i < 5; i++) assert.ok((await ask(s[i], 'join', { code, name: `P${i}`, token: token(i) })).code);
  assert.ok((await ask(connect(), 'create', null)).error);
  assert.equal((await fetch(`http://localhost:${port}/qr/${code}`)).status, 200);
  assert.equal((await fetch(`http://localhost:${port}/three/three.module.js`)).status, 200);
  s[2].emit('lobby', { change: 'start' });
  s.forEach((x) => (x.auto = true));
  await until(() => s.every((x) => x.state?.players.length === 5));
  assert.equal(s[0].state.phase, 'lobby', 'only the host starts');
  await ask(s[0], 'lobby', { change: 'start' });
  await until(() => s[1].state.phase === 'race');
  assert.match((await ask(connect(), 'join', { code, name: 'Late', token: token(9) })).error, /started/);
  s[4].close(); // a bot stands in
  await until(() => s[0].state.raceNo === 2 && s[0].state.phase === 'race');
  s[4] = connect();
  assert.equal((await ask(s[4], 'visit', { code, token: token(4) })).status, 'seated');
  s[4].auto = true;
  await until(() => s[4].state?.phase === 'final', 'the final');
  assert.equal(s[4].state.me, 4);
  await ask(s[0], 'lobby', { change: 'open' });
  await until(() => s[3].state.phase === 'lobby');
});

test('the clock waits while nobody is there', { timeout: 20000 }, async (t) => {
  const port = 34893;
  const server = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], { env: { ...process.env, PORT: port, TURN_MS: '2000' } });
  const sockets = [];
  t.after(() => (sockets.forEach((s) => s.close()), server.kill()));
  await once(server.stdout, 'data');
  const connect = () => {
    const s = io(`http://localhost:${port}`, { forceNew: true });
    s.on('state', (v) => (s.state = v));
    sockets.push(s);
    return s;
  };
  const token = 'b'.repeat(32);
  let s = connect();
  const { code } = await ask(s, 'create', { name: 'Ann', token });
  await ask(s, 'lobby', { change: 'bot' });
  await ask(s, 'lobby', { change: 'start' });
  s.close();
  await new Promise((r) => setTimeout(r, 2500));
  s = connect();
  await ask(s, 'visit', { code, token });
  await until(() => s.state);
  assert.ok(s.state.clock > 1000, `the clock kept most of its time: ${s.state.clock}`);
  assert.equal(s.state.planted, null);
});

test('a player who sits still is helped along', { timeout: 20000 }, async (t) => {
  const port = 34892;
  const server = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], { env: { ...process.env, PORT: port, PACE: '0.002', TURN_MS: '150' } });
  const s = io(`http://localhost:${port}`, { forceNew: true, autoConnect: false });
  t.after(() => (s.close(), server.kill()));
  await once(server.stdout, 'data');
  s.connect();
  s.on('state', (v) => (s.state = v));
  await ask(s, 'create', { name: 'Ann', token: 'a'.repeat(32) });
  await ask(s, 'lobby', { change: 'bot' });
  await ask(s, 'lobby', { change: 'start' });
  await until(() => s.state?.phase === 'final', 'the end without touching anything');
});
