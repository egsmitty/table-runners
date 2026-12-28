import { createStage, faceOf, swap } from '/stage.js';
import { CAST, LENGTH, MULT, ranking } from '/shared.js';
import { muted, play, silence, toggleMute } from '/sound.js';
import { setBoost, setSong } from '/music.js';
import { createCabinet } from '/cabinet.js';
import { announce, announcing, hush, lineFor as clipFor, prepare, toggleAnnouncer } from '/voice.js';
import { createTv, stayAwake, watchTv } from '/tv.js';

const $ = (id) => document.getElementById(id);
const socket = io();
// Every face, kept in memory as text: from a file, each one would blink in late.
const faces = await Promise.all(CAST.map((_, who) => fetch(faceOf(who)).then((r) => r.blob()).then((blob) => new Promise((done) => {
  const reader = new FileReader();
  reader.onload = () => done(reader.result);
  reader.readAsDataURL(blob);
})).catch(() => faceOf(who))));

// Who is running. The rules only know racers 0 to 3, so these are filled in again for every race.
let cast = [0, 1, 2, 3]; // the same welcome for everybody, until the table says who is running
const [NAMES, SHORT, COLORS, EPITHETS, FACES] = [[], [], [], [], []];
function meet(ids) {
  cast = ids;
  ids.forEach((who, i) => ([NAMES[i], SHORT[i], COLORS[i], EPITHETS[i], FACES[i]] = [CAST[who].name, CAST[who].short, CAST[who].color, CAST[who].about, faces[who]]));
  prepare(ids);
}
meet(cast);
const lineFor = (what, i) => clipFor(what, cast[i]);
const GADGETS = {
  pepper: ['🌶️', 'Pepper mill', 'Make a racer sneeze 2 squares back.'],
  switch: ['🎩', 'Old switcheroo', 'Swap a racer with the one just ahead of them.'],
  honey: ['🍯', 'Honey dipper', 'Glue a racer down for their next 2 cards.'],
  wrap: ['🫧', 'Bubble wrap', 'The next thing to knock a racer down does nothing.'],
  horn: ['📯', 'Party horn', 'Startle a racer into turning round. Or back again!'],
};
const REACTIONS = ['😂', '😱', '😭', '🎉', '🐈'];
const SIDES = {
  smash: ['Smashing evening', 'At least 1 racer falls off'],
  clean: ['Clean start', 'Somebody finishes before anybody falls off'],
  slip: ['Gravy accident', 'Somebody slips in gravy'],
  dinner: ['Sugar rush', 'The deck runs out and is used again'],
};
const ORDINAL = ['1st', '2nd', '3rd', '4th'];
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Private ID that lets this browser take its seat back after a dropped connection.
let token = localStorage.getItem('token');
if (!token) {
  token = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  localStorage.setItem('token', token);
}
let code = location.pathname.match(/^\/r\/([^/]+)/)?.[1]?.toUpperCase() ?? null;
let state = null;

// Tiny element builder. Text is always set as text, so names can't inject anything.
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  if (tag === 'img') el.decoding = 'sync'; // or it blinks every time the panel is redrawn
  for (const [k, v] of Object.entries(props)) {
    if (k === 'css') Object.entries(v).forEach(([a, b]) => el.style.setProperty(a, b));
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
// Swap in a new panel, but keep the scroll position and keyboard focus, and never pull a button out from under a finger.
let pressing = false;
let held = null;
const labelOf = (el) => el.getAttribute('aria-label') || el.textContent;
function show(...kids) {
  kids = kids.flat(2).filter(Boolean);
  if (pressing) return (held = kids);
  const panel = $('panel');
  const top = panel.scrollTop;
  const was = panel.contains(document.activeElement) ? document.activeElement : null;
  const label = was && labelOf(was);
  panel.replaceChildren(...kids);
  tick();
  panel.scrollTop = top;
  if (!was) return;
  const again = [...panel.querySelectorAll('button, input')].find((el) => labelOf(el) === label && !el.disabled) ?? panel.querySelector('h1, h2');
  if (again && !again.matches('button, input')) again.tabIndex = -1;
  again?.focus({ preventScroll: true });
}
$('panel').addEventListener('pointerdown', () => (pressing = true));
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => setTimeout(() => {
  pressing = false;
  if (held) show(...held.splice(0));
  held = null;
}, 0));
const send = (event, data = {}) => socket.emit(event, data, (res) => res?.error && caption(res.error));

/* ---------- What cards say ---------- */

const side = (d) => (d > 0 ? 'window' : 'fireplace');
const arrow = (d) => (d > 0 ? '⬅' : '➡'); // the camera looks back from the finish
const sideways = (d) => `${side(d)} side`;
// What it says on a card. `ctx` is only known once the card is turned over in a race.
function describe(c, { rush = 0, back = false } = {}) {
  const target = c.r === undefined ? '' : NAMES[c.r];
  const who = state?.players[c.seat] ? nameOf(c.seat) : 'Someone';
  const by = {
    go: () => [`Dash ${c.n}${rush ? ` +${rush}` : ''}`, back ? 'backwards!' : `${plural(c.n + rush, 'square')} forward`],
    veer: () => [`Sidestep ${arrow(c.d)}`, `1 ${back ? 'back' : 'forward'} and 1 to the ${sideways(c.d)}`],
    trip: () => ['Trip', 'topples over, or rolls off if already down'],
    up: () => ['Second wind', 'gets up, faces the right way, moves 1'],
    turn: () => ['Dizzy', 'turns round and runs the other way'],
    nap: () => ['Nap', 'dozes off and sleeps through their next card'],
    wave: () => ['Showing off', 'stops to wave at the crowd'],
    cat: () => ['The cat', 'swats the leader 2 squares back'],
    bell: () => ['Dinner bell', 'everyone moves 1 square'],
    gravy: () => ['Gravy spill', '4 puddles that topple you'],
    thump: () => [`THUMP ${arrow(c.d)}`, `${who} hit the table`],
    baguette: () => ['Runaway baguette', 'rolls down one lane and topples who is there'],
    encore: () => ['Encore', 'the last racer card happens again'],
    trade: () => ['Trading places', 'first and last swap squares'],
    rocket: () => ['Comeback cork', 'whoever is last flies 3 forward'],
    lazy: () => ['Lazy Susan', 'the table spins: left lanes become right lanes'],
    yank: () => ['Tablecloth yank', 'everyone but last place topples'],
    wrap: () => ['Bubble wrap!', `${who} → ${target}`],
    horn: () => ['Honk!', `${who} → ${target}`],
    pepper: () => ['Pepper!', `${who} → ${target}`],
    switch: () => ['Switcheroo!', `${who} → ${target}`],
    honey: () => ['Honey!', `${who} → ${target}`],
  };
  return by[c.k]();
}
const GLYPH = { cat: '🐈', bell: '🔔', gravy: '🥣', thump: '👊', baguette: '🥖', encore: '👏', trade: '🔄', rocket: '🍾', lazy: '🌀', yank: '🫳', wrap: '🫧', horn: '📯', pepper: '🌶️', switch: '🎩', honey: '🍯' };
function cardFace(c, tag = 'div', props = {}, ctx = {}) {
  const [title, text] = describe(c, ctx);
  const kind = c.stunt ? 'Meddling!' : c.r === undefined ? 'Wild card' : NAMES[c.r];
  return h(tag, { className: `playing ${c.stunt ? 'stunt' : c.r === undefined ? 'wild' : ''}`, css: { '--c': c.stunt ? '#7a3cc2' : COLORS[c.r] ?? '#b4533c' }, ...props },
    h('em', {}, kind), c.r === undefined || c.stunt ? h('span', { className: 'glyph' }, GLYPH[c.k]) : h('img', { src: FACES[c.r], alt: '' }),
    h('b', {}, title), h('span', { className: 'text' }, text));
}

