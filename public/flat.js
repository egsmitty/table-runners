// The race for a phone at a table with a TV: the same story as scene.js tells, without a picture.
// It keeps just behind the TV, and says how something ended only after the TV has shown it.
import { applyEvent, revealTime, SHOW } from './shared.js';

const LAG = 300; // less than the rest between two cards, so it never adds up

export function createFlat(hooks, pace = 1) {
  let raceNo = 0;
  let seq = -1;
  let latest = -1;
  let queue = [];
  let working = null;
  let board = [];
  const until = (time) => new Promise((done) => setTimeout(done, Math.max(0, time - Date.now())));

  async function perform(race) {
    let clock = Date.now();
    const pass = (ms) => until((clock += ms * pace));
    const tell = (ev) => {
      hooks.event(ev, race, board);
      applyEvent(board, ev);
      hooks.board(board);
    };
    const events = [...race.events];
    await pass(LAG);
    if (events[0]?.e === 'rush') { // the reshuffle comes before the card
      hooks.card(null, race, board);
      await pass(SHOW.rush);
      tell(events.shift());
    }
    hooks.card(race.card, race, board);
    await pass(revealTime(race.card));
    for (const ev of events) {
      await pass(SHOW[ev.e] ?? 0);
      tell(ev);
    }
  }
  async function work() {
    while (queue.length) {
      const next = queue.shift();
      // Missed something, or only just here: say nothing until the TV is done with this card.
      if (next.seq !== seq + 1 || queue.length > 1) await until(next.due);
      else await perform(next);
      board = structuredClone(next.racers);
      seq = next.seq;
      hooks.done(next);
    }
    working = null;
  }

  const nothing = () => {};
  return {
    flat: true,
    seat: nothing, setMode: nothing, setTheme: nothing, intro: nothing, focus: nothing, reset: nothing, party: nothing, showcase: nothing, zoom: nothing,
    canReplay: false,
    get busy() {
      return Boolean(working);
    },
    // `race.show` is how many milliseconds the TV still needs. Resolves when it has been told.
    async sync(number, race) {
      const next = { ...race, due: Date.now() + (race.show ?? 0) + LAG * pace };
      if (number !== raceNo || race.seq < seq) {
        queue = [];
        if (working) await working;
        raceNo = number;
        latest = race.seq;
        seq = race.seq ? -2 : 0; // halfway through a race there is something to wait for
        if (race.seq) queue.push(next);
        else {
          board = structuredClone(race.racers);
          hooks.done(race);
        }
      } else if (race.seq > latest) {
        queue.push(next);
        latest = race.seq;
      }
      if (queue.length) working ??= work();
      if (working) await working;
    },
  };
}
