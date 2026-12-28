import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { io } from 'socket.io-client';
import { addGame, cleanCode, cleanText, findPerson, MAX_GAMES, MAX_PEOPLE, merge, newCabinet, newCabinetCode, news, Refused, rename, snapshot, summary, whoIsWho } from '../cabinet.js';
import * as rules from '../game.js';
import { fileStore, memoryStore, neonStore, openStore, safeText } from '../store.js';

/* ---------- Counting ---------- */

let made = 0;
const DAY = 86_400_000;
// seats: { Robin: [coins, bets] }, a bet is [what, paid, risky]
function evening(seats, bot = -1) {
  const all = Object.values(seats).map(([coins]) => coins);
  const top = Math.max(...all, bot);
  made++;
  return { id: `g${made}`, at: made * DAY, bot: bot > Math.max(...all), seats: Object.entries(seats).map(([name, [coins, bets = []]]) => ({ name, coins, place: 1 + [...all, bot].filter((c) => c > coins).length, last: coins === Math.min(...all) && coins < top, bets })) };
}
const personOf = (doc, name) => summary(doc).people.find((p) => p.name === name);
const holds = (doc, id) => [...summary(doc).records, ...summary(doc).trophies].find((x) => x.id === id);

test('statistics: wins, coins, biggest bet, worst luck and favourite racer', () => {
  const doc = newCabinet('Home');
  addGame(doc, evening({ Robin: [30, [[3, 12, 1], [3, 0, 0], ['smash-yes', -3, 1], [5, 0, 0], [3, 4, 0], [5, 0, 0]]], Sam: [12, [[1, 2, 0]]] }));
  const second = evening({ Robin: [8, [[5, 0, 0], [2, 0, 1], [2, 0, 0], [3, 20, 1]]], Sam: [15, [[1, 5, 0]]] });
  addGame(doc, second);
  const robin = personOf(doc, 'Robin');
  assert.deepEqual([robin.games, robin.wins, robin.coins], [2, 1, 36], 'losses do not count against coins won');
  assert.deepEqual(robin.best, { paid: 20, what: 3, risky: 1, at: second.at });
  assert.equal(robin.duds, 4, 'one in the first evening and three in the second: the run carries on into the next evening');
  assert.equal(robin.dudsAt, second.at);
  assert.deepEqual(robin.fav, { who: 3, times: 4, paid: 3, coins: 36 });
  assert.equal(robin.drought, 1);
  assert.equal(holds(doc, 'bet').value, 20);
  assert.deepEqual(holds(doc, 'champion').names, ['Robin', 'Sam'], 'a shared trophy');
  assert.deepEqual(summary(doc).evenings.map((e) => e.winners), [['Sam'], ['Robin']], 'latest first');
});

test('a draw is won by both, and nobody wins when a bot does', () => {
  const doc = newCabinet();
  addGame(doc, evening({ Robin: [20], Sam: [20] }));
  addGame(doc, evening({ Robin: [20], Sam: [10] }, 25));
  assert.deepEqual(summary(doc).people.map((p) => p.wins), [1, 1]);
  assert.deepEqual(summary(doc).evenings[0].winners, []);
});

test('the news of a game: records, trophies that change hands, and own bests', () => {
  const doc = newCabinet();
  addGame(doc, evening({ Robin: [30, [[3, 12, 1]]], Sam: [12, [[1, 2, 0]]] }));
  const g = evening({ Robin: [40, [[3, 14, 1]]], Sam: [12, [[1, 5, 0]]], Kim: [11, []] });
  addGame(doc, g);
  const list = news(doc, g.id);
  const bet = list.find((n) => n.id === 'bet');
  assert.deepEqual([bet.kind, bet.names, bet.value, bet.was], ['record', ['Robin'], 14, 12]);
  assert.ok(list.some((n) => n.id === 'ownbet' && n.names[0] === 'Sam' && n.was === 2));
  assert.ok(!list.some((n) => n.id === 'ownbet' && n.names[0] === 'Robin'), 'the record already says it');
  assert.ok(list.some((n) => n.id === 'new' && n.names[0] === 'Kim'));
  assert.ok(!list.some((n) => n.id === 'champion'), 'still the same holder');
  assert.deepEqual(news(doc, 'nonsense'), []);
});

