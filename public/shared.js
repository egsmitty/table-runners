// Used by both the server and the page, so the clock and the show always agree.
export const LANES = 6;
export const LENGTH = 11; // reach this row and you are over the finish line
export const BACK = 2; // squares behind the start, so that one bad card at the start is not the end
export const RUNNERS = 4; // dealt at random from the cast, for a whole game
export const MULT = [1, 1, 2]; // what each race pays
export const CAST = [
  ['Dame Dribble', 'Dribble', '#2f78c9', 'Full of tea and opinions'],
  ['Prickly Keith', 'Keith', '#46a34a', 'Hugs at your own risk'],
  ['Popsworth', 'Popsworth', '#ec4f93', 'Two slots, no brakes'],
  ['Admiral Squeak', 'Squeak', '#f5a70f', 'Commands a very small bath'],
  ['Gumdrop Gus', 'Gus', '#d9302c', 'Two pence a go, no refunds'],
  ['Curdle Carl', 'Carl', '#3fa3da', 'Best before last Tuesday'],
  ['Count Aubergine', 'Aubergine', '#7440b0', 'Purple, posh, slightly bruised'],
  ['Tick-Tock Tess', 'Tess', '#14928a', 'Never late, always loud'],
  ['Ginger Bert', 'Bert', '#9c5a26', 'Run, run, as fast as you can'],
  ['Enzo Espresso', 'Enzo', '#56617a', 'Has not slept since March'],
  ['Ava Cado', 'Ava', '#86a51e', 'Ripe for eleven minutes'],
  ['Gourdon', 'Gourdon', '#f0641e', 'Big, round, hollow inside'],
].map(([name, short, color, about]) => ({ name, short, color, about }));

// How long each thing takes on screen, in milliseconds. First everyone gets to read the card.
export const REVEAL = 1500;
export const STUNT = 2000; // a gadget or a thump: who did it, and to whom
const REST = 350;
export const SHOW = {
  move: 300, shove: 300, trample: 1200, kick: 1100, roll: 1500, recover: 1300, fall: 3200, finish: 1900, topple: 1200, turn: 1100, slip: 700, dud: 900, stuck: 1100, nap: 1500, wake: 1000, wave: 1700,
  bell: 900, gravy: 320, tilt: 950, slide: 0, cat: 1700, rush: 2300,
  cork: 1700, sneeze: 1500, swap: 1900, honey: 1200, wrap: 1200, popped: 1100, horn: 900, baguette: 2300, encore: 1500, lazy: 1500, yank: 1700, fizzle: 1100, spared: 1100, end: 2600,
};
export const revealTime = (card) => (card?.stunt ? STUNT : REVEAL);
export const showTime = ({ events, card }) => events.reduce((ms, { e }) => ms + (SHOW[e] ?? 0), revealTime(card)) + REST;

// Before a race: the title, everybody's entrance (first race only), and 3, 2, 1.
export const TITLE = [3300, 4000, 4000];
export const ENTRANCE = 3100;
export const introTime = (raceNo) => TITLE[raceNo - 1] + (raceNo === 1 ? RUNNERS * ENTRANCE : 0) + 2800;

// Best to worst: finishers, then whoever is still on the table by distance, then the last to fall.
export function ranking({ racers }) {
  const score = (x) => (x.place ? 1000 - x.place : x.out ? x.out - 100 : x.y * 10 + (x.down ? 0 : 5) - Math.abs(x.lane - 2.5));
  return racers.map((_, i) => i).sort((a, b) => score(racers[b]) - score(racers[a]) || a - b);
}

// Replay one event onto a copy of the racers, so the page only ever shows what has already been acted out.
export function applyEvent(racers, ev) {
  const x = racers[ev.i];
  const put = (o, to) => Object.assign(o, { lane: to.lane, y: to.y });
  const acts = {
    move: () => Object.assign(put(x, ev), { stuck: 0 }),
    trample: () => Object.assign(x, { down: true, stuck: 0 }),
    kick: () => Object.assign(put(x, ev), { stuck: 0 }),
    roll: () => acts.kick(),
    recover: () => Object.assign(x, { down: false, stuck: 0, nap: false, dir: 1 }),
    nap: () => (x.nap = true),
    wake: () => (x.nap = false),
    fall: () => (x.out ||= 1 + racers.filter((o) => o.out).length),
    finish: () => (x.place = ev.place),
    topple: () => (x.down = true),
    yank: () => ev.hits.forEach((i) => (racers[i].down = true)),
    turn: () => (x.dir = ev.dir),
    stuck: () => (x.stuck = ev.left),
    honey: () => (x.stuck = 2),
    wrap: () => (x.wrap = true),
    popped: () => (x.wrap = false),
    cork: () => Object.assign(put(x, ev), { stuck: 0 }),
    slide: () => put(x, ev),
    lazy: () => ev.to.forEach((to, i) => to && Object.assign(put(racers[i], to), { stuck: 0 })),
    swap() {
      const o = racers[ev.j];
      const spot = { lane: x.lane, y: x.y };
      Object.assign(put(x, o), { stuck: 0 });
      Object.assign(put(o, spot), { stuck: 0 });
    },
  };
  acts.shove = acts.move;
  acts.baguette = acts.yank;
  acts[ev.e]?.();
}
