import { createScene } from '/scene.js';
import { COLORS } from '/models.js';
import { muted, play, toggleMute } from '/sound.js';

const $ = (id) => document.getElementById(id);
const socket = io();
const NAMES = ['Dame Dribble', 'Prickly Keith', 'Popsworth', 'Wattson'];
const REACTIONS = ['😂', '😱', '😭', '🎉', '🐈'];
const SIDES = {
  smash: ['Smashing evening', 'Two or more fall off'],
  tidy: ['Tidy table', 'Nobody falls off'],
  slip: ['Gravy accident', 'Somebody slips in gravy'],
  dinner: ['Dinner is served', 'Deck runs out before three finish'],
};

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
  for (const [k, v] of Object.entries(props)) {
    if (k === 'css') Object.entries(v).forEach(([a, b]) => el.style.setProperty(a, b));
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
const show = (...kids) => {
  const top = $('panel').scrollTop;
  $('panel').replaceChildren(...kids.flat().filter(Boolean));
  $('panel').scrollTop = top;
};
const send = (event, data = {}) => socket.emit(event, data, (res) => res?.error && call(res.error));

/* ---------- What cards say ---------- */

const side = (d) => (d > 0 ? 'window' : 'fireplace');
const arrow = (d) => (d > 0 ? '⬅' : '➡'); // the camera looks back from the finish
function describe(c) {
  const by = {
    go: () => ['Dash', `${c.n} square${c.n > 1 ? 's' : ''}`],
    veer: () => [`Veer ${arrow(c.d)}`, `toward the ${side(c.d)}`],
    trip: () => ['Trip', 'falls flat'],
    turn: () => ['Dizzy', 'turns around'],
    cat: () => ['The cat', 'swats the leader back 2'],
    bell: () => ['Dinner bell', 'everyone moves 1'],
    gravy: () => ['Gravy spill', 'three slippery puddles'],
    tilt: () => [`Wobbly leg ${arrow(c.d)}`, `all slide to the ${side(c.d)}`],
    thump: () => [`THUMP ${arrow(c.d)}`, `${state?.players[c.seat]?.name ?? 'Someone'} hit the table`],
  };
  return by[c.k]();
}
const GLYPH = { cat: '🐈', bell: '🔔', gravy: '🥣', tilt: '🪑', thump: '👊' };
function cardFace(c, tag = 'div', props = {}) {
  const [title, text] = describe(c);
  return h(tag, { className: 'playing', css: { '--c': COLORS[c.r] ?? '#999' }, ...props },
    c.r === undefined ? h('span', { className: 'glyph' }, GLYPH[c.k]) : h('img', { src: scene.portraits[c.r], alt: NAMES[c.r] }),
    h('b', {}, title), h('span', {}, text));
}

let callTimer;
function call(text) {
  $('call').textContent = text;
  clearTimeout(callTimer);
  callTimer = setTimeout(() => ($('call').textContent = ''), 2600);
}
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const scene = createScene($('view'), {
  card(c) {
    play('card');
    $('card').replaceChildren(...(c ? [cardFace(c)] : []));
  },
  event(ev, card) {
    const n = NAMES[ev.i];
    const lines = {
      fall: [`${n} is off the table!`, `${n} meets the floor!`, `Mind the edge, ${n}. Too late.`],
      finish: [`${n} finishes ${['first', 'second', 'third'][ev.place - 1] ?? ''}!`],
      slip: [`${n} is in the gravy!`],
      topple: [`${n} goes down!`],
      turn: [ev.dir < 0 ? `${n} is running the wrong way!` : `${n} remembers where the finish is.`],
      rise: [`${n} is back up.`],
      cat: [`The cat has noticed ${n}.`],
      bell: ['Dinner bell! Everybody shuffles.'],
      tilt: [card?.k === 'thump' ? `${state?.players[card.seat]?.name} thumps the table!` : 'The table wobbles!'],
    }[ev.e];
    if (lines) call(pick(lines));
  },
});

/* ---------- Getting in ---------- */

function home(text, form = true) {
  document.body.dataset.phase = 'home';
  $('bar').hidden = true;
  $('card').replaceChildren();
  scene.setMode('line');
  const error = h('p', { className: 'error', role: 'alert' });
  const name = h('input', { value: localStorage.getItem('name') ?? '', maxLength: 16, required: true, placeholder: 'Your name', autocomplete: 'off' });
  name.setAttribute('aria-label', 'Your name');
  const typed = h('input', { maxLength: 5, placeholder: 'Table code', autocomplete: 'off' });
  typed.setAttribute('aria-label', 'Table code');
  const enter = (event, data) => {
    if (!name.reportValidity()) return;
    localStorage.setItem('name', name.value.trim());
    socket.emit(event, { name: name.value, token, ...data }, (res) => {
      if (res.error) return (error.textContent = res.error);
      code = res.code;
      history.pushState(null, '', `/r/${code}`);
    });
  };
  show(h('h1', {}, 'Table Runners'), h('p', {}, text),
    form ? h('form', { onsubmit: (e) => (e.preventDefault(), enter(code ? 'join' : 'create', { code })) }, name, h('button', { className: 'main' }, code ? 'Sit down' : 'Start a table')) : null,
    form && !code ? h('form', { onsubmit: (e) => (e.preventDefault(), enter('join', { code: typed.value })) }, h('div', { className: 'row' }, typed, h('button', {}, 'Join'))) : null,
    !form ? h('button', { className: 'main', onclick: () => (location.href = '/') }, 'Start a new table') : null,
    error, h('button', { onclick: () => $('rules').showModal() }, 'How to play'));
}
const welcome = () => home('Bet on runaway household objects. For 2 to 6 people, each on their own screen.');

socket.on('connect', () => {
  $('offline').hidden = true;
  if (!code) return welcome();
  socket.emit('visit', { code, token }, ({ status, host }) => {
    if (status === 'open') home(`${host} saved you a seat.`);
    if (status === 'missing') home('This table has been cleared, or the link has a typo.', false);
    if (status === 'full') home('That table is full.', false);
    if (status === 'playing') home('They have already started. Ask to join the next game.', false);
  });
});
socket.on('disconnect', () => ($('offline').hidden = false));
socket.on('removed', () => {
  code = state = null;
  history.replaceState(null, '', '/');
  welcome();
});
socket.on('react', ({ emoji, seat }) => {
  const el = h('span', { css: { left: `${10 + Math.random() * 75}%` } }, emoji, h('small', {}, state?.players[seat]?.name ?? ''));
  $('floaters').append(el);
  setTimeout(() => el.remove(), 2400);
});
addEventListener('popstate', () => location.reload());

$('help').onclick = () => $('rules').showModal();
const muteIcon = () => ($('mute').textContent = muted ? '🔇' : '🔊');
$('mute').onclick = () => (toggleMute(), muteIcon());
muteIcon();
$('leave').onclick = () => confirm('Leave this table? A bot takes over your seat.') && socket.emit('leave');

/* ---------- The table ---------- */

socket.on('state', (next) => {
  const before = state;
  state = next;
  if (next.phase !== 'lobby' && before && next.phase === 'bet' && next.turn === next.me && before.turn !== next.me) play('coin');
  if (!next.race) return render();
  const shown = scene.sync(next.raceNo, next.race);
  render();
  shown.then(() => {
    if (state !== next) return;
    render();
    if (next.phase === 'payout' && before?.phase === 'race') scene.party();
  });
});

const isHost = () => state.host === state.me;
const slipOf = (id) => state.market.find((s) => s.id === id);
const slipName = (s) => (s.side ? SIDES[s.side][0] : NAMES[s.r]);
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
const nameOf = (i) => (i === state.me ? 'You' : state.players[i].name);

function roster(hold = false) {
  return h('ul', { className: 'players' }, state.players.map((p, i) => h('li', { className: `${state.turn === i ? 'now' : ''} ${p.online ? '' : 'away'}` },
    i === state.me ? 'You' : p.name, h('span', { className: 'coins' }, hold ? p.coins - p.gain : p.coins),
    state.phase === 'plant' && p.planted ? '✓' : null, state.phase === 'payout' && !hold && p.ready ? '✓' : null)));
}

function render() {
  if (!state) return;
  const { phase } = state;
  const racing = phase === 'race' || (phase === 'payout' && scene.busy); // let the last card play out first
  document.body.dataset.phase = phase;
  $('bar').hidden = false;
  $('race-label').textContent = phase === 'lobby' ? 'Table Runners' : `Race ${state.raceNo} of ${state.races}${state.raceNo > 1 ? `, slips pay ×${state.raceNo}` : ''}`;
  scene.setMode(racing ? 'race' : phase === 'payout' || phase === 'final' ? 'podium' : 'line');
  if (!racing) $('card').replaceChildren();
  if (racing) return raceView();
  ({ lobby: lobbyView, bet: betView, plant: plantView, payout: payoutView, final: finalView })[phase]();
}

function lobbyView() {
  const link = `${location.origin}/r/${state.code}`;
  const share = async () => {
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Table Runners', url: link });
      else {
        await navigator.clipboard.writeText(link);
        call('Link copied.');
      }
    } catch { /* they closed the share sheet */ }
  };
  show(h('div', { className: 'row' }, h('div', { className: 'grow' }, h('p', { className: 'soft' }, 'Table code'), h('div', { className: 'code' }, state.code), h('button', { onclick: share }, 'Share the link')),
    h('img', { className: 'qr', src: `/qr/${state.code}`, alt: 'QR code to join this table' })),
  h('ul', { className: 'players lobby' }, state.players.map((p, seat) => h('li', { className: p.online ? '' : 'away' }, h('span', { className: 'grow' }, p.name, seat === state.host ? ' (host)' : '', p.bot ? ' (bot)' : ''),
    isHost() && seat !== state.me ? h('button', { onclick: () => send('lobby', { change: 'remove', seat }) }, 'Remove') : null))),
  isHost()
    ? [state.players.length < 6 ? h('button', { onclick: () => send('lobby', { change: 'bot' }) }, 'Add a bot') : null, h('p', {}), h('button', { className: 'main', disabled: state.players.length < 2, onclick: () => send('lobby', { change: 'start' }) }, state.players.length < 2 ? 'Waiting for company' : 'Start the first race')]
    : h('p', {}, `Waiting for ${state.players[state.host]?.name} to start.`));
}

