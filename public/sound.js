// Small synthesized sounds, so there is nothing to download.
let ctx = null;
let off = localStorage.getItem('muted') === '1';
let quiet = false; // for as long as this page lasts, and without touching the setting
export const silence = () => (quiet = true);
export const muted = () => off || quiet;
export const audio = () => ctx;
export function toggleMute() {
  off = !off;
  localStorage.setItem('muted', off ? '1' : '0');
  return off;
}
// Browsers only allow sound after a real tap, click or key, and phones count the release, not the press.
for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
  addEventListener(type, () => {
    if (quiet) return;
    ctx ??= new AudioContext();
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  }, { capture: true, passive: true });
}

function tone(from, to, ms, { type = 'sine', gain = 0.15, delay = 0 } = {}) {
  const t = ctx.currentTime + delay / 1000;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + ms / 1000);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + ms / 1000);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + ms / 1000);
}
function noise(ms, freq, gain = 0.3) {
  const n = Math.floor((ctx.sampleRate * ms) / 1000);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const s = ctx.createBufferSource();
  const f = ctx.createBiquadFilter();
  const g = ctx.createGain();
  s.buffer = buf;
  f.type = 'bandpass';
  f.frequency.value = freq;
  g.gain.value = gain;
  s.connect(f).connect(g).connect(ctx.destination);
  s.start();
}
const sounds = {
  step: () => tone(320 + Math.random() * 80, 160, 90, { type: 'triangle' }),
  bonk: () => tone(180, 70, 160, { type: 'square', gain: 0.08 }),
  thud: () => (tone(130, 45, 220), noise(120, 300)),
  pop: () => tone(260, 720, 130),
  spin: () => tone(300, 900, 320, { type: 'triangle', gain: 0.09 }),
  fall: () => tone(1100, 180, 850, { gain: 0.1 }),
  smash: () => (noise(500, 3600, 0.6), tone(2100, 1300, 260, { type: 'triangle', gain: 0.06 }), noise(160, 400, 0.5)),
  bell: () => [0, 180].forEach((delay) => (tone(1320, 1310, 700, { delay, gain: 0.11 }), tone(2640, 2630, 400, { delay, gain: 0.04 }))),
  splat: () => noise(200, 600, 0.5),
  thump: () => (tone(95, 32, 420, { gain: 0.45 }), noise(260, 1500, 0.3)),
  meow: () => (tone(480, 840, 220, { type: 'sawtooth', gain: 0.05 }), tone(840, 380, 480, { type: 'sawtooth', gain: 0.05, delay: 210 })),
  cheer: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 260, { type: 'triangle', delay: i * 90, gain: 0.12 })),
  wobble: () => [0, 130, 260, 390, 520].forEach((delay, i) => tone(500 + (i % 2) * 220, 620 - (i % 2) * 160, 120, { type: 'triangle', gain: 0.1, delay })),
  ghost: () => (tone(420, 880, 700, { gain: 0.07 }), tone(630, 1320, 700, { gain: 0.04, delay: 60 })),
  camera: () => (noise(40, 5000, 0.4), setTimeout(() => ctx && noise(60, 3000, 0.3), 70)),
  rush: () => [0, 1, 2, 3, 4, 5, 6, 7].forEach((i) => tone(330 * 1.19 ** i, 340 * 1.19 ** i, 170, { type: 'square', gain: 0.05, delay: i * 65 })),
  boing: () => (tone(140, 620, 180, { type: 'triangle', gain: 0.2 }), tone(620, 250, 260, { type: 'triangle', gain: 0.12, delay: 170 })),
  cork: () => (tone(300, 1500, 60, { gain: 0.35 }), noise(90, 900, 0.8), setTimeout(() => ctx && noise(700, 5200, 0.25), 60)),
  yawn: () => (tone(300, 520, 260, { type: 'triangle', gain: 0.09 }), tone(520, 170, 520, { type: 'triangle', delay: 260, gain: 0.09 })),
  snore: () => (tone(70, 95, 380, { type: 'sawtooth', gain: 0.07 }), noise(340, 260, 0.35)),
  honk: () => [0, 170].forEach((delay, i) => [233, 294, 349].forEach((f) => tone(f, f * 0.97, i ? 420 : 120, { type: 'sawtooth', gain: 0.06, delay }))),
  whoosh: () => noise(330, 900, 0.35),
  whirl: () => [0, 300, 600, 900].forEach((delay) => tone(260, 760, 300, { gain: 0.08, delay })),
  grind: () => [0, 90, 180, 270, 360, 450, 540].forEach((d) => setTimeout(() => ctx && noise(70, 1700, 0.35), d)),
  inhale: () => tone(260, 900, 360, { type: 'sine', gain: 0.08 }),
  sneeze: () => (noise(420, 1500, 1), tone(700, 120, 300, { type: 'sawtooth', gain: 0.12 })),
  squelch: () => (tone(230, 90, 160, { type: 'sine', gain: 0.25 }), noise(180, 500, 0.4)),
  clang: () => [620, 940, 1490, 2210].forEach((f) => tone(f, f * 0.98, 600, { gain: 0.06 })),
  drumroll: () => Array.from({ length: 16 }, (_, i) => setTimeout(() => ctx && noise(45, 1500, 0.2 + i * 0.015), i * 54)),
  tada: () => [523, 659, 784].forEach((f) => (tone(f, f, 110, { type: 'square', gain: 0.04 }), tone(f * 1.335, f * 1.335, 480, { type: 'square', gain: 0.04, delay: 130 }))),
  rip: () => (noise(520, 2600, 0.7), tone(200, 1200, 420, { type: 'sawtooth', gain: 0.05 })),
  fizzle: () => (tone(500, 90, 420, { type: 'square', gain: 0.05 }), noise(260, 4200, 0.12)),
  thunder: () => (noise(1900, 130, 1.6), setTimeout(() => ctx && noise(1300, 80, 1.4), 320)),
  tick: () => tone(740, 740, 130, { type: 'square', gain: 0.08 }),
  go: () => (tone(1480, 1480, 520, { type: 'square', gain: 0.08 }), noise(300, 3000, 0.3)),
  // Each racer has a voice of sorts.
  voice0: () => (tone(1500, 2300, 260, { gain: 0.06 }), tone(2300, 2100, 300, { gain: 0.05, delay: 240 })),
  voice1: () => [0, 110, 220].forEach((delay, i) => tone(180 + i * 40, 260 + i * 60, 90, { type: 'sawtooth', gain: 0.07, delay })),
  voice2: () => (noise(50, 2500, 0.5), tone(700, 1400, 120, { type: 'square', gain: 0.05, delay: 60 }), tone(1870, 1870, 300, { gain: 0.08, delay: 190 })),
  voice3: () => (tone(900, 1900, 110, { type: 'triangle', gain: 0.14 }), tone(1900, 1000, 150, { type: 'triangle', gain: 0.12, delay: 110 }), tone(1000, 2100, 130, { type: 'triangle', gain: 0.12, delay: 330 }), tone(2100, 850, 200, { type: 'triangle', gain: 0.1, delay: 460 })), // a squeaky toy
  voice4: () => [0, 70, 130, 210, 260].forEach((delay, i) => tone(900 + i * 130, 700, 60, { type: 'triangle', gain: 0.1, delay })), // sweets
  voice5: () => (tone(170, 90, 300, { type: 'sine', gain: 0.2 }), noise(160, 700, 0.25), tone(210, 110, 260, { gain: 0.16, delay: 240 })), // glug
  voice6: () => (tone(320, 480, 170, { type: 'triangle', gain: 0.12 }), tone(480, 260, 420, { type: 'triangle', gain: 0.12, delay: 170 })), // ooh-hoo
  voice7: () => [0, 60, 120, 180, 240, 300].forEach((delay, i) => tone(i % 2 ? 1900 : 2350, 2100, 55, { type: 'square', gain: 0.04, delay })), // ring
  voice8: () => (noise(60, 1600, 0.4), tone(420, 840, 130, { type: 'triangle', gain: 0.12, delay: 70 }), tone(840, 1050, 160, { type: 'triangle', gain: 0.1, delay: 210 })),
  voice9: () => (noise(620, 5200, 0.28), tone(500, 1500, 520, { gain: 0.05 })), // steam
  voice10: () => (tone(520, 700, 150, { gain: 0.12 }), tone(700, 560, 240, { gain: 0.12, delay: 160 })),
  voice11: () => [0, 190].forEach((delay) => tone(130, 85, 220, { type: 'sawtooth', gain: 0.09, delay })), // hollow
  card: () => noise(70, 2400, 0.2),
  coin: () => (tone(980, 980, 80, { gain: 0.08 }), tone(1310, 1310, 220, { delay: 80, gain: 0.08 })),
};
export function play(name) {
  if (ctx && !muted()) sounds[name]?.();
}
