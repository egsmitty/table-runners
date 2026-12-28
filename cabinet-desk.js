// Between the tables and the trophy cabinets: who may see one, and writing a game down once it is over.
// Nothing here may ever hold up or break a game, so everything that touches the store happens on the side.
import { randomBytes } from 'node:crypto';
import { addGame, cleanCode, merge, newCabinet, newCabinetCode, news, Refused, rename, snapshot, summary, whoIsWho } from './cabinet.js';
import { safeText } from './store.js';

const RETRY = (process.env.CABINET_RETRY ?? '1000,5000,20000,60000').split(',').map(Number); // waits between tries
const MAX_ASKS = 200; // questions to the store for one connection, so that nobody can use up the free allowance alone
const MAX_NEW = 20; // new cabinets an hour, for everybody together
const HOUR = 60 * 60 * 1000;

export function createDesk({ store, people, seatOf, send }) {
  let made = [];

  // Read, change, save, and start over if somebody else saved in between.
  async function change(code, fn) {
    for (let i = 0; i < 6; i++) {
      const got = await store.get(code);
      if (!got) throw new Refused('That trophy cabinet does not exist.');
      if (fn(got.data) === false || (await store.put(code, got.data, got.rev))) return got.data;
    }
    throw new Error('The cabinet kept changing.');
  }

  // Tell everybody at the table what they should know about the cabinet, but only when it is news to them.
  function tell(room) {
    const { cabinet, game } = room;
    // A TV shows which cabinet it is and what is new in it, but never the code.
    if (room.tv) told(room, 'tv', cabinet ? { on: true, name: cabinet.doc.name, save: cabinet.save, news: cabinet.news } : { on: false });
    const lobby = game.phase === 'lobby';
    const seats = people(room);
    const who = cabinet && lobby ? whoIsWho(cabinet.doc, seats.map((p) => p.name)) : [];
    const here = new Set(who.map((w) => w.person?.id));
    seats.forEach((p, i) => {
      const about = !cabinet ? { on: false } : {
        on: true, name: cabinet.doc.name, games: cabinet.doc.games.length, save: cabinet.save, news: cabinet.news,
        ...(lobby && { as: who[i].name, known: Boolean(who[i].person), others: cabinet.doc.people.filter((q) => !here.has(q.id)).map(({ id, name }) => ({ id, name })) }),
        // The code opens the cabinet for good, so it is for the people the host starts a game with, not for whoever finds the lobby.
        ...((!lobby || p.id === room.host || cabinet.trusted.has(p.id)) && { code: cabinet.code }),
      };
      told(room, p.id, about);
    });
  }
  function told(room, id, about) {
    const text = JSON.stringify(about);
    room.told ??= new Map();
    if (room.told.get(id) === text || (!about.on && !room.told.has(id))) return; // no cabinet: not a word
    room.told.set(id, text);
    send(room, id, 'cabinet', about);
  }

  // Write a finished game down. `cabinet` is kept, so it works out even if the table moves on or closes meanwhile.
  async function save(room, cabinet, done) {
    for (let i = 0; ; i++) {
      try {
        cabinet.doc = await change(cabinet.code, (doc) => addGame(doc, structuredClone(done)));
        if (cabinet.last === done.id) Object.assign(cabinet, { save: 'saved', news: news(cabinet.doc, done.id) });
        return tell(room);
      } catch (err) {
        console.warn(`Trophy cabinet: could not save a game (try ${i + 1}): ${safeText(err)}`);
        const over = err instanceof Refused || i >= RETRY.length;
        if (cabinet.last === done.id) {
          cabinet.save = over ? 'failed' : 'trying';
          tell(room);
        }
        if (over) return;
        await new Promise((r) => setTimeout(r, RETRY[i]));
      }
    }
  }

  return {
    // Called after every change at a table.
    watch(room) {
      try {
        const { game, cabinet } = room;
        if (game.phase === 'lobby') room.gameId = null;
        else if (!room.gameId) {
          room.gameId = randomBytes(9).toString('hex');
          if (cabinet) cabinet.save = cabinet.news = undefined; // that was last time
        }
        if (cabinet && game.phase !== 'lobby') for (const p of people(room)) cabinet.trusted.add(p.id);
        if (cabinet && game.phase === 'final' && cabinet.last !== room.gameId) {
          Object.assign(cabinet, { last: room.gameId, save: 'saving', news: undefined });
          save(room, cabinet, snapshot(game, room.gameId));
        }
        tell(room);
      } catch (err) {
        console.error('Trophy cabinet:', safeText(err));
      }
    },
    forget: (room, id) => room.told?.delete(id),

    // What a page can ask for.
    serve({ on, inRoom, where, update }) {
      let asks = 0;
      // Answers later, and always answers.
      const later = (fn) => async (data, reply, seat) => {
        try {
          if (!store) throw new Refused('The trophy cabinet is not set up on this server yet, so nothing is being saved.');
          await fn(data, reply, seat);
        } catch (err) {
          if (!(err instanceof Refused)) console.warn(`Trophy cabinet: ${safeText(err)}`);
          reply({ error: err instanceof Refused ? err.message : 'The trophy cabinet cannot be reached right now. Try again in a minute.' });
        }
      };
      const counted = () => {
        if (++asks > MAX_ASKS) throw new Refused('That is enough for now. Refresh the page.');
      };
      const hosting = (room, me) => {
        if (room.host !== me) throw new Refused('Only the host of the table can do that.');
      };

      on('cabinet:ready', (_data, reply) => reply({ ready: Boolean(store) }));
      on('cabinet:open', later(async ({ code }, reply) => {
        counted();
        code = cleanCode(code);
        const got = code && (await store.get(code));
        if (!got) throw new Refused('No trophy cabinet has that code.');
        reply({ code, cabinet: summary(got.data) });
      }));
      // The cabinet of the table you are sitting at.
      inRoom('cabinet:see', later((_data, reply) => {
        const { room } = where();
        if (!room.cabinet) throw new Refused('This table has no trophy cabinet.');
        reply({ cabinet: summary(room.cabinet.doc) });
      }));
      inRoom('cabinet:use', later(async ({ code, create, name }, reply) => {
        const { room, me } = where();
        hosting(room, me);
        if (room.game.phase !== 'lobby') throw new Refused('Choose a cabinet before the first race.');
        counted();
        let doc;
        if (create) {
          made = made.filter((t) => Date.now() - t < HOUR);
          if (made.length >= MAX_NEW) throw new Refused('Too many new cabinets right now. Try again in an hour.');
          made.push(Date.now());
          code = newCabinetCode();
          doc = newCabinet(name);
          if (!(await store.put(code, doc, 0))) throw new Error('A new cabinet was not saved.');
        } else {
          code = cleanCode(code);
          doc = code && (await store.get(code))?.data;
          if (!doc) throw new Refused('No trophy cabinet has that code.');
        }
        // The database may have had to wake up. If they have started meanwhile, this game still counts.
        hosting(room, me);
        if (room.game.phase === 'final') throw new Refused('That took too long. This game was not saved.');
        room.cabinet = { code, doc, trusted: new Set() };
        reply({ code, name: doc.name });
        update(room);
      }));
      inRoom('cabinet:off', later((_data, reply) => {
        const { room, me } = where();
        hosting(room, me);
        if (room.game.phase !== 'lobby') throw new Refused('Not during a game.');
        room.cabinet = null;
        reply({ ok: true });
        update(room);
      }));
      // "That is me": take the name of somebody who is already in the cabinet.
      inRoom('cabinet:me', later(({ person }, reply) => {
        const { room, me } = where();
        const known = room.cabinet?.doc.people.find((p) => p.id === person);
        if (!known || room.game.phase !== 'lobby') throw new Refused('Choose who you are before the first race.');
        const others = people(room).filter((p) => p.id !== me);
        if (whoIsWho(room.cabinet.doc, others.map((p) => p.name)).some((w) => w.person === known)) throw new Refused(`Somebody else is ${known.name} already.`);
        room.game.players[seatOf(room, me)].name = known.name;
        reply({ name: known.name });
        update(room);
      }));
      inRoom('cabinet:fix', later(async ({ person, name, into }, reply) => {
        const { room, me } = where();
        hosting(room, me);
        const { cabinet } = room;
        if (!cabinet || !['lobby', 'final'].includes(room.game.phase)) throw new Refused('Wait until the game is over.');
        counted();
        cabinet.doc = await change(cabinet.code, (doc) => (into === undefined ? rename(doc, person, name) : merge(doc, person, into)));
        reply({ cabinet: summary(cabinet.doc) });
        tell(room);
      }));
    },
  };
}