/* ---------- The caption: one plain sentence about what is happening right now ---------- */

function caption(text, more = '', tone = '') {
  $('call').className = tone;
  $('call').replaceChildren(h('b', {}, text), ...(more ? [h('span', {}, more)] : []));
  $('call').hidden = !text;
}
const stamp = (text) => $('card').firstElementChild?.append(h('strong', { className: 'stamp' }, text));

const pick = (list) => list[Math.floor(Math.random() * list.length)];
// Restart a CSS animation by putting in a fresh element.
function flash(id, ms, className, ...kids) {
  const el = h('div', { className }, ...kids);
  $(id).replaceChildren(el);
  setTimeout(() => el.remove(), ms);
}

/* ---------- The race as shown so far. The panel must never run ahead of the table. ---------- */

let board = null; // the racers
let told = null; // the last race state that has been fully acted out: coins, cards left
let active = null; // whose card it is
let leader = null;
let cause = ''; // who or what is behind the current card

function sentence(c, race, racers) {
  const n = NAMES[c.r];
  const who = state.players[c.seat] ? nameOf(c.seat) : 'Someone';
  const last = NAMES[ranking({ racers }).filter((i) => !racers[i].out && !racers[i].place).at(-1)];
  const rush = race.lap - 1;
  const verb = who === 'You' ? '' : 's';
  const x = racers[c.r];
  const back = x?.dir < 0;
  if (x?.nap && !x.stuck && !c.stunt && c.k !== 'up') return [`${n}’s card, but they are fast asleep!`, ''];
  if (x?.down && c.k === 'trip') return [`${n} trips while on the floor!`, ''];
  if (x && !c.stunt && c.k !== 'up' && x.stuck) return [`${n}’s card, but they are stuck in honey!`, ''];
  if (x?.down && c.k === 'go') return [`${n} crawls 1 square${back ? ' backwards' : ''}.`, 'On the floor every move is 1 square, until their second wind.'];
  if (x?.down && c.k === 'veer') return [`${n} crawls sideways toward the ${side(c.d)}.`, 'Still on the floor until their second wind.'];
  return {
    go: () => [`${n} dashes ${c.n + rush}${back ? ' backwards' : ''}!`, back ? 'Still running the wrong way.' : rush ? 'Sugar rush: 1 extra square.' : ''],
    veer: () => [`${n} sidesteps toward the ${side(c.d)}.`, ''],
    trip: () => [`${n} trips!`, ''],
    up: () => [`${n} gets a second wind!`, x?.down || back || x?.stuck || x?.nap ? 'Back on track, and 1 square forward.' : '1 square forward.'],
    turn: () => [`${n} gets dizzy!`, ''],
    nap: () => [`${n} yawns…`, ''],
    wave: () => [`${n} stops to show off!`, ''],
    cat: () => ['The cat is after the leader!', ''],
    bell: () => ['Dinner bell!', 'Everyone moves 1 square.'],
    gravy: () => ['Gravy on the table!', 'Step in it and you topple over.'],
    baguette: () => ['Runaway baguette!', 'It rolls down one lane and topples whoever is there.'],
    encore: () => ['Encore!', 'The last racer card happens again.'],
    trade: () => ['Trading places!', `The leader swaps squares with ${last}, who is last.`],
    rocket: () => ['Comeback cork!', `${last} is last, so they fly 3 squares forward.`],
    lazy: () => ['Lazy Susan!', 'The table spins, and every lane is mirrored.'],
    yank: () => ['Tablecloth yank!', `Everyone topples except ${last}, who is last.`],
    thump: () => [`${who} thump${verb} the table!`, `Everyone slides 1 lane toward the ${side(c.d)}.`],
    wrap: () => [`${who} wrap${verb} up ${n}!`, 'The next thing to knock them down does nothing.'],
    horn: () => [`${who} honk${verb} at ${n}!`, 'They jump and turn round.'],
    pepper: () => [`${who} pepper${verb} ${n}!`, 'The sneeze throws them 2 squares back.'],
    switch: () => [`${who} swap${verb} ${n} away!`, 'They trade places with the racer just ahead, or just behind if they lead.'],
    honey: () => [`${who} pour${verb} honey on ${n}!`, 'They miss their next 2 cards.'],
  }[c.k]();
}