test('the same game is only added once', () => {
  const doc = newCabinet();
  const g = evening({ Robin: [30], Sam: [12] });
  assert.equal(addGame(doc, g), true);
  assert.equal(addGame(doc, structuredClone(g)), false);
  assert.equal(doc.games.length, 1);
});

test('names: capitals and spaces do not matter, and two Robins at one table stay two people', () => {
  const doc = newCabinet();
  addGame(doc, evening({ Robin: [30], 'Sam Lee': [12] }));
  addGame(doc, evening({ '  rOBIN ': [30], 'SAM   lee': [12] }));
  assert.deepEqual(doc.people.map((p) => p.name), ['Robin', 'Sam Lee']);
  assert.deepEqual(whoIsWho(doc, ['robin', 'ROBIN', 'Robin']).map((w) => w.name), ['Robin', 'robin 2', 'robin 3'].map((n, i) => (i === 0 ? n : i === 1 ? 'ROBIN 2' : 'Robin 3')));
  for (const name of ['__proto__', 'constructor', '<b>x</b>']) addGame(doc, evening({ [`${name} `]: [5], Robin: [4] }));
  assert.equal(personOf(doc, '<b>x</b>').games, 1);
  assert.equal(personOf(doc, 'constructor').games, 1);
});

test('renaming and merging', () => {
  const doc = newCabinet();
  addGame(doc, evening({ Robin: [30, [[3, 12, 1]]], Sam: [12] }));
  addGame(doc, evening({ Robbin: [5, [[3, 0, 0]]], Sam: [12] }));
  const id = (name) => findPerson(doc, name).id;
  assert.throws(() => rename(doc, id('Robbin'), 'ROBIN'), Refused);
  assert.throws(() => rename(doc, id('Sam'), '   '), Refused);
  assert.throws(() => rename(doc, 99, 'Kim'), Refused);
  assert.throws(() => merge(doc, id('Sam'), id('Robin')), /same table/);
  assert.throws(() => merge(doc, id('Sam'), id('Sam')), Refused);
  merge(doc, id('Robbin'), id('Robin'));
  const robin = personOf(doc, 'Robin');
  assert.deepEqual([robin.games, robin.wins, robin.fav.times, doc.people.length], [2, 1, 2, 2]);
  assert.equal(findPerson(doc, 'robbin').name, 'Robin', 'the typo is known from now on');
  rename(doc, id('Sam'), 'Sammy');
  assert.equal(findPerson(doc, 'sam').name, 'Sammy');
});

test('limits on what people type, and on how much fits', () => {
  assert.equal(cleanText('x'.repeat(5000)).length, 16);
  assert.equal(cleanText({}), '');
  assert.equal(newCabinet('y'.repeat(5000)).name.length, 24);
  assert.equal(newCabinet(null).name, 'Our trophy cabinet');
  const code = newCabinetCode();
  assert.equal(cleanCode(` ${code.toLowerCase()} `), code);
  assert.equal(cleanCode(`https://example.com/#cabinet=${code}`), code);
  for (const bad of [null, {}, '', 'ABCDE', 'A'.repeat(20), 'B'.repeat(21), 'B'.repeat(1e6)]) assert.equal(cleanCode(bad), null);
  const doc = newCabinet();
  doc.people = Array.from({ length: MAX_PEOPLE }, (_, i) => ({ id: i, name: `P${i}`, aka: [] }));
  assert.throws(() => addGame(doc, evening({ Robin: [3] })), Refused);
  assert.equal(doc.games.length, 0);
  assert.equal(addGame(doc, evening({ P1: [3] })), true);
  doc.games.length = MAX_GAMES;
  doc.games.fill({ id: 'x', seats: [] });
  assert.throws(() => addGame(doc, evening({ P1: [3] })), Refused);
});

