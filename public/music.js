// An original little band, played live: every bar is made up on the spot from a scale and a chord loop.
import { audio, muted } from './sound.js';
import { speaking } from './voice.js';

const SONGS = {
  lounge: { bpm: 92, root: 50, chords: [[0, 4, 7, 11], [9, 12, 16, 19], [2, 5, 9, 12], [7, 11, 14, 17]], scale: [0, 2, 4, 7, 9], swing: 0.3, lead: 'triangle', drums: 'brush', level: 1.5 },
  supper: { bpm: 124, root: 53, chords: [[0, 4, 7, 10], [5, 9, 12, 15], [0, 4, 7, 10], [7, 11, 14, 17]], scale: [0, 3, 4, 7, 9, 10], swing: 0.3, lead: 'square', drums: 'swing', level: 0.95 },
  storm: { bpm: 132, root: 45, chords: [[0, 3, 7, 10], [8, 12, 15, 19], [5, 8, 12, 15], [7, 11, 14, 17]], scale: [0, 2, 3, 7, 8, 11], swing: 0, lead: 'sawtooth', drums: 'gallop', level: 0.95 },
  disco: { bpm: 126, root: 48, chords: [[0, 3, 7, 10], [5, 8, 12, 15], [10, 14, 17, 20], [3, 7, 10, 14]], scale: [0, 3, 5, 7, 10], swing: 0, lead: 'sawtooth', drums: 'four', level: 0.95 },
};
let song = SONGS.lounge;
let boost = 0;
let step = 0;
let next = 0;
let bus = null;
let motif = [];
const heard = []; // when each beat is due, for lights that dance

export function setSong(name) {
  if (song === SONGS[name]) return;
  song = SONGS[name];
  step = 0;
  motif = [];
}
export const setBoost = (n) => (boost = n); // more beats per minute as the race heats up