// On a phone at a table with a TV this is not a picture but only the story of it: scene.flat.
const scene = await createStage($('view'), {
  start(number) {
    announce(`race${number}`, 1, 3000);
    caption('');
  },
  card(c, race, racers) {
    play('card');
    active = c?.r ?? null;
    if (!c) return $('card').replaceChildren();
    const ctx = { rush: race.lap - 1, back: racers[c.r]?.dir < 0 };
    $('card').replaceChildren(cardFace(c, 'div', {}, ctx));
    const [text, more] = sentence(c, race, racers);
    const who = state.players[c.seat] ? nameOf(c.seat) : '';
    cause = c.stunt ? (who === 'You' ? 'your' : `${who}’s`) : '';
    caption(text, [more, race.skipped ? `(${plural(race.skipped, 'card')} for racers who are gone: skipped.)` : ''].filter(Boolean).join(' '), c.stunt ? 'stunt' : '');
    if (c.k === 'thump') announce('thump', 1);
    told = { ...told, left: race.left, lap: race.lap };
    drawBoard();
    raceView();
  },
  board(racers) {
    board = racers;
    drawBoard();
  },
  // One card is completely finished.
  done(race) {
    board = structuredClone(race.racers);
    told = race;
    active = null;
    drawBoard();
    const first = ranking({ racers: board })[0];
    if (race.seq && !race.over && !board[first].out && !board[first].place && first !== leader && board[first].y > 0) {
      if (leader !== null) announce(lineFor('lead', first), 0);
      leader = first;
    }
    if (race.lap > 1 && race.left === 5 && !race.over) announce('last5', 0);
  },
  pop(text, x, y, color) {
    const el = h('span', { css: { left: `${x * 100}%`, top: `${y * 100}%`, '--c': color, '--r': `${Math.random() * 24 - 12}deg` } }, text);
    $('pops').append(el);
    setTimeout(() => el.remove(), 950);
  },
  title: (big, small, tone = '') => flash('title', tone === 'long' ? 3200 : 2200, tone, h('b', {}, big), h('span', {}, small)),
  count(text) {
    flash('count', 690, '', text);
    announce({ 3: 'three', 2: 'two', 1: 'one' }[text] ?? 'go', 2, 300);
  },
  name(i) {
    flash('nameplate', 3000, '', h('b', {}, NAMES[i]), h('span', {}, EPITHETS[i]));
    $('nameplate').style.setProperty('--c', COLORS[i]);
    announce(lineFor('intro', i), 2, 2500);
  },
  replay(m) {
    $('replay').hidden = !m;
    if (!m) return;
    const [n, by] = [NAMES[m.i], NAMES[m.by]];
    $('replay').replaceChildren(h('b', {}, 'REPLAY'), { kick: `${by} kicks ${n} off the table`, trample: `${by} runs over ${n}`, roll: `${n} rolls off`, fall: `${n} goes over the edge`, cork: `${n} flies`, finish: `${n} wins it!` }[m.e]);
  },
  event(ev, race, racers) {
    const n = NAMES[ev.i];
    const by = NAMES[ev.by];
    const c = race.card ?? {};
    const why = { honey: 'stuck in honey', blocked: 'blocked by a neighbour' };
    const fell = ev.edge === 'roll' ? `${n} rolls off the table!`
      : by ? `${by} kicks ${n} off the table!`
      : c.k === 'thump' ? `${cause} thump knocks ${n} off the table!`
      : c.k === 'pepper' ? `${n} sneezes right off the back of the table!`
      : c.k === 'cat' ? `The cat knocks ${n} off the table!`
      : ev.edge === 'back' ? `${n} runs off the back of the table!` : `${n} steps off the side of the table!`;
    const lines = {
      trample: [`${by} runs over ${n}!`, 'Down! One more knock and they are out.', 'down'],
      kick: [`${by} kicks ${n}!`, `${n} was already lying down.`, 'out'],
      fall: [fell.charAt(0).toUpperCase() + fell.slice(1), `${n} is OUT and cannot come back.`, 'out'],
      finish: [`${n} finishes ${['first', 'second', 'third', 'fourth'][ev.place - 1]}!`, ev.last ? 'Last one standing, so the place is theirs.' : '', 'good'],
      slip: [`${n} slips in the gravy!`, '', 'down'],
      topple: [`${n} topples over!`, 'Not out yet, but one more knock and they are.', 'down'],
      roll: [`${n} was already down!`, 'Down twice means rolling off the table.', 'out'],
      recover: [`${n} is back in the race!`, 'On their feet and facing the right way.', 'good'],
      turn: ev.dir < 0 ? [`${n} is running the WRONG WAY!`, 'Until another dizzy card or their second wind.', 'down'] : [`${n} is running the right way again.`, '', 'good'],
      stuck: [`${n} is stuck in honey!`, ev.left ? `This card is wasted. ${plural(ev.left, 'more card')} until they are free.` : 'This card is wasted, but now they are free.', 'down'],
      nap: [`${n} dozes off!`, 'They will sleep through their next card.', 'down'],
      wake: [`${n} wakes up!`, 'They slept through this card.', 'good'],
      wave: [`${n} waves at the crowd.`, 'Very charming, but no squares this turn.'],
      wrap: [`${n} is wrapped up safely!`, 'The next knock does nothing.', 'good'],
      popped: [`Pop! The bubble wrap saves ${n}!`, 'It is used up now.', 'good'],
      encore: ev.card ? sentence(ev.card, race, racers) : ['Nothing to repeat!', 'That racer is gone, or nobody has moved yet.'],
      baguette: ev.hits?.length ? [`The baguette flattens ${ev.hits.map((i) => NAMES[i]).join(' and ')}!`, '', 'down'] : ['Here comes the baguette!', ''],
      rush: ['Sugar rush!', 'The cards are reshuffled for the last time.', 'good'],
      cat: [`The cat swats ${n}!`, 'The leader goes 2 squares back.', 'down'],
      swap: [`${n} and ${NAMES[ev.j]} trade places!`, '', 'stunt'],
      yank: ev.hits?.length ? [`${ev.hits.map((i) => NAMES[i]).join(', ')} topple${ev.hits.length === 1 ? 's' : ''}!`, 'Anyone who was already down rolls off.', 'down'] : ['There goes the tablecloth!', 'Nobody was standing on it.'],
      spared: [ev.list?.map((o) => `${NAMES[o.i]} stays put: ${why[o.why]}.`).join(' ')],
      dud: [ev.why === 'down' ? `${n} is already lying down.` : `${n} is already gone.`, 'Nothing happens.'],
      fizzle: [ev.why === 'alone' ? 'Nobody left to swap with!' : `Too late! ${n} is already gone.`, 'Nothing happens.'],
      end: [{ three: 'Three racers have finished.', last: 'Every place is taken.', nobody: racers.some((x) => x.place) ? 'Nobody is left on the table.' : 'Everybody has fallen off the table.', served: 'No cards left: dinner is served.' }[ev.why], 'The race is over.'],
    }[ev.e];
    if (lines) caption(...lines);
    if (ev.e === 'stuck') stamp('Stuck in honey');
    if (ev.e === 'wake') stamp('Asleep');
    if (ev.e === 'dud' || ev.e === 'fizzle') stamp('No effect');
    active = ev.i ?? active;
    drawBoard();
    const voice = {
      fall: [lineFor(pick(['falla', 'fallb']), ev.i), 2, 2500], finish: [lineFor(`finish${ev.place}`, ev.i), 2, 2500], rush: ['rush', 2],
      end: !['three', 'last'].includes(ev.why) && [ev.why === 'served' ? 'served' : 'nobody', 1, 2600], turn: [lineFor(ev.dir < 0 ? 'back' : 'front', ev.i)], recover: [lineFor(racers[ev.i]?.down ? 'rise' : 'front', ev.i)], roll: [lineFor('topple', ev.i)],
      gravy: race.events[0] === ev && ['gravy', 0], trample: [lineFor('topple', ev.i)], topple: !race.events.some((o) => o.e === 'slip') && [lineFor('topple', ev.i)],
    }[ev.e] ?? (['slip', 'nap', 'wave', 'cork', 'sneeze', 'honey', 'cat', 'swap'].includes(ev.e) ? [lineFor(ev.e, ev.i)] : ['bell', 'lazy', 'yank', 'baguette', 'encore', 'wrap', 'popped', 'horn', 'fizzle'].includes(ev.e) ? [ev.e] : null);
    if (c.k === 'trade' && ev.e === 'swap') announce('trade');
    else if (voice) announce(...voice);
  },
}, cast);
$('loading').remove();
if (scene.flat) {
  document.documentElement.classList.add('pad');
  silence(); // all the noise comes from the TV
}
const isTv = () => state?.me < 0; // this screen has no seat, it only shows