test('a snapshot comes from the game itself, without bots', () => {
  const game = rules.createGame();
  rules.addPlayer(game, 'a', 'Robin');
  rules.addPlayer(game, 'b', 'Sam');
  rules.addPlayer(game, 'c', 'Lady Doily', true);
  rules.start(game);
  while (game.phase !== 'final') {
    if (game.phase === 'plant') game.players.forEach((_, i) => rules.plant(game, i, 0));
    else if (game.phase === 'bet') rules.bet(game, rules.turnOf(game), rules.available(game.market, rules.turnOf(game))[0].id, true);
    else if (game.phase === 'race') rules.advance(game);
    else game.players.forEach((_, i) => rules.ready(game, i));
  }
  const s = snapshot(game, 'id', 5);
  assert.deepEqual(s.seats.map((x) => x.name), ['Robin', 'Sam']);
  for (const [i, seat] of s.seats.entries()) {
    assert.equal(seat.bets.length, 6);
    assert.equal(seat.coins, game.players[i].coins);
    for (let r = 0; r < 3; r++) if (game.players[i].history[r] > 0) assert.equal(seat.bets[r * 2][1] + seat.bets[r * 2 + 1][1] >= game.players[i].history[r], true);
  }
  game.players[1].coins = 1000;
  assert.deepEqual(snapshot(game, 'id').seats.map((x) => x.place), [2 + (game.players[2].coins > game.players[0].coins), 1]);
});

/* ---------- Stores ---------- */

const folder = () => mkdtempSync(join(tmpdir(), 'trophies-')); // left for the system to clear away

// Speaks just enough of Neon's protocol for the four questions the store asks.
async function standIn(t, kept = new Map()) {
  const seen = { asks: 0, broken: false, loseAnswers: 0, password: '' };
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    seen.asks++;
    seen.address = req.headers['neon-connection-string'];
    if (seen.broken) return res.writeHead(500).end('{"message":"out of order"}');
    const { query, params } = JSON.parse(body);
    const answer = (fields, rows, command) => res.setHeader('content-type', 'application/json').end(JSON.stringify({ fields: fields.map(([name, dataTypeID]) => ({ name, dataTypeID })), rows, rowCount: rows.length, command, rowAsArray: true }));
    const [code, data, rev] = params;
    if (query.startsWith('CREATE')) return answer([], [], 'CREATE');
    if (query.startsWith('SELECT')) return answer([['rev', 23], ['data', 3802]], kept.has(code) ? [[String(kept.get(code).rev), kept.get(code).data]] : [], 'SELECT');
    const now = kept.get(code)?.rev;
    const fits = query.startsWith('INSERT') ? now === undefined : now === Number(rev);
    if (fits) kept.set(code, { rev: (now ?? 0) + 1, data });
    if (seen.loseAnswers-- > 0) return res.destroy(); // saved, but nobody hears about it
    answer([['rev', 23]], fits ? [[String((now ?? 0) + 1)]] : [], 'INSERT');
  });
  server.listen(0, 'localhost');
  await once(server, 'listening');
  t.after(() => server.close());
  return { seen, kept, url: `postgresql://someone:secret@localhost:${server.address().port}/db` };
}

test('every store keeps data apart, and never overwrites a newer version', async (t) => {
  const neon = await standIn(t);
  const file = join(folder(), 'c.json');
  for (const [name, store] of Object.entries({ memory: memoryStore(), file: fileStore(file), neon: neonStore(neon.url) })) {
    assert.equal(await store.get('A'), null, name);
    assert.equal(await store.put('A', { n: 1, text: 'ü"\'; DROP' }, 0), true, name);
    assert.equal(await store.put('A', { n: 9 }, 0), false, `${name}: already there`);
    assert.deepEqual(await store.get('A'), { rev: 1, data: { n: 1, text: 'ü"\'; DROP' } }, name);
    assert.deepEqual((await Promise.all([store.put('A', { n: 2 }, 1), store.put('A', { n: 3 }, 1)])).sort(), [false, true], `${name}: only one of two wins`);
    assert.equal((await store.get('A')).rev, 2, name);
    assert.equal(await store.get('B'), null, name);
  }
  assert.equal((await fileStore(file).get('A')).rev, 2, 'and the file is still there for the next one');
});