const hz = (note) => 440 * 2 ** ((note - 69) / 12);
function note(ctx, t, pitch, len, { type = 'triangle', gain = 0.1, cut = 2400, slide = 0 } = {}) {
  if (gain <= 0) return; // a rest
  const o = ctx.createOscillator();
  const f = ctx.createBiquadFilter();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(hz(pitch) * (slide ? 0.94 : 1), t);
  if (slide) o.frequency.exponentialRampToValueAtTime(hz(pitch), t + 0.05);
  f.type = 'lowpass';
  f.frequency.setValueAtTime(cut, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(200, cut * 0.35), t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(f).connect(g).connect(bus);
  o.start(t);
  o.stop(t + len + 0.02);
}
let hiss = null;
function drum(ctx, t, kind, gain = 1) {
  const g = ctx.createGain();
  g.connect(bus);
  if (kind === 'kick') {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    g.gain.setValueAtTime(0.55 * gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    o.connect(g);
    o.start(t);
    o.stop(t + 0.25);
    return;
  }
  if (!hiss) {
    hiss = ctx.createBuffer(1, ctx.sampleRate * 0.3, ctx.sampleRate);
    const d = hiss.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = ctx.createBufferSource();
  const f = ctx.createBiquadFilter();
  s.buffer = hiss;
  f.type = kind === 'snare' ? 'bandpass' : 'highpass';
  f.frequency.value = kind === 'snare' ? 1900 : 7500;
  const len = kind === 'snare' ? 0.15 : kind === 'open' ? 0.16 : 0.04;
  g.gain.setValueAtTime((kind === 'snare' ? 0.26 : 0.09) * gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + len);
  s.connect(f).connect(g);
  s.start(t);
  s.stop(t + len + 0.02);
}

function playStep(ctx, t, sixteenth) {
  const { root, chords, scale, lead, drums } = song;
  const n = step % 16;
  const bar = Math.floor(step / 16);
  const chord = chords[bar % chords.length];
  if (n === 0 && bar % 4 === 0) motif = Array.from({ length: 16 }, (_, i) => (Math.random() < (i % 4 === 0 ? 0.6 : i % 2 ? 0.18 : 0.42) ? Math.floor(Math.random() * scale.length * 1.6) : null));
  const long = sixteenth * 3.4;
  // The bass again an octave up, because phone and laptop speakers cannot play the low one.
  if (n % 4 === 0) note(ctx, t, root + chord[drums === 'swing' || drums === 'brush' ? [0, 2, 1, 2][n / 4] : 0], sixteenth * 2, { gain: 0.09, cut: 2200 });
  if (drums === 'brush') {
    if (n % 4 === 0) note(ctx, t, root - 12 + chord[[0, 1, 2, 1][n / 4]], long, { gain: 0.16, cut: 700 });
    if (n % 8 === 4) drum(ctx, t, 'snare', 0.3);
    if (n % 4 === 0 || n % 8 === 6) drum(ctx, t, 'hat', 0.6);
    if (n === 0) chord.forEach((c) => note(ctx, t, root + 12 + c, sixteenth * 13, { type: 'triangle', gain: 0.05 }));
  }
  if (drums === 'swing') {
    if (n % 2 === 0) note(ctx, t, root - 12 + chord[[0, 2, 1, 2, 3, 2, 1, 2][n / 2]], sixteenth * 1.8, { type: 'triangle', gain: 0.2, cut: 900 });
    if (n % 8 === 0) drum(ctx, t, 'kick', 0.8);
    if (n % 8 === 4) drum(ctx, t, 'snare', 0.8);
    if (n % 2 === 0) drum(ctx, t, 'hat');
    if (n % 8 === 6 || n === 10) chord.slice(1).forEach((c) => note(ctx, t, root + 12 + c, 0.13, { type: 'square', gain: 0.028, cut: 1800 }));
  }
  if (drums === 'gallop') {
    if ([0, 2, 3].includes(n % 4)) note(ctx, t, root - 12 + chord[0] + (n === 14 ? 12 : 0), sixteenth * 1.2, { type: 'sawtooth', gain: 0.13, cut: 620 });
    if (n % 8 === 0 || n % 8 === 3) drum(ctx, t, 'kick');
    if (n % 8 === 4) drum(ctx, t, 'snare');
    if (n % 2 === 0) drum(ctx, t, 'hat', 0.8);
    if (n === 0) chord.forEach((c) => note(ctx, t, root + 12 + c, sixteenth * 15, { type: 'sawtooth', gain: 0.022, cut: 900 }));
  }
  if (drums === 'four') {
    if (n % 4 === 0) drum(ctx, t, 'kick');
    if (n % 8 === 4) drum(ctx, t, 'snare', 0.8);
    drum(ctx, t, n % 4 === 2 ? 'open' : 'hat', n % 4 === 2 ? 1 : 0.5);
    note(ctx, t, root - 12 + chord[0] + (n % 4 === 2 ? 12 : 0), sixteenth * 0.9, { type: 'sawtooth', gain: n % 2 ? 0 : 0.15, cut: 1000 });
    if ([3, 6, 11, 14].includes(n)) chord.forEach((c) => note(ctx, t, root + 12 + c, 0.12, { type: 'sawtooth', gain: 0.026, cut: 2600 }));
  }
  const m = motif[(n + (bar % 4 === 3 ? 4 : 0)) % 16];
  if (m !== null && m !== undefined && (bar < 2 || bar % 8 > 1)) note(ctx, t, root + 24 + scale[m % scale.length] + 12 * Math.floor(m / scale.length), sixteenth * 1.7, { type: lead, gain: lead === 'triangle' ? 0.12 : 0.05, cut: 2600, slide: Math.random() < 0.2 });
}

// Wake up often, but only ever write a tenth of a second ahead, so tempo changes are heard at once.
setInterval(() => {
  const ctx = audio();
  if (!ctx || ctx.state !== 'running') return;
  if (!bus) {
    bus = ctx.createGain();
    const squeeze = ctx.createDynamicsCompressor();
    bus.connect(squeeze).connect(ctx.destination);
    next = ctx.currentTime + 0.1;
  }
  bus.gain.setTargetAtTime(muted() || document.hidden ? 0 : song.level * (speaking() ? 0.4 : 1), ctx.currentTime, 0.12);
  if (next < ctx.currentTime - 0.3) next = ctx.currentTime + 0.05;
  while (next < ctx.currentTime + 0.12) {
    const sixteenth = 60 / (song.bpm + boost) / 4;
    playStep(ctx, next + (step % 2 ? sixteenth * song.swing : 0), sixteenth);
    if (step % 4 === 0) heard.push(performance.now() + (next - ctx.currentTime) * 1000);
    if (heard.length > 4) heard.shift();
    step++;
    next += sixteenth;
  }
}, 25);

let count = 0;
let lastBeat = 0;
export function beat(now) {
  const due = heard.filter((t) => t <= now).at(-1);
  if (due && due > lastBeat) {
    lastBeat = due;
    count++;
  } else if (now - lastBeat > 900) {
    lastBeat = now; // no sound yet, so keep the lights moving anyway
    count++;
  }
  return { count, since: (now - lastBeat) / 1000 };
}
