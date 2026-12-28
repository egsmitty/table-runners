// The announcer: recorded lines (see art/make_voice.py), played one at a time so that nobody is talked over.
import { audio, muted } from './sound.js';

const perRacer = ['intro', 'falla', 'fallb', 'finish1', 'finish2', 'finish3', 'topple', 'rise', 'back', 'front', 'nap', 'wave', 'slip', 'cork', 'sneeze', 'honey', 'cat', 'lead', 'swap'];
const SHARED = ['bell', 'rush', 'lazy', 'yank', 'thump', 'gravy', 'baguette', 'encore', 'trade', 'wrap', 'popped', 'horn', 'fizzle', 'race1', 'race2', 'race3', 'three', 'two', 'one', 'go', 'last5', 'served', 'nobody', 'sneak', 'bet', 'yourturn', 'champion', 'meddle', 'meddled'];
// `r` is who they are, 0 to 11. 'finish1' for racer 2 is stored as finish21, and 'falla' as fall2a.
export const lineFor = (what, r) => (/^(finish|fall)/.test(what) ? what.replace(/(.)$/, `${r}$1`) : `${what}${r}`);

let on = localStorage.getItem('announcer') !== '0';
export const announcing = () => on;
const clips = new Map(); // name -> promise of an AudioBuffer
let queue = []; // { name, rank, by }
let now = null; // { rank, stop }

function clip(name) {
  if (!clips.has(name)) {
    clips.set(name, fetch(`/voice/${name}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(name)))).then((b) => audio().decodeAudioData(b)).catch(() => {
      clips.delete(name); // try again next time
      return null;
    }));
  }
  return clips.get(name);
}

// Fetch everything once sound is allowed, a few at a time, so that lines start on cue.
let cast = [];
export function prepare(who) {
  cast = who;
  if (audio()) warm();
}
async function warm() {
  const names = [...SHARED, ...perRacer.flatMap((w) => cast.map((r) => lineFor(w, r)))].filter((n) => !clips.has(n));
  await Promise.all([0, 1, 2, 3].map(async () => {
    while (names.length) await clip(names.shift());
  }));
}
const warming = setInterval(() => {
  if (!audio()) return;
  clearInterval(warming);
  warm();
}, 300);

async function next() {
  if (now) return;
  queue = queue.filter((q) => q.by > performance.now());
  const q = queue.sort((a, b) => b.rank - a.rank || a.at - b.at).shift();
  if (!q) return;
  const me = (now = { rank: q.rank, stop() {} });
  const free = () => {
    if (now !== me) return;
    now = null;
    next();
  };
  const buffer = await clip(q.name);
  const ctx = audio();
  if (now !== me) return;
  if (!buffer || !ctx || ctx.state !== 'running' || !on || muted()) return free();
  const s = ctx.createBufferSource();
  const g = ctx.createGain();
  s.buffer = buffer;
  g.gain.value = 1.15;
  s.connect(g).connect(ctx.destination);
  s.onended = free;
  s.start();
  me.stop = () => {
    g.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
    s.stop(ctx.currentTime + 0.15);
  };
}

// rank: 0 idle chatter, 1 what just happened, 2 a big moment, which cuts in. Lines nobody got to in time are dropped.
export function announce(name, rank = 1, patience = 1600) {
  if (!on || muted() || !audio()) return;
  if (rank === 0 && (now || queue.length)) return;
  const at = performance.now();
  queue.push({ name, rank, at, by: at + patience });
  if (now && rank > now.rank) {
    now.stop();
    now = null;
  }
  next();
}
export const speaking = () => Boolean(now);
export function hush() {
  queue = [];
  now?.stop();
  now = null;
}
export function toggleAnnouncer() {
  on = !on;
  localStorage.setItem('announcer', on ? '1' : '0');
  if (!on) hush();
  return on;
}