// The standings in the panel: who is where, and who is in trouble.
const standings = h('ol', { id: 'board', 'aria-label': 'Race standings' });
const tiles = [0, 1, 2, 3].map(() => {
  const el = h('li', {}, h('b', { className: 'spot' }), h('img', { alt: '' }), h('span', {}, h('b', {}), h('small', {})));
  standings.append(el);
  return el;
});
function dress() {
  tiles.forEach((el, i) => {
    el.style.setProperty('--c', COLORS[i]);
    el.querySelector('img').src = FACES[i];
    Object.assign(el.querySelector('span b'), { textContent: SHORT[i], title: NAMES[i] });
  });
}
dress();
function drawBoard() {
  if (!board || !state?.race) return;
  const backed = (state.players[state.me]?.slips ?? []).map(slipOf).map((s) => s?.r);
  const start = board.every((x) => !x.y && !x.out);
  (start ? [0, 1, 2, 3] : ranking({ racers: board })).forEach((i, place) => {
    const x = board[i];
    const el = tiles[i];
    const [status, tone] = x.out ? [`Out: ${ORDINAL[4 - x.out]}`, 'out'] : x.place ? [`Finished ${ORDINAL[x.place - 1]}`, 'good'] : x.down ? ['Fallen over', 'down'] : x.stuck ? [`Stuck: ${plural(x.stuck, 'card')}`, 'down'] : x.nap ? ['Fast asleep', 'down'] : x.dir < 0 ? ['Wrong way!', 'down'] : [x.y < LENGTH ? `${LENGTH - x.y} to go` : 'Over the line!', ''];
    el.className = `${tone} ${active === i ? 'active' : ''} ${backed.includes(i) ? 'backed' : ''}`;
    el.style.order = place;
    el.querySelector('.spot').textContent = x.out ? '✕' : board.every((o) => !o.y && !o.out) ? '–' : place + 1;
    el.querySelector('small').textContent = status;
  });
}

// The trophy cabinet. It only redraws where it has something to show.
const cabinet = createCabinet({
  h, socket, faces, flash, play,
  table: () => state && { phase: state.phase, host: isHost() },
  redraw: () => (state?.phase === 'lobby' || state?.phase === 'final') && render(),
});

/* ---------- Getting in ---------- */

function home(text, form = true) {
  document.body.dataset.phase = 'home';
  $('bar').hidden = $('zoom').hidden = true;
  $('card').replaceChildren();
  caption('');
  scene.setMode('line');
  scene.setTheme(0);
  setSong('lounge');
  const error = h('p', { className: 'error', role: 'alert' });
  const name = h('input', { value: localStorage.getItem('name') ?? '', maxLength: 16, required: true, placeholder: 'Your name', autocomplete: 'off' });
  name.setAttribute('aria-label', 'Your name');
  const typed = h('input', { maxLength: 5, placeholder: '5-letter code', autocomplete: 'off', autocapitalize: 'characters', className: 'typed' });
  typed.setAttribute('aria-label', 'Table code');
  const enter = (event, data) => {
    if (!name.reportValidity()) return;
    localStorage.setItem('name', name.value.trim());
    socket.emit(event, { name: name.value, token, ...data }, (res) => {
      if (res.error) return (error.textContent = res.error);
      code = res.code;
      cabinet.started();
      history.pushState(null, '', `/r/${code}`);
    });
  };
  show(h('h1', {}, 'Table Runners'), h('p', {}, text),
    form ? h('form', { onsubmit: (e) => (e.preventDefault(), enter(code ? 'join' : 'create', { code })) }, name, h('button', { className: 'main' }, code ? 'Sit down' : 'Start a table')) : null,
    form && !code ? h('p', { className: 'or' }, 'or join a table') : null,
    form && !code ? h('form', { onsubmit: (e) => (e.preventDefault(), enter('join', { code: typed.value })) }, h('div', { className: 'row' }, typed, h('button', {}, 'Join'))) : null,
    !form ? h('button', { className: 'main', onclick: () => (location.href = '/') }, 'Start a new table') : null,
    form && !code ? h('button', { className: 'as-tv', onclick: asTv }, h('b', {}, '📺 Use this screen as the TV'), h('small', {}, 'It shows the race, and everybody bets on their own phone.')) : null,
    error, form && cabinet.homeButton(), story(),
    h('button', { onclick: () => rules() }, 'How to play'));
}
// A table for the big screen: no name and no seat. This click also lets it make sound.
const asTv = () => socket.emit('create', { tv: true, token }, (res) => {
  if (res.error) return caption(res.error);
  code = res.code;
  localStorage.setItem('tv', code);
  history.pushState(null, '', `/r/${code}`);
});
const story = () => h('ol', { className: 'story' }, [['🤫', 'Sneak a card', 'into the deck. Only you know which.'], ['🎟️', 'Bet twice', 'on the racers, or on how it all goes wrong.'], ['👊', 'Watch and meddle', 'with your gadget, and one mighty thump.'], ['🪙', 'Most coins', 'after three races wins the evening.']].map(([icon, big, small]) => h('li', {}, h('i', {}, icon), h('span', {}, h('b', {}, big), ` ${small}`))));
const welcome = () => home('Four household objects race down the dinner table. You bet, and you cheat a little. For 2 to 6 people, each on their own screen.');

function arrive() {
  $('offline').hidden = true;
  cabinet.arrive();
  if (!code) return welcome();
  socket.emit('visit', { code, token }, ({ status, host, tv }) => {
    if (status === 'open') home(tv ? 'There is a seat for you. The race is on the TV, and this phone is for your cards and bets.' : `${host} saved you a seat.`);
    if (status === 'missing' && state) return location.reload(); // drop the old race along with the table
    if (status === 'missing') home('This table has been cleared, or the link has a typo.', false);
    if (status === 'full') home('That table is full.', false);
    if (status === 'playing') home('They have already started. Ask to join the next game.', false);
  });
}
socket.on('disconnect', () => ($('offline').hidden = false));
let leaving = false;
socket.on('removed', () => {
  screen.end();
  if (state?.race) return location.replace('/'); // a race may be halfway through a card
  code = state = board = told = leader = null;
  cabinet.left();
  hush();
  scene.reset();
  history.replaceState(null, '', '/');
  leaving ? welcome() : home('You are no longer at that table. Join another one, or start your own.');
  leaving = false;
});
socket.on('react', ({ emoji, seat }) => {
  const el = h('span', { css: { left: `${10 + Math.random() * 75}%` } }, emoji, h('small', {}, state?.players[seat]?.name ?? ''));
  $('floaters').append(el);
  setTimeout(() => el.remove(), 2400);
});
addEventListener('popstate', () => location.reload());

