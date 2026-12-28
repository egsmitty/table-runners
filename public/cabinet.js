// The trophy cabinet on the page: the button, the choice in the lobby, the cabinet itself and the news after a game.
// The server counts everything (cabinet.js there). Here are only the words and the shelves.
import { CAST } from '/shared.js';

const SIDE = { smash: 'Smashing evening', clean: 'Clean start', slip: 'Gravy accident', dinner: 'Sugar rush' };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const day = (at) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const betName = (what) => (typeof what === 'number' ? CAST[what]?.name ?? 'somebody' : `${SIDE[what.split('-')[0]]}: ${what.split('-')[1]}`);
// Icon, name, and what it is for.
const RECORDS = {
  evening: ['🪙', 'Richest evening', (r) => plural(r.value, 'coin')],
  bet: ['🎯', 'Biggest winning bet', (r) => `+${r.value}${r.what === undefined ? '' : ` on ${betName(r.what)}`}`],
  streak: ['🔥', 'Longest winning streak', (r) => `${r.value} evenings in a row`],
  duds: ['🌧️', 'Worst luck', (r) => `${r.value} bets in a row without a coin`],
};
const TROPHIES = {
  champion: ['🏆', 'Head of the Table', (t) => `most evenings won: ${t.value}`],
  second: ['🥈', 'Second Helping', (t) => `most often second: ${t.value}`],
  spoon: ['🥄', 'The Wooden Spoon', (t) => `most often last: ${t.value}`],
  drought: ['🏜️', 'The Dry Gravy Boat', (t) => `${t.value} evenings since the last win`],
  risky: ['🎲', 'Plays with Matches', (t) => `${t.value}% of all bets risky`],
  safe: ['🧤', 'The Oven Gloves', (t) => `${t.value}% of all bets safe`],
  loyal: ['💘', 'True Love', (t) => `backed ${t.what === undefined ? 'one racer' : betName(t.what)} ${t.value} times`],
  chaos: ['🔮', 'Prophet of Doom', (t) => `${plural(t.value, 'coin')} from side bets`],
};

// Cabinets this browser knows, the last one used first.
const KEY = 'cabinets';
function known() {
  try {
    const all = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(all) ? all.filter((c) => typeof c?.code === 'string' && typeof c.name === 'string') : [];
  } catch {
    return [];
  }
}
const remember = (code, name) => localStorage.setItem(KEY, JSON.stringify([{ code, name }, ...known().filter((c) => c.code !== code)].slice(0, 6)));
const forget = (code) => localStorage.setItem(KEY, JSON.stringify(known().filter((c) => c.code !== code)));

