// The trophy cabinet: what is remembered about a family, and everything that can be worked out from it.
// Only plain data in and out, so it is easy to test. Saving is in store.js, tables and players in cabinet-desk.js.
//
// A cabinet keeps every game with every bet, and all statistics are counted again from those. That is a few hundred
// bytes a game, makes merging two people exact, and lets new trophies look back at old evenings.
// Racers are kept as their number in CAST (public/shared.js), so never reorder that list, only add to it.
import { randomInt } from 'node:crypto';

export const MAX_PEOPLE = 60;
export const MAX_GAMES = 3000;
const NAME = 16; // as long as a name at the table
const RECENT = 12; // evenings shown

// A mistake to tell the player about, as opposed to something that broke.
export class Refused extends Error {}

const letters = 'BCDFGHJKLMNPQRSTVWXZ'; // no vowels, so no accidental words
export const newCabinetCode = () => Array.from({ length: 20 }, () => letters[randomInt(letters.length)]).join(''); // 86 bits: nobody guesses this
export function cleanCode(text) {
  const code = typeof text === 'string' ? text.slice(0, 200).replace(/^.*#cabinet=/, '').toUpperCase().replace(/[^A-Z]/g, '') : '';
  return code.length === 20 && [...code].every((c) => letters.includes(c)) ? code : null;
}
export const cleanText = (text, max = NAME) => (typeof text === 'string' ? [...text.slice(0, 400).replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim() : '');
export const newCabinet = (name) => ({ v: 1, name: cleanText(name, 24) || 'Our trophy cabinet', people: [], games: [], next: 1 });

/* ---------- Who is who ---------- */

// The same name in capitals, with extra spaces or with invisible characters is the same person.
const keyOf = (name) => name.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
export const findPerson = (doc, name) => doc.people.find((p) => keyOf(p.name) === keyOf(name)) ?? doc.people.find((p) => p.aka.some((a) => keyOf(a) === keyOf(name)));

// Which person everybody at a table is. Two with the same name become Robin and Robin 2.
export function whoIsWho(doc, names) {
  const taken = new Set();
  return names.map((name) => {
    for (let n = 1; ; n++) {
      const called = n === 1 ? cleanText(name) : `${cleanText(name, NAME - 3)} ${n}`;
      const person = findPerson(doc, called);
      const id = person?.id ?? keyOf(called);
      if (taken.has(id)) continue;
      taken.add(id);
      return { person: person ?? null, name: person?.name ?? called };
    }
  });
}

function personIn(doc, id) {
  const p = doc.people.find((q) => q.id === id);
  if (!p) throw new Refused('That person is not in the cabinet any more.');
  return p;
}
export function rename(doc, id, name) {
  const p = personIn(doc, id);
  name = cleanText(name);
  if (!name) throw new Refused('Type a name first.');
  const other = findPerson(doc, name);
  if (other && other !== p) throw new Refused(`${other.name} is already in the cabinet. Merge them instead.`);
  if (keyOf(p.name) !== keyOf(name)) p.aka = [...p.aka.filter((a) => keyOf(a) !== keyOf(name)), p.name].slice(-10); // the old spelling keeps working
  p.name = name;
}
// Everything `id` ever did now belongs to `into`.
export function merge(doc, id, into) {
  const [from, to] = [personIn(doc, id), personIn(doc, into)];
  if (from === to) throw new Refused('Choose two different people.');
  if (doc.games.some((g) => [id, into].every((x) => g.seats.some((s) => s.p === x)))) throw new Refused(`${from.name} and ${to.name} have played at the same table, so they are two people.`);
  for (const g of doc.games) for (const s of g.seats) if (s.p === id) s.p = into;
  to.aka = [...to.aka, from.name, ...from.aka].slice(-10);
  doc.people = doc.people.filter((p) => p !== from);
}

/* ---------- Writing an evening down ---------- */

// What has to be remembered of a finished game. Taken from the server's own state, bots left out.
export function snapshot(game, id, at = Date.now()) {
  const coins = game.players.map((p) => p.coins);
  return {
    id, at, bot: !game.players.some((p) => !p.bot && p.coins === Math.max(...coins)), // a bot won it alone
    seats: game.players.filter((p) => !p.bot).map((p) => ({
      name: p.name, coins: p.coins, place: 1 + coins.filter((c) => c > p.coins).length, last: p.coins === Math.min(...coins) && p.coins < Math.max(...coins),
      bets: p.bets.map((b) => [b.side ? `${b.side}-${b.yes ? 'yes' : 'no'}` : b.who, b.paid, b.risky ? 1 : 0]),
    })),
  };
}

// True if it was added, false if this game was already in there: a save may have worked even though the answer got lost.
export function addGame(doc, { seats, ...game }) {
  if (doc.games.some((g) => g.id === game.id)) return false;
  if (doc.games.length >= MAX_GAMES) throw new Refused('This cabinet is full. Start a new one.');
  const who = whoIsWho(doc, seats.map((s) => s.name));
  if (doc.people.length + who.filter((w) => !w.person).length > MAX_PEOPLE) throw new Refused('There are too many people in this cabinet.');
  doc.games.push({ ...game, seats: seats.map(({ name, ...s }, i) => {
    let { person } = who[i];
    if (!person) doc.people.push(person = { id: doc.next++, name: who[i].name, aka: [] });
    return { p: person.id, ...s };
  }) });
  return true;
}

/* ---------- What it all adds up to ---------- */

const isSide = (what) => typeof what === 'string';
const blank = (p) => ({ id: p.id, name: p.name, games: 0, wins: 0, seconds: 0, lasts: 0, coins: 0, best: null, top: null, duds: 0, dudsAt: null, dudRun: 0, winRun: 0, winRunBest: 0, winRunAt: null, drought: 0, bets: 0, risky: 0, chaos: 0, racers: new Map(), seen: 0 });

function count(doc, games) {
  const people = new Map(doc.people.map((p) => [p.id, blank(p)]));
  for (const g of games) for (const s of g.seats) {
    const p = people.get(s.p);
    p.games++;
    p.seen = g.at;
    const won = s.place === 1;
    if (won) p.wins++;
    if (s.place === 2) p.seconds++;
    if (s.last) p.lasts++;
    p.winRun = won ? p.winRun + 1 : 0;
    p.drought = won ? 0 : p.drought + 1;
    if (p.winRun > p.winRunBest) Object.assign(p, { winRunBest: p.winRun, winRunAt: g.at });
    if (s.coins > (p.top?.coins ?? -1)) p.top = { coins: s.coins, at: g.at };
    for (const [what, paid, risky] of s.bets) {
      p.bets++;
      p.risky += risky;
      p.coins += Math.max(paid, 0);
      if (paid > (p.best?.paid ?? 0)) p.best = { paid, what, risky, at: g.at };
      // Bad luck is a run of bets that did not bring in a single coin. It carries on from one evening to the next,
      // and unlike a total it does not grow just by turning up often.
      p.dudRun = paid > 0 ? 0 : p.dudRun + 1;
      if (p.dudRun > p.duds) Object.assign(p, { duds: p.dudRun, dudsAt: g.at });
      if (isSide(what)) p.chaos += Math.max(paid, 0);
      else {
        const r = p.racers.get(what) ?? { who: what, times: 0, paid: 0, coins: 0 };
        r.times++;
        r.paid += paid > 0;
        r.coins += Math.max(paid, 0);
        p.racers.set(what, r);
      }
    }
  }
  for (const p of people.values()) p.fav = [...p.racers.values()].sort((a, b) => b.times - a.times || b.coins - a.coins || a.who - b.who)[0] ?? null;
  return [...people.values()];
}

// Each says what counts; from `min` on it is worth a plaque. The words are in public/cabinet.js.
const RECORDS = {
  evening: { min: 1, of: (p) => p.top?.coins, at: (p) => p.top.at },
  bet: { min: 1, of: (p) => p.best?.paid, at: (p) => p.best.at, more: (p) => ({ what: p.best.what, risky: p.best.risky }) },
  streak: { min: 2, of: (p) => p.winRunBest, at: (p) => p.winRunAt },
  duds: { min: 3, of: (p) => p.duds, at: (p) => p.dudsAt },
};
const TROPHIES = {
  champion: { min: 1, of: (p) => p.wins },
  second: { min: 2, of: (p) => p.seconds },
  spoon: { min: 2, of: (p) => p.lasts },
  drought: { min: 3, of: (p) => p.drought },
  risky: { min: 51, of: (p) => (p.bets >= 12 ? Math.round((100 * p.risky) / p.bets) : 0) },
  safe: { min: 51, of: (p) => (p.bets >= 12 ? Math.round((100 * (p.bets - p.risky)) / p.bets) : 0) },
  loyal: { min: 4, of: (p) => p.fav?.times, more: (p) => ({ what: p.fav.who }) },
  chaos: { min: 1, of: (p) => p.chaos },
};
function award(defs, people) {
  return Object.entries(defs).flatMap(([id, { min, of, at, more }]) => {
    const value = Math.max(...people.map((p) => of(p) ?? 0), 0);
    if (value < min) return [];
    const holders = people.filter((p) => of(p) === value);
    return [{ id, value, who: holders.map((p) => p.id), names: holders.map((p) => p.name), ...(at && { at: Math.min(...holders.map(at)) }), ...(holders.length === 1 && more?.(holders[0])) }];
  });
}

function tally(doc, games = doc.games) {
  const people = count(doc, games);
  return { people, records: award(RECORDS, people), trophies: award(TROPHIES, people) };
}

// Everything the page shows.
export function summary(doc) {
  const { people, records, trophies } = tally(doc);
  const nameOf = new Map(doc.people.map((p) => [p.id, p.name]));
  return {
    name: doc.name, games: doc.games.length, records, trophies,
    people: people.sort((a, b) => b.wins - a.wins || b.coins - a.coins || a.id - b.id)
      .map(({ id, name, games, wins, coins, best, duds, dudsAt, drought, fav, top, seen }) => ({ id, name, games, wins, coins, best, duds, dudsAt, drought, fav, top, seen })),
    evenings: doc.games.slice(-RECENT).reverse().map((g) => {
      const won = g.seats.filter((s) => s.place === 1);
      return { at: g.at, winners: won.map((s) => nameOf.get(s.p)), coins: won[0]?.coins ?? null, others: g.seats.filter((s) => s.place !== 1).map((s) => nameOf.get(s.p)) };
    }),
  };
}

// What one game changed, most important first.
export function news(doc, gameId) {
  const n = doc.games.findIndex((g) => g.id === gameId);
  if (n < 0) return [];
  const before = tally(doc, doc.games.slice(0, n));
  const after = tally(doc, doc.games.slice(0, n + 1));
  const list = [];
  for (const r of after.records) {
    const old = before.records.find((o) => o.id === r.id);
    if (r.value > (old?.value ?? 0)) list.push({ kind: 'record', ...r, was: old?.value ?? null });
  }
  for (const t of after.trophies) {
    const old = before.trophies.find((o) => o.id === t.id);
    if (t.who.some((id) => !old?.who.includes(id))) list.push({ kind: 'trophy', ...t, from: old?.names.filter((name) => !t.names.includes(name)) ?? [] });
  }
  for (const s of doc.games[n].seats) {
    const [was, now] = [before, after].map((x) => x.people.find((p) => p.id === s.p));
    const about = { kind: 'own', names: [now.name] };
    if (n && !was.games) list.push({ ...about, id: 'new' });
    if (was.games && now.wins === 1 && !was.wins) list.push({ ...about, id: 'firstwin' });
    if (was.best && now.best.paid > was.best.paid && !list.some((x) => x.id === 'bet' && x.who?.includes(s.p))) list.push({ ...about, id: 'ownbet', value: now.best.paid, was: was.best.paid });
  }
  return list.slice(0, 8);
}