test('CABINET_DB decides, and the password never ends up in the log', async () => {
  const lines = [];
  const log = (line) => lines.push(line);
  assert.equal(openStore({}, log), null);
  assert.equal(lines.length, 0);
  assert.equal(openStore({ CABINET_DB: 'someone:secret@host' }, log), null);
  assert.equal(openStore({ CABINET_DB: 'postgresql://u:secret@[x/db' }, log), null);
  assert.equal(openStore({ CABINET_DB: 'file:x.json', RENDER: 'true' }, log), null, 'files do not survive there');
  assert.ok(openStore({ CABINET_DB: "psql 'postgresql://u:secret@db.example.com/x?sslmode=require'" }, log));
  assert.equal(lines.length, 3);
  assert.ok(!lines.join().includes('secret'));
  assert.ok(!safeText(new Error('bad: postgresql://u:secret@host/db')).includes('secret'));
});

/* ---------- The real server ---------- */

const until = async (fn, what = String(fn)) => {
  for (let i = 0; i < 4000; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.fail(`timed out waiting for ${what}`);
};
const ask = (s, event, data = {}) => s.timeout(4000).emitWithAck(event, data);
async function boot(t, port, env) {
  const server = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], { env: { ...process.env, CABINET_DB: '', RENDER: '', PORT: port, PACE: '0.002', CABINET_RETRY: '30,30,30', ...env } });
  const sockets = [];
  const out = { log: '' };
  for (const stream of [server.stdout, server.stderr]) stream.on('data', (d) => (out.log += d));
  t.after(() => (sockets.forEach((s) => s.close()), server.kill()));
  await until(() => out.log.includes('localhost'), 'the server');
  out.stop = async () => (sockets.forEach((s) => s.close()), server.kill(), await once(server, 'exit'));
  out.connect = (letter) => {
    const s = io(`http://localhost:${port}`, { forceNew: true });
    s.token = letter.repeat(32);
    s.news = [];
    s.on('cabinet', (c) => (s.cabinet = c, s.news.push(c)));
    s.on('state', (v) => {
      s.state = v;
      if (!s.auto) return;
      if (v.phase === 'bet' && v.turn === v.me) s.emit('bet', { id: v.open[0] });
      if (v.phase === 'plant' && !v.planted) s.emit('plant', { index: 0 });
      if (v.phase === 'payout' && !v.players[v.me].ready) s.emit('ready', {});
    });
    sockets.push(s);
    return s;
  };
  // Robin hosts, Sam joins, and a bot takes the third chair.
  out.table = async (names = ['Robin', 'Sam']) => {
    const s = names.map((_, i) => out.connect('abcdef'[i]));
    const { code } = await ask(s[0], 'create', { name: names[0], token: s[0].token });
    for (let i = 1; i < s.length; i++) await ask(s[i], 'join', { code, name: names[i], token: s[i].token });
    await ask(s[0], 'lobby', { change: 'bot' });
    return Object.assign(s, { code });
  };
  return out;
}
async function playGame(s) {
  s.forEach((x) => (x.auto = true));
  await ask(s[0], 'lobby', { change: 'start' });
  await until(() => s.every((x) => x.state?.phase === 'final'), 'the final');
}

