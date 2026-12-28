// TV mode. The big screen shows the race and what everybody may know; the phones are the controllers.
import { CAST, LENGTH, MULT } from './shared.js';
import { audio, muted, play } from './sound.js';

export const SIDE = 0.3; // how much of the TV the panel covers; tv.css has the same number
const page = document.documentElement.classList;

// Nobody touches the screen during a race, but it has to stay on.
let lock = null;
export async function stayAwake() {
  if (lock || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
  lock = true; // asked for
  try {
    lock = await navigator.wakeLock.request('screen');
    lock.addEventListener('release', () => (lock = null));
  } catch {
    lock = null; // low battery, usually
  }
}

/* ---------- On a phone: what to do when the TV is gone ---------- */

const gone = document.createElement('div');
gone.id = 'tv-gone';
gone.hidden = true;
gone.setAttribute('role', 'alert');
document.body.append(gone);
let missing = null;
export function watchTv({ tv, phase }, carryOn) {
  if (tv.on) {
    clearTimeout(missing);
    missing = null;
    gone.hidden = true;
    return;
  }
  // A refresh takes a few seconds, and is nothing to worry anybody with.
  missing ??= setTimeout(() => (gone.hidden = false), 8000);
  const button = document.createElement('button');
  button.textContent = 'Show the race on our phones';
  button.onclick = carryOn;
  const text = document.createElement('p');
  text.textContent = `The TV is not answering.${phase === 'race' ? ' The race waits for it.' : ''} If it comes back, it takes over again.`;
  gone.replaceChildren(text, button);
}

/* ---------- On the TV ---------- */

export function createTv({ h, cabinet, show, send, scene, now, bar, names, slips, text }) {
  const { SHORT, COLORS, FACES } = names;
  const { slipOf, slipName, worth, standings } = slips;
  const { ORDINAL, SIDES, signed, tone, plural, list, whyOver } = text;
  const clock = () => h('span', { className: 'clock' });
  const BRIEF = { smash: 'Smash', clean: 'Clean', slip: 'Gravy', dinner: 'Sugar' }; // the side bets, for a narrow place
  const coins = (n) => h('span', { className: 'coins' }, n);

  // No sound without a click, and a refresh forgets the last one.
  const hear = h('button', { id: 'hear', hidden: true }, '🔇 Click here for sound');
  document.getElementById('stage').append(hear);
  const full = h('button', { className: 'round', 'aria-label': 'Full screen', title: 'Full screen', onclick: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch(() => {}) }, '⛶');
  let on = false;
  function begin() {
    if (on) return;
    on = true;
    page.add('tv');
    bar.querySelector('.grow').after(full);
    setInterval(() => (hear.hidden = !on || muted() || audio()?.state === 'running'), 500);
  }
  // Back to an ordinary page, once this screen is no TV any more.
  function end() {
    if (!on) return;
    on = false;
    page.remove('tv');
    document.getElementById('panel').classList.remove('crowd', 'full');
    full.remove();
    hear.hidden = true;
    scene.asTv(null);
  }

  let known = []; // who has already popped in
  let qr = null;
  function lobby() {
    const { state } = now();
    if (qr?.code !== state.code) qr = { code: state.code, img: h('img', { src: `/qr/${state.code}`, alt: 'QR code to join this table' }) };
    const fresh = state.players.map((p) => p.name).filter((n) => !known.includes(n));
    if (fresh.length) play('coin');
    known = state.players.map((p) => p.name);
    const few = state.players.length < 2 || state.players.every((p) => p.bot);
    const local = ['localhost', '127.0.0.1'].includes(location.hostname);
    show(h('div', { className: 'tv-scan' }, qr.img, h('p', {}, 'Point your phone’s camera here')),
      h('div', { className: 'tv-join' }, h('h1', {}, 'Phones out!'),
        local ? h('p', { className: 'stakes' }, 'Phones cannot reach “localhost”. Use this computer’s network address.') : null,
        h('p', {}, 'Or go to ', h('b', { className: 'tv-url' }, location.host), ' and type'), h('div', { className: 'code' }, state.code),
        h('ul', { className: 'tv-seats' }, Array.from({ length: 6 }, (_, i) => {
          const p = state.players[i];
          return h('li', { className: `${p ? '' : 'empty'} ${p && !p.online ? 'away' : ''} ${fresh.includes(p?.name) ? 'fresh' : ''}` }, h('b', {}, p?.name ?? 'Empty seat'),
            p ? h('button', { 'aria-label': `Remove ${p.name}`, onclick: () => send('lobby', { change: 'remove', seat: i }) }, '✕') : null);
        })),
        cabinet.tv(),
        h('div', { className: 'row' }, state.players.length < 6 ? h('button', { onclick: () => send('lobby', { change: 'bot' }) }, 'Add a bot') : null,
          h('button', { className: 'main', disabled: few, onclick: () => send('lobby', { change: 'start' }) }, few ? 'Waiting for players' : 'Start the first race')),
        h('p', { className: 'soft' }, state.players[state.host] ? `${state.players[state.host].name} can also start from their phone.` : 'This screen shows the race. Everybody bets on their own phone, the owner of this screen too.')));
  }

  const chip = (s, n) => h('span', { className: 'chip', css: { '--c': COLORS[s.r] ?? '#2f5d5a' } }, s.side ? h('i', {}, '❓') : h('img', { src: FACES[s.r], alt: '' }),
    h('span', { className: 'grow' }, s.side ? `${BRIEF[s.side]}: ${s.yes ? 'yes' : 'no'}` : SHORT[s.r], s.risky ? h('small', {}, ' risky') : null), n === null ? null : h('b', { className: tone(n) }, signed(n)));
  // Everybody with their coins and their bets, richest first during a race.
  const people = (rows) => h('ul', { className: 'tv-people' }, rows.map(({ i, p, value, purse, mark }) => h('li', { className: p.online ? '' : 'away' },
    h('div', {}, h('b', {}, p.name, mark ? h('span', { className: 'mark' }, ` ${mark}`) : null), purse), h('div', { className: 'chips' }, p.slips.map(slipOf).map((s) => chip(s, value(s)))))));

  function plant() {
    const { state } = now();
    const left = state.players.filter((p) => !p.planted).length;
    show(h('div', { className: 'row' }, h('h2', { className: 'grow' }, 'Sneak in a card'), clock()), h('p', {}, `On your phone, in secret. ${left} to go.`),
      h('ul', { className: 'tv-purses long' }, state.players.map((p) => h('li', { className: `${p.planted ? 'done' : ''} ${p.online ? '' : 'away'}` }, h('b', {}, p.name), h('span', {}, p.planted ? '✓ done' : 'choosing…'), coins(p.coins)))),
      h('h3', {}, 'Already in the deck'), lineup(false), h('p', { className: 'soft' }, `👣 squares, ↔ sidesteps, 💫 mishaps. Plus ${state.wilds} wild cards and the secret ones.`));
  }
  const lineup = (betting) => {
    const { state } = now();
    const stats = (r) => [['👣', 'steps'], ['↔', 'veers'], ['💫', 'mishaps']].map(([icon, k]) => h('span', {}, `${icon} ${state.form[r][k]}`));
    return h('ul', { className: 'tv-lineup' }, SHORT.map((name, r) => {
      const taken = state.market.filter((s) => s.r === r && s.owner !== null);
      return h('li', { css: { '--c': COLORS[r] } }, h('img', { src: FACES[r], alt: '' }), h('div', { className: 'grow' }, h('div', { className: 'row' }, h('b', { className: 'grow' }, name), h('span', { className: 'stats' }, stats(r))),
        betting ? h('span', { className: 'backers' }, taken.length ? `🎟️ ${taken.map((s) => `${state.players[s.owner].name}${s.risky ? ' 🎲' : ''}`).join(', ')}` : 'No bets yet') : null));
    }));
  };
  function bet() {
    const { state } = now();
    const asked = [...new Set(state.market.flatMap((s) => s.side ?? []))];
    show(h('div', { className: 'row' }, h('h2', { className: 'grow' }, `${state.players[state.turn].name}’s turn`), clock()),
      MULT[state.raceNo - 1] > 1 ? h('p', { className: 'stakes' }, 'Last race: every win and loss is doubled.') : null,
      lineup(true),
      h('ul', { className: 'tv-sides' }, asked.map((id) => h('li', {}, h('b', {}, `${SIDES[id][0]}?`), h('span', { className: 'backers' }, state.market.filter((s) => s.side === id).map((s) => `${s.yes ? 'Yes' : 'No'}: ${s.owner === null ? '–' : `${state.players[s.owner].name}${s.risky ? ' 🎲' : ''}`}`).join('   '))))),
      h('ul', { className: 'tv-purses' }, state.players.map((p, i) => h('li', { className: `${i === state.turn ? 'now' : ''} ${p.online ? '' : 'away'}` }, h('b', {}, p.name), coins(p.coins)))));
  }

  function race() {
    const { state, told } = now();
    const stopped = Boolean(state.meddling) && !scene.busy;
    const rows = state.players.map((p, i) => {
      const before = p.coins - (state.phase === 'payout' ? p.gain : 0); // the last card is still being played
      const after = Math.max(0, before + p.slips.map(slipOf).reduce((n, s) => n + worth(s), 0));
      return { i, p, after, value: worth, purse: h('span', { className: 'coins' }, `${before} → `, h('b', { className: tone(after - before) }, after)) };
    }).sort((a, b) => b.after - a.after);
    show(stopped
      ? h('div', { className: 'window' }, h('div', { className: 'row' }, h('b', { className: 'grow' }, 'Meddling time!'), clock()), h('p', {}, `Grab your phone: ${plural(state.meddling.slots, 'place')} left.`))
      : h('div', { className: 'deck' }, h('b', {}, told.left === told.total ? 'Get ready' : told.lap > 1 ? 'Last time through' : 'The deck'), h('span', {}, `${plural(told.left, 'card')} left`), h('progress', { max: told.total ?? 1, value: told.left, 'aria-label': 'Cards left' })),
    standings, h('h3', {}, 'If it ended now'), people(rows));
  }

  function payout() {
    const { state } = now();
    const waiting = state.players.filter((p) => !p.ready).map((p) => p.name);
    show(h('div', { className: 'row' }, h('h2', { className: 'grow' }, `Race ${state.raceNo} is over`), clock()), h('p', {}, whyOver()),
      h('ol', { className: 'order' }, state.result.map((r, i) => {
        const x = state.race.racers[r];
        return h('li', { css: { '--c': COLORS[r] }, className: x.out ? 'out' : '' }, h('b', { className: 'spot' }, ORDINAL[i]), h('img', { src: FACES[r], alt: '' }), h('span', {}, h('b', {}, SHORT[r]), h('small', {}, x.out ? 'Fell off' : x.place ? 'Finished' : `${plural(LENGTH - x.y, 'square')} short`)));
      })),
      people(state.players.map((p, i) => ({ i, p, mark: p.ready ? '✓' : '', value: (s) => s.paid, purse: h('span', {}, h('b', { className: tone(p.gain) }, signed(p.gain)), ' ', coins(p.coins)) }))),
      h('p', { className: 'waiting' }, `Waiting for ${list(waiting)}.`));
  }

  function final() {
    const { state } = now();
    const order = [...state.players].sort((a, b) => b.coins - a.coins);
    const winners = order.filter((p) => p.coins === order[0].coins).map((p) => p.name);
    const { best } = state;
    show(h('h1', {}, `${list(winners)} ${winners.length > 1 ? 'win' : 'wins'}!`),
      h('table', {}, h('thead', {}, h('tr', {}, ['Race', '1', '2', '3', 'Coins'].map((t) => h('th', {}, t)))),
        h('tbody', {}, order.map((p) => h('tr', {}, h('td', {}, `${1 + order.filter((q) => q.coins > p.coins).length}. ${p.name}`), p.history.map((n) => h('td', { className: tone(n) }, signed(n))), h('td', {}, coins(p.coins)))))),
      best ? h('p', { className: 'secret' }, h('b', {}, '🏆 Bet of the evening: '), `${state.players[best.seat].name}, ${best.side ? slipName(best) : `${CAST[best.who].name}${best.risky ? ' (risky)' : ''}`} in race ${best.raceNo}, ${signed(best.paid)}.`) : null, cabinet.tv(state.players.length > 4 ? 1 : 2),
      h('button', { className: 'main', onclick: () => send('lobby', { change: 'open' }) }, 'Play again'), h('p', { className: 'soft' }, `${state.players[state.host]?.name ?? 'The host'} can also do that from their phone.`));
  }

  const views = { lobby, plant, bet, race, payout, final };
  return {
    end,
    draw(phase) {
      begin();
      scene.asTv(phase === 'lobby' ? 0 : SIDE);
      document.getElementById('panel').classList.toggle('full', phase === 'final' && now().state.players.length > 4);
      document.getElementById('panel').classList.toggle('crowd', phase !== 'lobby' && phase !== 'final' && now().state.players.length > 4);
      views[phase]();
    },
  };
}
