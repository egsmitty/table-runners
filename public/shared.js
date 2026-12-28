// Used by both the server and the page, so the clock and the show always agree.
export const LANES = 6;
export const LENGTH = 11; // reach this row and you are over the finish line
export const RACERS = ['Dame Dribble', 'Prickly Keith', 'Popsworth', 'Admiral Squeak'];

// How long each thing takes on screen, in milliseconds.
export const REVEAL = 900;
export const INTRO = 11_500;
export const SHOW = {
  move: 270, shove: 230, fall: 2300, finish: 1500, topple: 480, rise: 420, turn: 520, slip: 650, dud: 450, stuck: 700,
  bell: 900, gravy: 260, jelly: 260, bounce: 620, tilt: 950, slide: 0, cat: 1700, rush: 1700,
  cork: 1700, sneeze: 1500, swap: 1900, honey: 1200, lazy: 1500, yank: 1300, fizzle: 500,
};
export const showTime = (events) => events.reduce((ms, { e }) => ms + (SHOW[e] ?? 0), 0);