const payText = (pay) => pay.map(signed).join(' / ');
function slipButton(s, mine) {
  const label = s.side ? [h('b', {}, SIDES[s.side][0]), h('small', {}, SIDES[s.side][1]), `${signed(s.win)} / ${s.lose}`] : [payText(s.pay), h('small', {}, '1st / 2nd / 3rd / else')];
  const taken = s.owner !== null;
  return h('button', { className: 'slip', disabled: !mine || taken, onclick: () => send('bet', { id: s.id }) }, label, taken ? h('small', {}, `Taken: ${nameOf(s.owner)}`) : null);
}

function betView() {
  const mine = state.turn === state.me;
  const lineup = NAMES.map((name, r) => {
    const slips = state.market.filter((s) => s.r === r);
    const best = slips.find((s) => state.open.includes(s.id));
    const f = state.form[r];
    const takers = slips.filter((s) => s.owner !== null).map((s) => nameOf(s.owner));
    return h('div', { className: 'racer', css: { '--c': COLORS[r] } }, h('img', { src: scene.portraits[r], alt: '' }),
      h('div', {}, h('b', {}, name), h('span', { className: 'soft' }, `${f.steps} steps, ${f.veers} veer${f.veers === 1 ? '' : 's'}, ${f.mishaps} mishap${f.mishaps === 1 ? '' : 's'}`), takers.length ? h('span', { className: 'takers' }, `Backed by ${takers.join(', ')}`) : null),
      best ? slipButton(best, mine) : h('span', { className: 'soft' }, 'Sold out'));
  });
  show(h('h2', {}, mine ? `Your pick: take slip ${state.round} of 2` : `${state.players[state.turn].name} is choosing slip ${state.round} of 2`), roster(),
    state.planted ? h('p', { className: 'soft' }, `Your secret card: ${state.planted.r === undefined ? '' : `${NAMES[state.planted.r]}, `}${describe(state.planted).join(', ')}.`) : h('p', { className: 'soft' }, 'The numbers show what is in the race deck for each racer. Next you all sneak in one more card.'),
    lineup, h('div', { className: 'sides' }, state.market.filter((s) => s.side).map((s) => slipButton(s, mine))));
}