test('two evenings in one cabinet, with a restart in between', { timeout: 60000 }, async (t) => {
  const file = join(folder(), 'c.json');
  let server = await boot(t, 34901, { CABINET_DB: `file:${file}` });
  let s = await server.table();
  assert.deepEqual(await ask(s[0], 'cabinet:ready'), { ready: true });
  assert.match((await ask(s[1], 'cabinet:use', { create: true })).error, /host/i);
  const { code } = await ask(s[0], 'cabinet:use', { create: true, name: 'Sunday dinner' });
  await until(() => s[1].cabinet?.on);
  assert.equal(s[1].cabinet.code, undefined, 'a guest gets the code when the game starts, not in the lobby');
  await playGame(s);
  await until(() => s.every((x) => x.cabinet.save === 'saved'), 'both to hear that it is saved');
  assert.equal(s[1].cabinet.code, code);
  assert.ok(s[1].cabinet.news.length);
  let { cabinet } = await ask(s[1], 'cabinet:see');
  assert.equal(cabinet.games, 1);
  assert.deepEqual(cabinet.people.map((p) => p.name).sort(), ['Robin', 'Sam'], 'no bots');
  for (const p of s[0].state.players.filter((q) => !q.bot)) assert.equal(cabinet.people.find((q) => q.name === p.name).top.coins, p.coins, 'as counted by the server');
  // Everything that makes the table redraw at the end must not count again.
  for (let i = 0; i < 5; i++) s[0].emit('react', { emoji: '🎉' });
  const back = server.connect('b');
  assert.equal((await ask(back, 'visit', { code: s.code, token: back.token })).status, 'seated');
  await until(() => back.cabinet?.save === 'saved', 'the news again after coming back');
  await ask(s[0], 'lobby', { change: 'open' });
  assert.equal(JSON.parse(readFileSync(file, 'utf8'))[code].data.games.length, 1);
  await server.stop();

  server = await boot(t, 34902, { CABINET_DB: `file:${file}` });
  s = await server.table([' rObIn', 'Samm']);
  assert.match((await ask(s[0], 'cabinet:use', { code: 'B'.repeat(20) })).error, /No trophy cabinet/);
  assert.match((await ask(s[0], 'cabinet:open', { code: { $gt: '' } })).error, /No trophy cabinet/);
  await ask(s[0], 'cabinet:use', { code });
  await until(() => s[1].cabinet?.on);
  assert.deepEqual([s[0].cabinet.known, s[0].cabinet.as, s[1].cabinet.known], [true, 'Robin', false]);
  const [sam] = s[1].cabinet.others;
  assert.equal(sam.name, 'Sam');
  assert.equal((await ask(s[1], 'cabinet:me', { person: sam.id })).name, 'Sam');
  await until(() => s[1].cabinet.known);
  assert.match((await ask(s[1], 'cabinet:me', { person: findPerson({ people: JSON.parse(readFileSync(file, 'utf8'))[code].data.people }, 'Robin').id })).error, /already/);
  assert.match((await ask(s[1], 'cabinet:fix', { person: sam.id, name: 'Nope' })).error, /host/i);
  await playGame(s);
  await until(() => s[0].cabinet.save === 'saved');
  assert.match((await ask(s[0], 'cabinet:use', { create: true })).error, /before the first race/);
  ({ cabinet } = await ask(s[0], 'cabinet:fix', { person: sam.id, name: 'Sammy' }));
  assert.equal(cabinet.games, 2);
  assert.deepEqual(cabinet.people.map((p) => [p.name, p.games]).sort(), [['Robin', 2], ['Sammy', 2]]);
  // A second game at the same table counts too, and only once.
  await ask(s[0], 'lobby', { change: 'open' });
  await playGame(s);
  await until(() => JSON.parse(readFileSync(file, 'utf8'))[code].data.games.length === 3);
  assert.equal((await ask(server.connect('z'), 'cabinet:open', { code })).cabinet.games, 3, 'whoever has the code can look');
});