// How to play opens at the top, on the page that fits the moment.
function rules(tab = { bet: 'betting', race: 'gadgets', plant: 'cards' }[state?.phase] ?? 'evening') {
  document.querySelectorAll('#rules [data-tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === tab));
  document.querySelectorAll('#rules section').forEach((s) => (s.hidden = s.id !== `rules-${tab}`));
  if (!$('rules').open) $('rules').showModal();
  $('rules').scrollTop = 0;
}
document.querySelectorAll('#rules [data-tab]').forEach((b) => (b.onclick = () => rules(b.dataset.tab)));
$('rules-close').onclick = () => $('rules').close();
$('rules').onclick = (e) => e.target === $('rules') && $('rules').close();
$('help').onclick = () => rules();
const muteIcon = () => {
  $('mute').textContent = muted() ? '🔇' : '🔊';
  $('mute').setAttribute('aria-pressed', !muted());
  $('voice').textContent = announcing() ? '📣' : '🤐';
  $('voice').setAttribute('aria-pressed', announcing());
};
const zoomIcon = (wide) => {
  $('zoom').textContent = wide ? '+' : '−';
  $('zoom').title = wide ? 'Zoom in' : 'Zoom out';
  $('zoom').setAttribute('aria-label', wide ? 'Zoom back in' : 'Zoom out to the whole table');
};
$('zoom').onclick = () => zoomIcon(scene.zoom());
zoomIcon(false);
$('voice').onclick = () => (toggleAnnouncer(), muteIcon());
$('mute').onclick = () => {
  if (toggleMute()) hush();
  muteIcon();
};
muteIcon();
$('leave').onclick = () => confirm(isTv() ? 'Stop using this screen as the TV? The race moves to everybody’s phone.' : state?.phase === 'lobby' ? 'Leave this table?' : 'Leave this table? A bot takes over your seat.') && ((leaving = true), socket.emit('leave'));

/* ---------- The table ---------- */

let clockEnds = 0;
let partyDue = false;
let meddled = ''; // the last stop for meddling that was announced
const canMeddle = () => Boolean(state.meddling && !state.meddling.passed && (state.gadget || state.players[state.me]?.thump));
let chosen = null; // the card about to be sneaked in
let tab = 'racers'; // which bets a phone is showing
socket.on('state', (next) => {
  if (Boolean(next.tv && !next.tv.phones && next.me >= 0) !== Boolean(scene.flat) && swap()) return;
  if (next.me < 0 && next.phase === 'lobby' && state?.race && state.phase !== 'final') return location.reload(); // everybody left halfway through a race
  if (next.tv) stayAwake();
  if (scene.flat && next.tv) watchTv(next, () => send('phones'));
  const before = state;
  state = next;
  clockEnds = performance.now() + next.clock;
  if (next.cast && next.cast.join() !== cast.join()) {
    meet(next.cast);
    dress();
    scene.seat(next.cast);
  }
  if (before?.phase !== next.phase || before?.raceNo !== next.raceNo) enter(before);
  if (!next.race) return render();
  if (next.phase === 'bet') betNews(before);
  if (next.phase === 'payout' && before?.phase === 'race') partyDue = true;
  // The coins go along with the race, so they change when the card has been played, not before.
  const race = { ...next.race, show: next.show, worth: Object.fromEntries(next.market.map((s) => [s.id, s.now ?? s.paid ?? 0])) };
  if (next.phase === 'race' && next.race.seq === 0) (board = structuredClone(race.racers)), (told = race), (leader = null);
  const shown = scene.sync(next.raceNo, race);
  render();
  if (next.phase === 'race' && next.race.seq === 0) scene.intro(next.raceNo);
  shown.then(() => {
    if (scene.busy || !state) return;
    if (state.meddling && meddled !== `${state.raceNo}-${state.race.seq}`) {
      meddled = `${state.raceNo}-${state.race.seq}`;
      const can = canMeddle();
      play('bell');
      announce('meddle', 2, 3000);
      flash('title', 2600, 'meddle', h('b', {}, 'MEDDLING TIME!'), h('span', {}, isTv() ? 'Grab your phones!' : can ? 'Your one chance this race' : 'The race waits a moment'));
      if (can) setTimeout(showTools, 60);
      if (can) buzz();
      caption('The race stops for meddling!', can || isTv() ? `First ${state.meddling.slots} players only.` : 'You have nothing left to use.', 'stunt');
    }
    render();
    if (partyDue && state.phase === 'payout') {
      partyDue = false;
      if (state.race.racers.some((x) => !x.out)) scene.party();
      setTimeout(() => state?.phase === 'payout' && scene.showcase(true), 2600);
    }
  });
});

// A new part of the evening begins.
function enter(before) {
  const { phase } = state;
  chosen = null;
  aiming = sure = false;
  tab = 'racers';
  $('panel').scrollTop = 0;
  if (phase === 'plant') announce('sneak', 1, 3000);
  if (phase === 'bet' && before) announce('bet', 1, 2500);
  if (phase === 'final') {
    announce('champion', 2, 3000);
    if (before) scene.party(), scene.showcase(false);
  }
  if (phase !== 'race') $('card').replaceChildren();
  if (phase !== 'bet' && phase !== 'race') caption('');
  if (phase === 'race' && scene.flat && !state.race.seq) caption('Look at the TV!', 'The race is about to start.');
}
const buzz = () => scene.flat && navigator.vibrate?.(80); // a phone at a TV table makes no sound

// Say out loud what just happened in the betting, and whose turn it is now.
function betNews(before) {
  if (before?.phase === 'bet' && before.pick === state.pick) return;
  const fresh = before?.phase === 'bet' ? state.market.find((s) => s.owner !== null && before.market.find((o) => o.id === s.id)?.owner === null) : null;
  const news = fresh ? `${nameOf(fresh.owner)} bet on ${slipName(fresh)}. ` : '';
  if (state.turn === state.me) {
    play('coin');
    buzz();
    announce('yourturn', 2, 2000);
    flash('title', 1800, 'turn', h('b', {}, 'YOUR TURN!'), h('span', {}, `Choose bet ${state.round} of 2`));
    caption(`${news}Now it is your turn!`, '', 'good');
  } else caption(`${news}${state.players[state.turn].name} is choosing.`, isTv() ? state.order.slice(state.pick + 1).length ? `Next: ${state.players[state.order[state.pick + 1]].name}.` : 'The last bet of this race.' : turnsUntilMe());
  if (isTv() && fresh) scene.focus(fresh.r ?? null);
}
function turnsUntilMe() {
  const wait = state.order.slice(state.pick).indexOf(state.me);
  return wait < 0 ? 'You have made both your bets.' : wait === 1 ? 'You are next!' : `${wait} turns until yours.`;
}
function tick() {
  const left = Math.ceil((clockEnds - performance.now()) / 1000);
  document.querySelectorAll('.clock').forEach((el) => {
    el.textContent = `${Math.floor(Math.max(left, 0) / 60)}:${String(Math.max(left, 0) % 60).padStart(2, '0')}`;
    el.classList.toggle('hurry', left <= 10);
  });
}
setInterval(tick, 250);

const isHost = () => state.host === state.me;
const slipOf = (id) => state.market.find((s) => s.id === id);
const slipName = (s) => `${s.side ? `${SIDES[s.side][0]}: ${s.yes ? 'yes' : 'no'}` : s.who === undefined ? NAMES[s.r] : CAST[s.who].name}${s.risky ? ' (risky)' : ''}`;
const signed = (n) => (n > 0 ? `+${n}` : `${n}`.replace('-', '−'));
const nameOf = (i) => (i === state.me ? 'You' : state.players[i].name);
const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const tone = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : '');

const roster = () => h('ul', { className: 'players' }, state.players.map((p, i) => h('li', { className: `${state.turn === i ? 'now' : ''} ${p.online ? '' : 'away'}` },
  nameOf(i), h('span', { className: 'coins' }, p.coins), state.phase === 'plant' ? h('span', {}, p.planted ? '✓' : '…') : null)));
const steps = (now) => h('ol', { className: 'steps', 'aria-label': 'This race' }, ['Sneak', 'Bet', 'Race'].map((t, i) => h('li', { className: i === now ? 'now' : i < now ? 'past' : '' }, `${i + 1}. ${t}`)));
const stakes = () => (MULT[state.raceNo - 1] > 1 ? h('p', { className: 'stakes' }, 'Last race: every win and loss is doubled. The numbers below already include it.') : null);
const foot = (...kids) => h('div', { className: 'foot' }, ...kids);
const reacts = () => h('div', { className: 'reacts' }, REACTIONS.map((emoji) => h('button', { 'aria-label': `React ${emoji}`, onclick: () => socket.emit('react', { emoji }) }, emoji)));