function plantView() {
  const slips = state.players[state.me].slips.map(slipOf);
  if (state.planted) {
    const left = state.players.filter((p) => !p.planted).map((p) => p.name);
    return show(h('h2', {}, 'Your card is in the deck'), roster(), h('p', {}, `Waiting for ${left.join(', ')}.`));
  }
  show(h('h2', {}, 'Sneak one card into the race'), h('p', { className: 'soft' }, `Nobody will know it was you. You backed: ${slips.map(slipName).join(', ')}.`),
    h('div', { className: 'hand' }, state.hand.map((c, index) => cardFace(c, 'button', { onclick: () => send('plant', { index }) }))), roster());
}

const mySlips = (paid) => h('div', { className: 'mine' }, state.players[state.me].slips.map(slipOf).map((s) => h('div', { css: { '--c': COLORS[s.r] ?? '#2f5d5a' } },
  s.side ? null : h('img', { src: scene.portraits[s.r], alt: '' }), h('span', { className: 'grow' }, h('b', {}, slipName(s)), h('small', { className: 'takers' }, s.side ? SIDES[s.side][1] : '')),
  paid ? h('b', { className: s.paid > 0 ? 'up' : 'down' }, signed(s.paid)) : s.side ? `${signed(s.win)} / ${s.lose}` : payText(s.pay))));
