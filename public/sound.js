// Small synthesized sounds, so there is nothing to download.
let ctx = null;
export let muted = localStorage.getItem('muted') === '1';
export function toggleMute() {
  muted = !muted;
  localStorage.setItem('muted', muted ? '1' : '0');
  return muted;
}
addEventListener('pointerdown', () => {
  ctx ??= new AudioContext();
  ctx.resume();
});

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
  card: () => noise(70, 2400, 0.2),
  coin: () => (tone(980, 980, 80, { gain: 0.08 }), tone(1310, 1310, 220, { delay: 80, gain: 0.08 })),
};
export function play(name) {
  if (ctx && !muted) sounds[name]?.();
}