function render() {
  if (!state) return;
  const { phase } = state;
  const racing = phase === 'race' || (phase === 'payout' && scene.busy); // let the last card play out first
  document.body.dataset.phase = racing ? 'race' : phase;
  $('bar').hidden = $('zoom').hidden = false;
  $('race-label').textContent = phase === 'lobby' ? 'Table Runners' : `Race ${state.raceNo}/${state.races}${MULT[state.raceNo - 1] > 1 ? ` · ×${MULT[state.raceNo - 1]}` : ''}`;
  scene.setMode(racing ? 'race' : phase === 'payout' || phase === 'final' ? 'podium' : 'line');
  if (!racing && phase !== 'bet') caption('');
  if (!racing) $('card').replaceChildren();
  const night = phase === 'lobby' ? 0 : state.raceNo - 1;
  scene.setTheme(night);
  setSong(racing ? ['supper', 'storm', 'disco'][night] : 'lounge');
  setBoost(racing && told?.lap > 1 ? 12 : 0);
  if (phase !== 'bet') scene.focus(null);
  if (racing) return drawBoard(), raceView();
  if (isTv()) return screen.draw(phase);
  ({ lobby: lobbyView, bet: betView, plant: plantView, payout: payoutView, final: finalView })[phase]();
}

function lobbyView() {
  const link = `${location.origin}/r/${state.code}`;
  const share = async () => {
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Table Runners', url: link });
      else {
        await navigator.clipboard.writeText(link);
        caption('Link copied. Send it to everyone!');
      }
    } catch { /* they closed the share sheet */ }
  };
  const few = state.players.length < 2;
  const empty = Array.from({ length: 6 - state.players.length }, (_, i) => h('li', { className: 'empty' }, i ? 'Empty seat' : 'Scan the code to sit here'));
  const trophies = cabinet.lobby();
  const asks = trophies?.classList.contains('asks'); // a question must not be out of sight on a phone
  show(h('h2', {}, 'Who is coming to dinner?'), asks && trophies,
    h('div', { className: 'row invite' }, h('div', { className: 'grow' }, h('p', { className: 'soft' }, 'Table code'), h('div', { className: 'code' }, state.code), h('button', { onclick: share }, 'Share the link')),
      h('img', { className: 'qr', src: `/qr/${state.code}`, alt: 'QR code to join this table' })),
    h('ul', { className: 'seats' }, state.players.map((p, seat) => h('li', { className: p.online ? '' : 'away' }, h('span', { className: 'grow' }, h('b', {}, nameOf(seat)), h('small', {}, [seat === state.host && 'host', p.bot && 'bot', !p.online && 'away'].filter(Boolean).join(', '))),
      isHost() && seat !== state.me ? h('button', { 'aria-label': `Remove ${p.name}`, onclick: () => send('lobby', { change: 'remove', seat }) }, '✕') : null)), empty),
    !asks && trophies, story(),
    isHost()
      ? foot(state.players.length < 6 ? h('button', { onclick: () => send('lobby', { change: 'bot' }) }, 'Add a bot') : null, h('button', { className: 'main', disabled: few, onclick: () => send('lobby', { change: 'start' }) }, few ? 'Add 1 more player to start' : 'Start the first race'))
      : foot(h('p', { className: 'waiting' }, `Waiting for ${state.players[state.host]?.name}${state.tv ? ' or the TV' : ''} to start.`)));
}

/* ---------- 1. Sneak ---------- */

const stats = (r) => {
  const f = state.form[r];
  return [h('span', {}, `👣 ${plural(f.steps, 'square')}`), h('span', {}, `↔ ${plural(f.veers, 'sidestep')}`), h('span', {}, `💫 ${plural(f.mishaps, 'mishap')}`)];
};
const guide = () => h('div', { className: 'guide' }, h('h3', {}, 'Already in the deck'), NAMES.map((name, r) => h('div', { className: 'form', css: { '--c': COLORS[r] } }, h('img', { src: FACES[r], alt: '' }), h('div', {}, h('b', {}, name), h('span', { className: 'stats' }, stats(r))))),
  h('p', { className: 'soft' }, `Plus ${state.wilds} wild cards that nobody can predict. Everybody also has 1 second wind: it gets them up, turns them the right way and moves them 1. The table is ${LENGTH} squares long and the deck is used up to twice.`));

function plantView() {
  if (state.planted) {
    const left = state.players.filter((p) => !p.planted).map((p) => p.name);
    return show(steps(0), h('h2', {}, 'Your card is in!'), h('div', { className: 'hand one' }, cardFace(state.planted)),
      h('p', { className: 'waiting' }, `Waiting for ${list(left)}. `, h('span', { className: 'clock' })), h('p', { className: 'soft' }, 'Betting is next. You know something they don’t.'), roster(), guide());
  }
  const c = state.hand[chosen];
  show(steps(0), h('h2', {}, 'Sneak a card into the deck'), h('p', {}, 'Pick one. It will turn up during the race, and only you know it is there. Then you place your bets.'),
    h('div', { className: 'hand' }, state.hand.map((card, i) => cardFace(card, 'button', { 'aria-pressed': chosen === i, onclick: () => ((chosen = i), play('card'), render()) }))),
    guide(), roster(),
    foot(h('button', { className: 'main', disabled: !c, onclick: () => send('plant', { index: chosen }) }, c ? `Sneak in ${c.r === undefined ? '' : `${NAMES[c.r]}: `}${describe(c)[0]}` : 'Tap a card to choose it'), h('span', { className: 'clock' })));
}

/* ---------- 2. Bet ---------- */

const cells = (pairs) => h('span', { className: 'cells' }, pairs.map(([label, n]) => h('span', {}, h('small', {}, label), h('b', { className: tone(n) }, signed(n * MULT[state.raceNo - 1])))));
// Every slip comes as two buttons: play it safe, or take the risk.
const pair = (s, mine) => [false, true].map((risky) => {
  const pay = risky ? s.bold : s.safe;
  return h('button', { className: `slip ${risky ? 'risky' : 'safe'}`, 'aria-label': `Bet on ${slipName({ ...s, risky: false })}, ${risky ? 'risky' : 'safe'}`, disabled: !mine, onclick: () => send('bet', { id: s.id, risky }) },
    h('small', { className: 'odds' }, risky ? '🎲 Risky' : '🛟 Safe'), cells(s.side ? [['Right', pay[0]], ['Wrong', pay[1]]] : ORDINAL.slice(0, 3).map((label, i) => [label, pay[i]])));
});
function sideCard(id, mine) {
  const answer = (s) => h('div', { className: 'answer' }, h('b', {}, s.yes ? 'Yes' : 'No'),
    s.owner !== null ? h('span', { className: 'gone' }, s.owner === state.me ? 'Your bet' : `Taken by ${nameOf(s.owner)}`) : !state.open.includes(s.id) ? h('span', { className: 'gone' }, 'You took the other side') : pair(s, mine));
  return h('div', { className: 'question' }, h('b', {}, `${SIDES[id][0]}?`), h('small', {}, SIDES[id][1]), state.market.filter((s) => s.side === id).map(answer));
}