test('a store that fails does not hold up the game, and a lost answer does not count twice', { timeout: 60000 }, async (t) => {
  const neon = await standIn(t);
  const server = await boot(t, 34903, { CABINET_DB: neon.url });
  const s = await server.table();
  const { code } = await ask(s[0], 'cabinet:use', { create: true });
  neon.seen.loseAnswers = 1;
  await playGame(s);
  await until(() => s[1].cabinet.save === 'saved');
  assert.ok(s[1].news.some((c) => c.save === 'trying'), 'they were told');
  assert.equal(neon.kept.get(code).rev, 2, 'made, and one game: the second try found it there');
  await ask(s[0], 'lobby', { change: 'open' });
  neon.seen.broken = true;
  await playGame(s);
  await until(() => s.every((x) => x.cabinet.save === 'failed'), 'the bad news');
  assert.equal((await ask(s[0], 'lobby', { change: 'open' })).ok, true, 'the table goes on');
  assert.match((await ask(s[0], 'cabinet:open', { code })).error, /cannot be reached/);
  neon.seen.broken = false;
  await playGame(s);
  await until(() => s[0].cabinet.save === 'saved');
  assert.equal(JSON.parse(neon.kept.get(code).data).games.length, 2);
  assert.match(server.log, /could not save a game \(try 4\)/);
  assert.ok(!server.log.includes('secret'), 'no password in the log');
});

test('without a store nothing about cabinets is ever sent or promised', { timeout: 30000 }, async (t) => {
  const server = await boot(t, 34904, {});
  const s = await server.table();
  assert.deepEqual(await ask(s[0], 'cabinet:ready'), { ready: false });
  assert.match((await ask(s[0], 'cabinet:use', { create: true })).error, /not set up/);
  await playGame(s);
  assert.equal(s[0].news.length + s[1].news.length, 0);
  assert.ok(!JSON.stringify(s[0].state).includes('abinet') && !('bets' in s[0].state.players[0]));
});

test('playing without a cabinet on a server that has them, and leaving halfway', { timeout: 60000 }, async (t) => {
  const file = join(folder(), 'c.json');
  const server = await boot(t, 34905, { CABINET_DB: `file:${file}` });
  const s = await server.table(['Robin', 'Sam', 'Kim']);
  const { code } = await ask(s[0], 'cabinet:use', { create: true });
  await ask(s[0], 'cabinet:off');
  await until(() => s[1].cabinet?.on === false);
  await playGame(s);
  assert.equal(JSON.parse(readFileSync(file, 'utf8'))[code].data.games.length, 0);
  await ask(s[0], 'lobby', { change: 'open' });
  await ask(s[0], 'cabinet:use', { code });
  s.forEach((x) => (x.auto = true));
  await ask(s[0], 'lobby', { change: 'start' });
  await until(() => s[0].state.raceNo === 2);
  await ask(s[2], 'leave');
  await until(() => s[0].cabinet.save === 'saved');
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8'))[code].data.people.map((p) => p.name), ['Robin', 'Sam'], 'whoever went home early is not in it');
});

test('a TV shows the cabinet of its table and the news, but never gets the code', { timeout: 60000 }, async (t) => {
  const server = await boot(t, 34906, { CABINET_DB: `file:${join(folder(), 'tv.json')}` });
  const tv = server.connect('tv');
  const { code: table } = await ask(tv, 'create', { tv: true, token: 'f'.repeat(32) });
  const s = ['1', '2'].map((i) => server.connect(i));
  await ask(s[0], 'join', { code: table, name: 'Robin', token: '1'.repeat(32) });
  await ask(s[1], 'join', { code: table, name: 'Sam', token: '2'.repeat(32) });
  assert.ok((await ask(tv, 'cabinet:use', { create: true }).catch(() => ({ error: 'no' }))).error, 'nor can it choose one');
  const { code } = await ask(s[0], 'cabinet:use', { create: true, name: 'Sunday dinner' });
  await until(() => tv.cabinet?.name === 'Sunday dinner');
  await playGame(s);
  await until(() => tv.cabinet.save === 'saved');
  assert.ok(tv.cabinet.news.length);
  assert.ok(!JSON.stringify([tv.news, tv.state]).includes(code));
  assert.equal(s[1].cabinet.code, code, 'those who played have it');
});