// `table()` says { phase, host } of the table this browser sits at, or null.
export function createCabinet({ h, socket, faces, table, redraw, flash, play }) {
  let ready = false; // the server has somewhere to save
  let here = { on: false }; // the cabinet of this table
  let started = false; // this browser has just started the table
  let busy = false;
  let problem = '';
  let cheered = null; // the news that has been shown big
  const ask = (event, data = {}) => new Promise((done) => socket.timeout(15_000).emit(event, data, (err, res) => done(err ? { error: 'No answer. Try again in a minute.' } : res)));

  // Kept, or what is typed would be gone whenever somebody sits down.
  const newName = h('input', { maxLength: 24, placeholder: 'Name, like “Sunday dinner”', autocomplete: 'off' });
  newName.setAttribute('aria-label', 'Name of the new cabinet');

  const dialog = h('dialog', { id: 'cabinet', onclick: (e) => e.target === dialog && dialog.close() });
  dialog.setAttribute('aria-labelledby', 'cabinet-title');
  document.body.append(dialog);
  function fill(title, ...kids) {
    dialog.replaceChildren(h('header', {}, h('h2', { id: 'cabinet-title', tabIndex: -1, autofocus: true }, title), h('button', { className: 'round', 'aria-label': 'Close', onclick: () => dialog.close() }, '✕')), ...kids.flat().filter(Boolean));
    if (!dialog.open) dialog.showModal();
  }

  /* ---------- Opening it ---------- */

  async function open(code) {
    const atTable = !code && here.on;
    code ??= atTable ? here.code : known()[0]?.code;
    if (!code && !atTable) return empty();
    fill('Trophy cabinet', h('p', { className: 'soft' }, 'Unlocking the cabinet…'));
    const res = await (atTable ? ask('cabinet:see') : ask('cabinet:open', { code }));
    if (!dialog.open) return;
    if (res.error) return fill('Trophy cabinet', h('p', { className: 'error', role: 'alert' }, res.error), h('button', { className: 'main', onclick: () => open(atTable ? undefined : code) }, 'Try again'), atTable ? null : others(code));
    if (res.code) remember(res.code, res.cabinet.name);
    shelves(res.cabinet, code, atTable);
  }
  const codeForm = () => {
    const input = h('input', { placeholder: 'Cabinet link or code', autocomplete: 'off', maxLength: 200 });
    input.setAttribute('aria-label', 'Cabinet link or code');
    return h('form', { onsubmit: (e) => (e.preventDefault(), input.value.trim() && open(input.value.trim())) }, h('div', { className: 'row' }, input, h('button', {}, 'Open')));
  };
  const empty = () => fill('Trophy cabinet',
    h('p', {}, 'A trophy cabinet remembers everybody between evenings: who wins, the biggest bets, the worst luck, and which racer each of you always backs.'),
    h('p', {}, 'This device has none yet. Start a table and make one in the lobby. Everybody who plays there gets it too.'),
    h('h3', {}, 'Already have one?'), codeForm());
  const others = (code) => {
    const rest = known().filter((c) => c.code !== code);
    return h('details', {}, h('summary', {}, 'Another cabinet'), rest.length ? h('div', { className: 'chips' }, rest.map((c) => h('button', { onclick: () => open(c.code) }, c.name))) : null, codeForm(),
      known().some((c) => c.code === code) ? h('button', { onclick: () => confirm('Forget this cabinet on this device? The cabinet itself stays, but you need its link to open it here again.') && (forget(code), empty()) }, 'Forget this one on this device') : null);
  };

  /* ---------- The shelves ---------- */

  const holders = ({ names }) => (names.length > 3 ? `${names.length} people share it` : list(names));
  const plaque = ([icon, title, text], x) => h('li', {}, h('i', {}, icon), h('span', {}, h('small', {}, title), h('b', {}, holders(x)), h('small', {}, text(x), x.at ? `, ${day(x.at)}` : '')));
  const shelf = (title, words, all) => (all.length ? [h('h3', {}, title), h('ul', { className: 'shelf' }, all.filter((x) => words[x.id]).map((x) => plaque(words[x.id], x)))] : null);
  const fact = (label, ...text) => h('p', {}, h('small', {}, label), h('span', {}, ...text));

  function person(p) {
    const { fav, best } = p;
    return h('li', { className: 'person', css: { '--c': CAST[fav?.who]?.color ?? '#2f5d5a' } },
      h('div', { className: 'head' }, fav ? h('img', { src: faces[fav.who], alt: '' }) : h('i', {}, '🍽️'), h('span', {}, h('b', {}, p.name), h('small', {}, `${plural(p.wins, 'win')} in ${plural(p.games, 'evening')}`)), h('span', { className: 'coins' }, p.coins)),
      fact('Backs most', fav ? `${CAST[fav.who]?.name}: ${plural(fav.times, 'bet')}, ${fav.paid ? `${fav.paid} paid off, ${plural(fav.coins, 'coin')}` : 'never paid off'}` : 'nobody yet'),
      fact('Biggest win', best ? `+${best.paid} on ${betName(best.what)}${best.risky ? ' (risky)' : ''}, ${day(best.at)}` : 'still waiting'),
      fact('Worst luck', p.duds ? `${plural(p.duds, 'bet')} in a row without a coin${p.duds > 1 ? `, ${day(p.dudsAt)}` : ''}` : 'none at all'),
      p.drought > 1 ? fact('Last win', p.wins ? `${p.drought} evenings ago` : `none yet in ${p.drought} evenings`) : null);
  }

  function shelves(c, code, atTable) {
    const evenings = c.evenings.map((e) => h('tr', {}, h('td', {}, day(e.at)), h('td', {}, e.winners.length ? h('b', {}, `🏆 ${list(e.winners)}`) : '🤖 A bot won', e.others.length ? h('small', {}, `with ${list(e.others)}`) : null), h('td', {}, e.coins === null ? '' : h('span', { className: 'coins' }, e.coins))));
    fill(c.name,
      c.games ? h('p', { className: 'soft' }, `${plural(c.games, 'evening')}, ${c.people.length === 1 ? '1 person' : `${c.people.length} people`}. An evening is one game of three races.`) : h('p', {}, 'Still empty. Finish a game and the first trophies go in here.'),
      shelf('Records', RECORDS, c.records), shelf('Trophies', TROPHIES, c.trophies),
      c.people.length ? [h('h3', {}, 'The family'), h('p', { className: 'soft' }, 'The coins are everything their bets ever paid.'), h('ul', { className: 'family' }, c.people.map(person))] : null,
      evenings.length ? [h('h3', {}, 'Latest evenings'), h('table', {}, h('tbody', {}, evenings))] : null,
      atTable && table()?.host && ['lobby', 'final'].includes(table().phase) && c.people.length ? tidy(c) : null,
      code ? share(code) : null, atTable ? null : others(code));
  }

  function share(code) {
    const link = `${location.origin}/#cabinet=${code}`;
    const button = h('button', { onclick: async () => {
      try {
        await navigator.clipboard.writeText(link);
        button.textContent = 'Copied. Keep it in the family!';
      } catch {
        button.replaceWith(h('p', { className: 'link' }, link));
      }
    } }, 'Copy the link to this cabinet');
    return h('div', { className: 'share' }, button, h('p', { className: 'soft' }, 'Whoever has this link can see the cabinet and play for it. Keep a copy: without it nobody can open the cabinet on a new device.'));
  }

  // For the host: a typo made somebody twice.
  function tidy(c) {
    const pick = (label, first) => {
      const el = h('select', {}, h('option', { value: '' }, first), c.people.map((p) => h('option', { value: p.id }, p.name)));
      el.setAttribute('aria-label', label);
      return el;
    };
    const [who, whom, into] = [pick('Who to rename', 'Who?'), pick('Who was a mistake', 'Who?'), pick('Who they really are', 'Is really…')];
    const name = h('input', { maxLength: 16, placeholder: 'New name', autocomplete: 'off' });
    name.setAttribute('aria-label', 'New name');
    const error = h('p', { className: 'error', role: 'alert' });
    const fix = async (data) => {
      if (busy) return;
      busy = true;
      const res = await ask('cabinet:fix', data);
      busy = false;
      if (res.error) return (error.textContent = res.error);
      if (dialog.open) shelves(res.cabinet, here.code, true);
    };
    const nameOf = (el) => c.people.find((p) => p.id === Number(el.value))?.name;
    return h('details', { className: 'tidy' }, h('summary', {}, 'Fix a name'),
      h('form', { onsubmit: (e) => (e.preventDefault(), who.value && fix({ person: Number(who.value), name: name.value })) }, h('b', {}, 'Rename somebody'), h('div', { className: 'row' }, who, name, h('button', {}, 'Rename'))),
      c.people.length > 1 ? h('form', { onsubmit: (e) => {
        e.preventDefault();
        if (whom.value && into.value && confirm(`Give everything ${nameOf(whom)} did to ${nameOf(into)}? This cannot be undone.`)) fix({ person: Number(whom.value), into: Number(into.value) });
      } }, h('b', {}, 'Two entries, one person'), h('div', { className: 'row' }, whom, into, h('button', {}, 'Merge'))) : null, error);
  }

  /* ---------- At the table ---------- */

  async function use(data) {
    if (busy) return;
    busy = true;
    problem = '';
    redraw();
    const res = await ask('cabinet:use', data);
    busy = false;
    if (res.error) problem = res.error;
    else remember(res.code, res.name);
    redraw();
  }
  socket.on('cabinet', (next) => {
    here = next;
    if (here.on) problem = '';
    if (here.code) remember(here.code, here.name);
    redraw();
    if (table()?.phase === 'final' && here.news?.length && cheered !== JSON.stringify(here.news)) cheer(here.news);
  });
  function cheer(news) {
    cheered = JSON.stringify(news);
    // The winner has the first word.
    setTimeout(() => {
      if (table()?.phase !== 'final') return;
      const [title, text] = headline(news[0]);
      play('coin');
      flash('title', 3200, 'long cabinet-news', h('b', {}, news[0].kind === 'own' ? 'FOR THE CABINET!' : news[0].kind === 'trophy' ? 'NEW TROPHY!' : 'NEW RECORD!'), h('span', {}, `${title}: ${text}`));
    }, 2600);
  }
  function headline(n) {
    if (n.kind === 'own') return { new: [list(n.names), 'welcome to the cabinet!'], firstwin: [list(n.names), 'first evening ever won!'], ownbet: [list(n.names), `own best bet, +${n.value} (was +${n.was})`] }[n.id];
    const [, title, text] = (n.kind === 'record' ? RECORDS : TROPHIES)[n.id];
    return [title, `${holders(n)}, ${text(n)}`];
  }
  const newsRow = (n) => {
    const [title, text] = headline(n);
    const icon = n.kind === 'own' ? { new: '👋', firstwin: '🎉', ownbet: '⭐' }[n.id] : (n.kind === 'record' ? RECORDS : TROPHIES)[n.id][0];
    const old = n.kind === 'record' && n.was !== null ? `The record was ${n.was}.` : n.kind === 'trophy' && n.from.length ? `Taken from ${list(n.from)}.` : '';
    return h('li', {}, h('i', {}, icon), h('span', {}, h('b', {}, title), h('small', {}, text, old && `. ${old}`)));
  };

  return {
    // At the start and after every lost connection.
    async arrive() {
      here = { on: false };
      ready = Boolean((await ask('cabinet:ready')).ready);
      const code = location.hash.match(/^#cabinet=(.+)/)?.[1];
      if (code) {
        history.replaceState(null, '', location.pathname); // so that the link does not stay on the screen
        ready ? open(code) : fill('Trophy cabinet', h('p', {}, 'The trophy cabinet is not set up on this server yet, so nothing is being saved.'));
      }
      document.querySelectorAll('.cabinet-door').forEach((el) => el.replaceChildren(...door()));
      if (table()) redraw();
    },
    left: () => (here = { on: false }),
    // Whoever starts a table brings the cabinet of last time along. At a TV that is the first person to sit down.
    started: () => (started = true),
    homeButton: () => h('div', { className: 'cabinet-door' }, door()),
    lobby() {
      if (started && ready) {
        started = false;
        const [last] = known();
        if (table().host && last && !here.on) setTimeout(() => use({ code: last.code }));
      }
      if (!ready || (!here.on && !table().host)) return null;
      const oops = problem ? h('p', { className: 'error', role: 'alert' }, problem) : null;
      if (busy) return h('div', { className: 'cabinet-card' }, h('b', {}, '🏆 Trophy cabinet'), h('p', { className: 'soft' }, 'Unlocking the cabinet…'));
      if (!here.on) {
        return h('div', { className: 'cabinet-card' }, h('b', {}, '🏆 Trophy cabinet'), h('p', { className: 'soft' }, 'Remembers wins, records and bad luck from one evening to the next.'), oops,
          known().length ? h('div', { className: 'chips' }, known().map((c) => h('button', { onclick: () => use({ code: c.code }) }, `Play for ${c.name}`))) : null,
          h('form', { onsubmit: (e) => (e.preventDefault(), use({ create: true, name: newName.value })) }, h('div', { className: 'row' }, newName, h('button', {}, 'Make a new one'))));
      }
      return h('div', { className: `cabinet-card on ${!here.known && here.others?.length ? 'asks' : ''}` },
        h('div', { className: 'row' }, h('span', { className: 'grow' }, h('small', {}, 'This game counts for'), h('b', {}, `🏆 ${here.name}`)), h('button', { onclick: () => open() }, 'Trophy cabinet')),
        here.known ? null : h('p', {}, h('b', {}, here.as), ' is new in this cabinet.', here.others?.length ? ' Or are you one of these?' : ''),
        !here.known && here.others?.length ? h('div', { className: 'chips' }, here.others.map((p) => h('button', { onclick: async () => {
          const res = await ask('cabinet:me', { person: p.id });
          if (res.name) localStorage.setItem('name', res.name);
          problem = res.error ?? '';
          redraw();
        } }, p.name))) : null,
        oops, saving() && here.save !== 'saved' ? saving() : null,
        table().host ? h('button', { className: 'quiet', onclick: async () => {
          problem = (await ask('cabinet:off')).error ?? '';
          redraw();
        } }, 'Play without the cabinet') : null);
    },
    // The TV has room for the headlines, and nobody near enough to press a button.
    tv(most = 3) {
      if (!here.on) return null;
      return h('div', { className: 'cabinet-card on' }, h('b', {}, `🏆 ${here.name}`), saving(), here.news?.length && table()?.phase === 'final' ? h('ul', { className: 'news' }, here.news.slice(0, most).map(newsRow)) : null);
    },
    final() {
      if (!here.on) return null;
      return h('div', { className: 'cabinet-card on' }, h('div', { className: 'row' }, h('b', { className: 'grow' }, here.news?.length ? '🏆 New in the trophy cabinet' : `🏆 ${here.name}`), h('button', { onclick: () => open() }, 'Trophy cabinet')),
        saving(), here.news?.length ? h('ul', { className: 'news' }, here.news.map(newsRow)) : null);
    },
  };

  function saving() {
    const text = { saving: 'Writing this evening down…', trying: 'The cabinet does not answer. Still trying to save this evening…', failed: 'Sorry, this evening could not be saved in the cabinet.', saved: here.news?.length ? '' : 'Saved. No new records this time.' }[here.save];
    return text ? h('p', { className: here.save === 'failed' ? 'error' : 'soft', role: 'status' }, text) : null;
  }
  function door() {
    if (!ready) return [];
    const [last] = known();
    return [h('button', { onclick: () => open() }, last ? `🏆 Trophy cabinet: ${last.name}` : '🏆 Trophy cabinet')];
  }
}