const reacts = () => h('div', { className: 'reacts' }, REACTIONS.map((emoji) => h('button', { 'aria-label': `React ${emoji}`, onclick: () => socket.emit('react', { emoji }) }, emoji)));

function raceView() {
  const me = state.players[state.me];
  const { race } = state;
  show(h('h2', {}, race.seq ? (race.lap > 1 ? 'Last time through the deck!' : 'They are off!') : 'On your marks…'),
    h('p', { className: 'soft' }, `${race.left} cards left${race.lap > 1 ? ', then dinner is served' : ' before the shuffle'}.`), h('b', {}, 'Your slips'), mySlips(false),
    me.thump ? [h('b', {}, 'Thump the table (once per game)'), h('div', { className: 'row' }, [1, -1].map((d) => h('button', { className: 'main', disabled: state.phase !== 'race', onclick: () => send('thump', { d }) }, `${d > 0 ? '⬅ ' : ''}To the ${side(d)}${d < 0 ? ' ➡' : ''}`)))] : h('p', { className: 'soft' }, 'You have used your thump.'),
    reacts(), roster(true));
}

function payoutView() {
  const me = state.players[state.me];
  const last = state.raceNo >= state.races;
  const waiting = state.players.filter((p) => !p.ready).map((p) => p.name);
  show(h('h2', {}, me.gain > 0 ? `You won ${me.gain} coins` : me.gain < 0 ? `You lost ${-me.gain} coins` : 'You broke even'),
    h('ol', { className: 'order' }, state.result.map((r, i) => h('li', {}, h('img', { src: scene.portraits[r], alt: '' }), h('br'), state.race.racers[r].out ? 'Fell off' : `${i + 1}. ${NAMES[r]}`))),
    mySlips(true),
    h('table', {}, h('tbody', {}, state.players.map((p) => h('tr', {}, h('td', {}, p.name, h('span', { className: 'takers' }, p.slips.map(slipOf).map((s) => `${slipName(s)} ${signed(s.paid)}`).join(', '))), h('td', { className: p.gain < 0 ? 'down' : 'up' }, signed(p.gain)), h('td', {}, h('span', { className: 'coins' }, p.coins)))))),
    h('button', { className: 'main', disabled: me.ready, onclick: () => send('ready') }, me.ready ? `Waiting for ${waiting.join(', ')}` : last ? 'See who won' : 'Next race'), reacts());
}

function finalView() {
  const order = [...state.players].sort((a, b) => b.coins - a.coins);
  const winners = order.filter((p) => p.coins === order[0].coins).map((p) => p.name);
  show(h('h1', {}, `${winners.join(' and ')} ${winners.length > 1 ? 'win' : 'wins'}!`),
    h('table', {}, h('tbody', {}, order.map((p) => h('tr', {}, h('td', {}, `${1 + order.filter((q) => q.coins > p.coins).length}. ${p.name}`), h('td', {}, h('span', { className: 'coins' }, p.coins)))))),
    isHost() ? h('button', { className: 'main', onclick: () => send('lobby', { change: 'open' }) }, 'Play again') : h('p', {}, `${state.players[state.host]?.name} can start another game.`), reacts());
}