function betView() {
  const mine = state.turn === state.me;
  const done = state.players[state.me].slips.map(slipOf);
  const twice = mine && state.round === 1 && state.order[state.pick + 1] === state.me;
  const lineup = NAMES.map((name, r) => {
    const slips = state.market.filter((s) => s.r === r);
    const best = slips.find((s) => state.open.includes(s.id));
    const takers = slips.filter((s) => s.owner !== null).map((s) => nameOf(s.owner));
    const look = () => scene.focus(r);
    return h('div', { className: 'racer', css: { '--c': COLORS[r] }, onclick: look, onpointerenter: (e) => e.pointerType === 'mouse' && look(), onfocusin: (e) => e.target.matches(':focus-visible') && look() }, h('button', { className: 'face', 'aria-label': `Look at ${name}` }, h('img', { src: FACES[r], alt: '' })),
      h('div', { className: 'who' }, h('b', {}, name), h('span', { className: 'stats' }, stats(r)), takers.length ? h('span', { className: 'takers' }, `Backed by ${list(takers)}${best ? `, so the ${['', 'second', 'last'][best.tier]} slip pays less` : ''}`) : null),
      best ? h('div', { className: 'pair' }, pair(best, mine)) : h('span', { className: 'gone' }, 'All 3 slips taken'));
  });
  const secret = state.planted;
  show(steps(1), h('div', { className: 'row' }, h('h2', { className: 'grow' }, mine ? `Your turn: bet ${state.round} of 2` : `${state.players[state.turn].name} is choosing`), h('span', { className: 'clock' })),
    h('ol', { className: 'turns', 'aria-label': 'Betting order' }, state.order.map((seat, i) => h('li', { className: `${i === state.pick ? 'now' : i < state.pick ? 'past' : ''} ${seat === state.me ? 'me' : ''}` }, nameOf(seat)))),
    twice ? h('p', { className: 'soft' }, 'The order turns round after this, so you bet twice in a row.') : null,
    secret ? h('p', { className: 'secret' }, h('b', {}, '🤫 Your secret card: '), `${secret.r === undefined ? '' : `${NAMES[secret.r]}, `}${describe(secret).join(': ')}.`) : null,
    done.length ? h('p', { className: 'secret bets' }, h('b', {}, '🎟️ You bet on: '), `${list(done.map(slipName))}.`) : null,
    stakes(),
    h('div', { className: 'tabs' }, [['racers', 'Racers'], ['sides', 'Side bets']].map(([id, text]) => h('button', { 'aria-pressed': tab === id, onclick: () => ((tab = id), render()) }, text))),
    h('div', { className: `pane ${tab === 'racers' ? 'open' : ''}` }, h('p', { className: 'soft' }, `First to ${LENGTH} squares wins. These counts are each racer’s cards in the deck, not counting the ${state.players.length} secret ones. Coming 4th pays nothing and costs nothing.`), lineup),
    h('div', { className: `pane ${tab === 'sides' ? 'open' : ''}` }, h('h3', {}, 'Two questions about this race'), h('p', { className: 'soft' }, 'Safe bets never cost you anything. A risky one pays more, but being wrong costs you coins.'), h('div', { className: 'sides' }, [...new Set(state.market.flatMap((s) => s.side ?? []))].map((id) => sideCard(id, mine)))),
    roster());
}

/* ---------- 3. Race ---------- */

const worth = (s) => (told?.seq ? told.worth?.[s.id] ?? 0 : 0);
const slipRow = (s) => h('div', { css: { '--c': COLORS[s.r] ?? '#2f5d5a' } }, s.side ? h('i', {}, '🎲') : h('img', { src: FACES[s.r], alt: '' }),
  h('span', { className: 'grow' }, h('b', {}, slipName(s)), h('small', { className: 'takers' }, (s.side ? ['Right', 'Wrong'] : ORDINAL.slice(0, 3)).map((label, i) => `${label} ${signed((s.risky ? s.bold : s.safe)[i] * MULT[state.raceNo - 1])}`).join('  '))), h('b', { className: tone(worth(s)) }, signed(worth(s))));

// On a phone the tools could be out of sight when the race stops. Afterwards the standings come back.
let scrolled = false;
function showTools() {
  const tools = document.querySelector('.live-now')?.getBoundingClientRect();
  const panel = $('panel').getBoundingClientRect();
  if (!tools || (tools.top >= panel.top && tools.bottom <= panel.bottom)) return;
  scrolled = true;
  $('panel').scrollTo({ top: $('panel').scrollTop + tools.top - panel.top - 8, behavior: 'smooth' });
}
let aiming = false;
let sure = false; // the thump is once a game, so it asks twice
function raceView() {
  if (state?.race && scene.flat && !board) return show(h('div', { className: 'on-tv' }, h('i', {}, '📺'), h('h2', {}, 'The race is on the TV'), h('p', {}, 'This phone joins in with the next card.')));
  if (!state?.race || !told || !board) return;
  if (isTv()) return screen.draw('race');
  const me = state.players[state.me];
  const stopped = Boolean(state.meddling) && !scene.busy;
  const live = stopped && canMeddle();
  if (!live) {
    aiming = sure = false;
    if (scrolled) setTimeout(() => $('panel').scrollTo({ top: 0, behavior: 'smooth' }), 60);
    scrolled = false;
  }
  const mine = me.slips.map(slipOf);
  const total = mine.reduce((n, s) => n + worth(s), 0);
  const running = NAMES.map((_, r) => r).filter((r) => !board[r].out && !board[r].place);
  const waiting = state.queued.map((q) => `${nameOf(q.seat)}: ${q.kind === 'thump' ? 'a thump' : `${GADGETS[q.kind][1].toLowerCase()} on ${NAMES[q.target]}`}`);
  const [icon, name, text] = GADGETS[state.gadget] ?? [];
  const soon = told.meddleIn ? `The race stops for meddling in ${plural(told.meddleIn, 'card')}.` : 'No more meddling in this race.';
  const banner = stopped
    ? h('div', { className: 'window' }, h('div', { className: 'row' }, h('b', { className: 'grow' }, 'Meddling time!'), h('span', { className: 'clock' })),
      h('div', { className: 'row' }, h('p', {}, live ? `${state.meddling.slots === 1 ? 'Only 1 place' : `${state.meddling.slots} places`} left, first come, first served.` : 'The race goes on in a moment.'),
      live ? h('button', { className: 'main', onclick: () => send('pass') }, 'Not now') : null))
    : state.gadget || me.thump ? h('p', { className: 'locked' }, `🔒 ${state.phase === 'race' ? soon : 'The last card is being played.'}`) : null;
  const gadget = state.gadget
    ? h('button', { className: `gadget ${aiming ? 'armed' : ''}`, disabled: !live, onclick: () => ((aiming = !aiming), (sure = false), play('coin'), raceView()) }, h('i', {}, icon), h('span', {}, h('small', {}, aiming ? 'Who gets it?' : 'Your gadget, once this race'), h('b', {}, name), h('small', {}, text)), h('strong', {}, aiming ? 'Cancel' : 'Use it'))
    : h('p', { className: 'spent' }, `Gadget used.${state.raceNo < state.races ? ' You get a new one next race.' : ''}`);
  const thumps = me.thump
    ? h('div', { className: 'thumps' }, h('p', {}, h('b', {}, 'Thump the table, once all game. '), 'Everyone slides 1 lane.'), h('div', { className: 'row' }, [1, -1].map((d) => h('button', { className: `thump ${sure === d ? 'sure' : ''}`, disabled: !live, onclick: () => (sure === d ? ((sure = false), send('thump', { d })) : ((sure = d), raceView())) },
      sure === d ? `Sure? ${d > 0 ? '⬅' : ''} Thump! ${d < 0 ? '➡' : ''}` : d > 0 ? `⬅ To the ${side(d)}` : `To the ${side(d)} ➡`))))
    : h('p', { className: 'spent' }, 'You have used your thump for this evening.');
  const rows = state.players.map((p, i) => {
    const slips = p.slips.map(slipOf);
    const before = p.coins - (state.phase === 'payout' ? p.gain : 0);
    return { i, slips, before, after: Math.max(0, before + slips.reduce((n, s) => n + worth(s), 0)) };
  }).sort((a, b) => b.after - a.after);
  show(h('div', { className: 'deck' }, h('b', {}, told.seq || live ? (told.lap > 1 ? 'Last time through the deck' : 'First time through the deck') : 'Get ready'), h('span', {}, `${plural(told.left, 'card')} left`), h('progress', { max: told.total ?? 1, value: told.left, 'aria-label': 'Cards left' })),
    standings,
    waiting.length ? h('p', { className: 'next' }, `Up next: ${waiting.join(' · ')}`) : null,
    h('div', { className: `tools ${live ? 'live-now' : ''}` }, banner, gadget, aiming ? h('div', { className: 'targets' }, running.map((r) => h('button', { css: { '--c': COLORS[r] }, 'aria-label': `Use it on ${NAMES[r]}`, onclick: () => ((aiming = false), send('fire', { target: r })) }, h('img', { src: FACES[r], alt: '' }), h('small', {}, NAMES[r])))) : thumps),
    h('div', { className: 'row live' }, h('h3', { className: 'grow' }, 'Your bets, if it ended now'), h('b', { className: tone(total) }, signed(total))),
    h('div', { className: 'mine' }, mine.map(slipRow)),
    h('h3', {}, 'Everyone, if it ended now'),
    h('ul', { className: 'rivals' }, rows.map(({ i, slips, before, after }) => h('li', { className: i === state.me ? 'me' : '' }, h('span', { className: 'grow' }, h('b', {}, nameOf(i)), h('small', {}, slips.map(slipName).join(', '))), h('span', { className: 'coins' }, `${before} → `, h('b', { className: tone(after - before) }, after))))),
    reacts());
}

