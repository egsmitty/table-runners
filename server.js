import express from 'express';
import QRCode from 'qrcode';
import { createServer } from 'node:http';
import { randomBytes, randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import * as rules from './game.js';
import { BOT_NAMES, choosePlant, chooseSlip, chooseStunt, hunch } from './bot.js';
import { introTime, showTime } from './public/shared.js';
import { createDesk } from './cabinet-desk.js';
import { openStore } from './store.js';

const root = fileURLToPath(new URL('.', import.meta.url));
const PORT = process.env.PORT || 3000;
const MAX_ROOMS = 200;
const IDLE_MS = 6 * 60 * 60 * 1000;
const AWAY_MS = Number(process.env.AWAY_MS) || 90_000; // then a bot plays for them until they return
const TURN_MS = Number(process.env.TURN_MS) || 180_000; // nobody can hold up the table for longer than this
const MEDDLE_MS = 25_000; // how long the race stops for meddling
const EMPTY_MS = Number(process.env.EMPTY_MS) || 45 * 60 * 1000; // a table with nobody at it
const TV = 'tv'; // where a player has a token, a screen that only shows the race has this
const TV_FRESH_MS = Math.min(10 * 60 * 1000, EMPTY_MS); // a TV waiting for its first people counts as being played, for a while
const PACE = Number(process.env.PACE) || 1; // tests speed everything up
const REACTIONS = ['😂', '😱', '😭', '🎉', '🐈'];

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use('/three', express.static(`${root}node_modules/three/build`, { maxAge: '1d' }));
app.use('/addons', express.static(`${root}node_modules/three/examples/jsm`, { maxAge: '1d' }));
app.use(express.static(`${root}public`));
// How many tables have somebody at them, so that an update can wait for a quiet moment.
app.get('/playing', (_req, res) => res.json([...rooms.values()].filter((r) => r.game.players.some((p) => !absent(r, p)) || (tvOn(r) && Date.now() - r.seen < TV_FRESH_MS)).length));
// A phone asks this first: at a table with a TV it never has to load the 3D.
app.get('/tv/:code', (req, res) => res.json(onTv(findRoom(req.params.code))));
app.get('/r/:code', (_req, res) => res.sendFile('index.html', { root: `${root}public` }));
app.get('/healthz', (_req, res) => res.send('ok'));
app.get('/qr/:code', async (req, res) => {
  if (!rooms.has(req.params.code)) return res.sendStatus(404);
  res.type('svg').send(await QRCode.toString(`${req.protocol}://${req.get('host')}/r/${req.params.code}`, { type: 'svg', margin: 2 }));
});

const http = createServer(app);
const io = new Server(http, { maxHttpBufferSize: 10_000 });
const rooms = new Map(); // in memory: a restart ends any game in progress

function newCode() {
  const letters = 'BCDFGHJKLMNPQRSTVWXZ'; // no vowels, so no accidental words
  let code;
  do code = Array.from({ length: 5 }, () => letters[randomInt(letters.length)]).join('');
  while (rooms.has(code));
  return code;
}
const cleanName = (n) => (typeof n === 'string' ? n.replace(/\s+/g, ' ').trim().slice(0, 16) : '');
const validToken = (t) => typeof t === 'string' && /^[0-9a-f]{32}$/.test(t);
const findRoom = (c) => (typeof c === 'string' ? rooms.get(c.trim().toUpperCase()) : undefined);
const channel = (room, id) => `${room.code}:${id}`;
const isOnline = (room, id) => (io.sockets.adapter.rooms.get(channel(room, id))?.size ?? 0) > 0;
const seatOf = (room, id) => room.game.players.findIndex((p) => p.id === id);
const people = (room) => room.game.players.filter((p) => !p.bot);
const anyone = (room) => people(room).some((p) => isOnline(room, p.id));
const tvOn = (room) => Boolean(room.tv) && isOnline(room, TV);
// Is the race shown on a TV? Not any more once the players carry on without it.
const onTv = (room) => Boolean(room?.tv && !room.phones);
// Somebody has to see it, or the clocks stop. A race on the TV waits for the TV, and does not mind phones that went to sleep.
const watched = (room) => (onTv(room) && room.game.phase === 'race' ? tvOn(room) : anyone(room));
const desk = createDesk({ store: openStore(), seatOf, people, send: (room, id, event, data) => io.to(channel(room, id)).emit(event, data) }); // the trophy cabinet

function awayFor(room, p) {
  if (p.bot || isOnline(room, p.id)) {
    room.away.delete(p.id);
    return 0;
  }
  if (!room.away.has(p.id)) room.away.set(p.id, Date.now());
  return Math.max(Date.now() - room.away.get(p.id), 1);
}
const absent = (room, p) => p.bot || awayFor(room, p) >= AWAY_MS;

function sync(room) {
  room.touched = Date.now();
  const { players, phase } = room.game;
  const now = room.paused ?? Date.now();
  const left = Math.max((phase === 'race' ? room.nextAt : room.turnEnds) - now, 0) || 0;
  const ctx = { online: players.map((p) => p.bot || isOnline(room, p.id)), host: seatOf(room, room.host) };
  // `show` is how long the TV still needs for the current card, so that a phone never tells how it ends.
  const extra = { code: room.code, clock: left, ...(room.tv && { tv: { on: tvOn(room), phones: Boolean(room.phones) }, show: Math.max(room.cardEnds - now, 0) || 0 }) };
  players.forEach((p, seat) => {
    if (!p.bot) io.to(channel(room, p.id)).emit('state', { ...extra, ...rules.viewFor(room.game, seat, ctx) });
  });
  if (room.tv) io.to(channel(room, TV)).emit('state', { ...extra, ...rules.spectatorView(room.game, ctx) });
}

function close(room) {
  clearTimeout(room.timer);
  rooms.delete(room.code);
  if (room.tv) io.to(channel(room, TV)).emit('removed');
}

// Call after every change.
function update(room) {
  if (!rooms.has(room.code)) return;
  if (anyone(room)) room.seen = Date.now();
  // Everybody went home in the middle of a game: the TV gets a fresh table.
  if (room.tv && !people(room).length && room.game.phase !== 'lobby') Object.assign(room, { game: rules.createGame(), shown: null, turn: null, cardEnds: 0 });
  const host = room.game.players[seatOf(room, room.host)];
  if (!host || absent(room, host)) {
    const heir = people(room).find((p) => isOnline(room, p.id)) ?? (host && !host.bot ? host : people(room)[0]);
    if (!heir && !room.tv) return close(room);
    room.host = heir?.id;
  }
  schedule(room); // sets the clock that everyone is about to be shown
  sync(room);
  desk.watch(room);
}

function schedule(room) {
  clearTimeout(room.timer);
  const { game } = room;
  if (!watched(room)) {
    room.paused ??= Date.now(); // nobody is watching, so every clock stops
    return;
  }
  if (room.paused) {
    for (const t of ['cardEnds', 'botsAt', 'turnEnds']) if (room[t]) room[t] += Date.now() - room.paused;
    room.paused = null;
  }
  const later = (ms, fn) => (room.timer = setTimeout(() => rooms.has(room.code) && (fn(), update(room)), ms));

  if (game.phase === 'race') {
    // Keep the clock steady when someone reacts or reconnects in the middle of a card.
    const key = `${game.raceNo}-${game.race.seq}`;
    if (room.shown !== key) {
      room.shown = key;
      room.cardEnds = Date.now() + (game.race.seq ? showTime(game.race) : introTime(game.raceNo)) * PACE;
      room.botsAt = game.meddling && room.cardEnds + (4000 + randomInt(4000)) * PACE; // people get first go
    }
    room.nextAt = room.cardEnds + (game.meddling ? MEDDLE_MS * PACE : 0);
    if (game.meddling && room.botsAt) return later(Math.max(room.botsAt - Date.now(), 0), () => {
      room.botsAt = null;
      for (const p of rules.shuffle(game.players.filter((q) => absent(room, q)))) {
        const seat = game.players.indexOf(p);
        // The last place is left for a person who is still thinking.
        const wanted = game.meddling?.slots === 1 && game.players.some((q, i) => !absent(room, q) && !game.meddling.passed.includes(i) && (q.gadget || q.thump));
        const stunt = !wanted && chooseStunt(rules.viewFor(game, seat));
        if (stunt?.type === 'fire') rules.fire(game, seat, stunt.target);
        if (stunt?.type === 'thump') rules.thump(game, seat, stunt.d);
        rules.pass(game, seat);
      }
    });
    return later(Math.max(room.nextAt - Date.now(), 0), () => rules.advance(game));
  }
  const waiting = game.phase === 'bet' ? [game.players[rules.turnOf(game)]]
    : game.phase === 'plant' ? game.players.filter((p) => !p.planted)
    : game.phase === 'payout' ? game.players.filter((p) => !p.ready) : [];
  // Whoever is still thinking when the time is up gets a hand from a bot.
  const turn = `${game.raceNo}-${game.phase}-${game.pick}`;
  if (room.turn !== turn) Object.assign(room, { turn, turnEnds: Math.max(Date.now(), room.cardEnds ?? 0) + TURN_MS }); // the last card gets to finish first
  const late = Date.now() >= room.turnEnds;
  const p = waiting.find((q) => late || absent(room, q));
  if (!p) {
    const clock = waiting.length ? Math.max(room.turnEnds - Date.now(), 0) + 20 : Infinity;
    const gone = waiting.concat(game.players.filter((q) => q.id === room.host)).map((q) => awayFor(room, q)).filter(Boolean);
    const next = Math.min(clock, gone.length ? Math.max(AWAY_MS - Math.max(...gone), 0) + 50 : Infinity);
    if (next < Infinity) later(next, () => {});
    return;
  }
  const seat = game.players.indexOf(p);
  later((game.phase === 'bet' ? 1500 + randomInt(1200) : 500) * PACE, () => {
    const view = rules.viewFor(game, seat);
    if (game.phase === 'bet') {
      const { id, risky } = p.bot ? hunch(view) : chooseSlip(view, 40, true);
      rules.bet(game, seat, id, risky);
    } else if (game.phase === 'plant') rules.plant(game, seat, choosePlant(view));
    else rules.ready(game, seat);
  });
}

io.on('connection', (socket) => {
  let room = null;
  let me = null;
  const on = (event, fn) =>
    socket.on(event, (data, reply) => {
      const respond = typeof reply === 'function' ? reply : () => {};
      try {
        fn(data && typeof data === 'object' ? data : {}, respond);
      } catch (err) {
        console.error(event, err);
        respond({ error: 'Something went wrong. Refresh the page.' });
      }
    });
  const sit = (r, id) => {
    if (room) socket.leave(channel(room, me));
    room = r;
    me = id;
    socket.join(channel(r, id));
    r.away.delete(id);
    if (id === TV) r.phones = false; // it is back, so the race is on the TV again
    desk.forget(r, id); // a new page has not been told anything yet
    update(r);
  };

  on('create', ({ name, token, tv }, reply) => {
    name = cleanName(name);
    if ((!name && !tv) || !validToken(token)) return reply({ error: 'Enter your name first.' });
    if (room?.game.phase === 'lobby' && room.host === me && people(room).length === 1) close(room); // one empty lobby each
    if (me === TV && !people(room).length) close(room);
    if (rooms.size >= MAX_ROOMS) return reply({ error: 'Every table is taken. Try again later.' });
    const r = { code: newCode(), game: rules.createGame(), host: token, away: new Map(), touched: Date.now() };
    rooms.set(r.code, r);
    if (tv) {
      Object.assign(r, { tv: token, seen: Date.now() }); // no seat: this screen only shows the race
      reply({ code: r.code });
      return sit(r, TV);
    }
    rules.addPlayer(r.game, token, name);
    reply({ code: r.code });
    sit(r, token);
  });
  on('visit', ({ code, token }, reply) => {
    const r = findRoom(code);
    if (!r) return reply({ status: 'missing' });
    if (r.tv && r.tv === token) {
      reply({ status: 'tv' });
      return sit(r, TV);
    }
    if (validToken(token) && seatOf(r, token) >= 0) {
      reply({ status: 'seated' });
      return sit(r, token);
    }
    const { players, phase } = r.game;
    reply({ status: phase !== 'lobby' ? 'playing' : players.length >= rules.MAX_PLAYERS ? 'full' : 'open', host: players[seatOf(r, r.host)]?.name, tv: onTv(r) });
  });
  on('join', ({ code, name, token }, reply) => {
    const r = findRoom(code);
    name = cleanName(name);
    if (!r) return reply({ error: 'No table has that code.' });
    if (!name || !validToken(token)) return reply({ error: 'Enter your name first.' });
    if (r.tv === token) return reply({ error: 'This browser is already the TV of that table. Join from a phone.' });
    if (seatOf(r, token) < 0) {
      if (r.game.phase !== 'lobby') return reply({ error: 'They have already started. Ask to join the next game.' });
      if (!rules.addPlayer(r.game, token, name)) return reply({ error: 'That table is full.' });
    }
    reply({ code: r.code });
    sit(r, token);
  });

  const inRoom = (event, fn) => on(event, (data, reply) => {
    if (!room || !rooms.has(room.code)) return;
    const seat = seatOf(room, me);
    if (seat >= 0 || (me === TV && room.tv && ['lobby', 'leave'].includes(event))) fn(data, reply, seat);
  });
  // At a table with a TV both the TV and the first person to sit down can do this.
  inRoom('lobby', ({ change, seat }, reply) => {
    const { game } = room;
    if (me !== room.host && me !== TV) return;
    if (change === 'open') rules.toLobby(game);
    if (game.phase !== 'lobby') return;
    const p = game.players[seat];
    if (change === 'bot') {
      const free = BOT_NAMES.filter((n) => !game.players.some((q) => q.name === n));
      rules.addPlayer(game, `bot-${randomBytes(6).toString('hex')}`, free[randomInt(free.length)], true);
    }
    if (change === 'remove' && Number.isInteger(seat) && p && p.id !== me) {
      game.players.splice(seat, 1);
      io.to(channel(room, p.id)).emit('removed');
      io.in(channel(room, p.id)).socketsLeave(channel(room, p.id));
    }
    if (change === 'start') {
      if (game.players.length < rules.MIN_PLAYERS) return reply({ error: 'You need at least two players. Add a bot?' });
      if (!people(room).length) return reply({ error: 'Somebody has to join with a phone first.' });
      rules.start(game);
    }
    reply({ ok: true });
    update(room);
  });
  inRoom('leave', (_data, reply, seat) => {
    const { game } = room;
    const left = room;
    if (me === TV) room.tv = null; // from now on it is a table like any other
    else if (game.phase === 'lobby') game.players.splice(seat, 1);
    else Object.assign(game.players[seat], { bot: true, left: true, id: `bot-${randomBytes(6).toString('hex')}` });
    io.to(channel(room, me)).emit('removed');
    io.in(channel(room, me)).socketsLeave(channel(room, me));
    room = me = null;
    reply({ ok: true });
    update(left);
  });
  // The TV is gone, and somebody at the table wants to go on without it.
  inRoom('phones', (_data, reply) => {
    if (!onTv(room) || tvOn(room)) return reply({ error: 'The TV is back.' });
    room.phones = true;
    reply({ ok: true });
    update(room);
  });
  desk.serve({ on, inRoom, where: () => ({ room, me }), update });
  const attempt = (event, fn) => inRoom(event, (data, reply, seat) => {
    const error = fn(data, seat);
    reply(error ? { error } : { ok: true });
    if (!error) update(room);
  });
  attempt('bet', ({ id, risky }, seat) => rules.bet(room.game, seat, id, risky));
  attempt('plant', ({ index }, seat) => rules.plant(room.game, seat, index));
  // Nobody gets to meddle before the others have seen the card. The page may be a little ahead of this clock.
  const early = () => (Date.now() < room.cardEnds - 1000 * PACE ? 'Wait for the card to be played.' : null);
  attempt('thump', ({ d }, seat) => early() ?? rules.thump(room.game, seat, d));
  attempt('fire', ({ target }, seat) => early() ?? rules.fire(room.game, seat, target));
  attempt('pass', (_data, seat) => early() ?? rules.pass(room.game, seat));
  attempt('ready', (_data, seat) => rules.ready(room.game, seat));
  inRoom('react', ({ emoji }, _reply, seat) => {
    if (!REACTIONS.includes(emoji)) return;
    for (const p of people(room)) io.to(channel(room, p.id)).emit('react', { emoji, seat });
    if (room.tv) io.to(channel(room, TV)).emit('react', { emoji, seat });
  });
  socket.on('disconnect', () => {
    if (!room) return;
    const p = room.game.players[seatOf(room, me)];
    if (p) awayFor(room, p); // the clock starts now, not when their turn comes
    update(room);
  });
});

setInterval(() => {
  for (const r of rooms.values()) {
    if (anyone(r)) r.seen = Date.now();
    if (Date.now() - r.touched > IDLE_MS || Date.now() - (r.seen ?? r.touched) > EMPTY_MS) close(r);
  }
}, Math.min(5 * 60 * 1000, EMPTY_MS)).unref();

http.listen(PORT, () => console.log(`Table Runners is on http://localhost:${PORT}`));