/* ---------- Afterwards ---------- */

function whyOver() {
  const { racers, served } = state.race;
  if (racers.some((x) => x.place && x.y < LENGTH)) return 'Only one racer was left, so they took the last open place.';
  if (racers.filter((x) => x.place).length >= 3) return 'Three racers finished, so the race was over.';
  if (racers.every((x) => x.out || x.place)) return racers.some((x) => x.place) ? 'Nobody was left on the table.' : 'Everybody fell off the table!';
  return served ? 'The cards ran out, so the rest were placed by how far they got.' : '';
}
function payoutView() {
  const me = state.players[state.me];
  const waiting = state.players.filter((p) => !p.ready).map((p) => p.name);
  const cut = me.raw < me.gain; // saved by the floor of zero
  const head = me.gain > 0 ? `You won ${plural(me.gain, 'coin')}!` : me.gain < 0 ? `You lost ${plural(-me.gain, 'coin')}` : cut ? 'Your bets lost, but you had nothing left to lose' : 'You broke even';
  show(h('h2', {}, head), cut ? h('p', { className: 'soft' }, `Your bets came to ${signed(me.raw)}, but nobody can go below zero.`) : null, h('p', {}, whyOver()),
    h('ol', { className: 'order' }, state.result.map((r, i) => {
      const x = state.race.racers[r];
      return h('li', { css: { '--c': COLORS[r] }, className: x.out ? 'out' : '' }, h('b', { className: 'spot' }, ORDINAL[i]), h('img', { src: FACES[r], alt: '' }), h('span', {}, h('b', {}, NAMES[r]), h('small', {}, x.out ? 'Fell off' : x.place ? (x.y < LENGTH ? 'Last one standing' : 'Finished') : `${plural(LENGTH - x.y, 'square')} short`)));
    })),
    h('h3', {}, 'Who won what'),
    h('ul', { className: 'rivals' }, state.players.map((p, i) => h('li', { className: i === state.me ? 'me' : '' }, h('span', { className: 'grow' }, h('b', {}, nameOf(i)), h('small', {}, p.slips.map(slipOf).map((s) => `${slipName(s)} ${signed(s.paid)}`).join(', '), p.raw < p.gain ? ' (stopped at 0)' : '')), h('b', { className: tone(p.gain) }, signed(p.gain)), h('span', { className: 'coins' }, p.coins)))),
    scene.canReplay ? h('button', { onclick: () => scene.showcase(true) }, '🎬 Watch the replay again') : null,
    reacts(), foot(h('button', { className: 'main', disabled: me.ready, onclick: () => send('ready') }, me.ready ? `Waiting for ${list(waiting)}` : state.raceNo >= state.races ? 'See who won the evening' : `On to race ${state.raceNo + 1}`), h('span', { className: 'clock' })));
}

function finalView() {
  const order = state.players.map((p, i) => ({ ...p, i })).sort((a, b) => b.coins - a.coins);
  const winners = order.filter((p) => p.coins === order[0].coins).map((p) => nameOf(p.i));
  const { best } = state;
  show(h('h1', {}, `${list(winners)} ${winners.length > 1 || winners[0] === 'You' ? 'win' : 'wins'}!`),
    h('table', {}, h('thead', {}, h('tr', {}, ['', 'Race 1', 'Race 2', 'Race 3', 'Coins'].map((t) => h('th', {}, t)))),
      h('tbody', {}, order.map((p) => h('tr', { className: p.i === state.me ? 'me' : '' }, h('td', {}, `${1 + order.filter((q) => q.coins > p.coins).length}. ${nameOf(p.i)}`), p.history.map((n) => h('td', { className: tone(n) }, signed(n))), h('td', {}, h('span', { className: 'coins' }, p.coins)))))),
    best ? h('p', { className: 'secret' }, h('b', {}, '🏆 Bet of the evening: '), `${nameOf(best.seat)}, ${slipName(best)} in race ${best.raceNo}, ${signed(best.paid)}.`) : null,
    cabinet.final(), h('p', { className: 'soft' }, 'Everybody started with 10 coins.'), reacts(),
    foot(isHost() ? h('button', { className: 'main', onclick: () => send('lobby', { change: 'open' }) }, 'Play again') : h('p', { className: 'waiting' }, `${state.players[state.host]?.name} can start another game.`)));
}

const screen = createTv({
  h, cabinet, show, send, scene, now: () => ({ state, told }), bar: $('bar'), names: { SHORT, COLORS, FACES },
  slips: { slipOf, slipName, worth, standings }, text: { ORDINAL, SIDES, signed, tone, plural, list, whyOver },
});

// Last, once everything above exists: it may have connected while the models were loading.
socket.on('connect', arrive);
if (socket.connected) arrive();
