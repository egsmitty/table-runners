// Brings the Blender models to life. Everything that wobbles is a spring, so motion always carries over.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

import { CAST } from './shared.js';

const WHO = ['teapot', 'cactus', 'toaster', 'duck', 'gumball', 'carton', 'aubergine', 'clock', 'gingerbread', 'moka', 'avocado', 'pumpkin'];
// How each of them runs: steps per second, bounce, side-to-side waddle, forward lean, arm carriage.
const STYLE = [
  [15, 0.05, 0.2, 0.1, 0.9, 0.5], [19, 0.09, 0.08, 0.2, 0.6, 0.5], [23, 0.03, 0.06, 0.32, 0.35, 1.2], [17, 0.06, 0.26, 0.12, 1, 0.6],
  [18, 0.07, 0.16, 0.12, 0.8, 0.7], [16, 0.08, 0.12, 0.05, 0.4, 0.9], [14, 0.05, 0.22, -0.06, 0.7, 0.5], [22, 0.05, 0.14, 0.2, 0.6, 1],
  [20, 0.1, 0.1, 0.22, 0.5, 1.2], [26, 0.03, 0.05, 0.3, 0.4, 1.1], [16, 0.08, 0.2, 0.08, 0.9, 0.7], [13, 0.09, 0.28, 0.1, 1, 0.5],
].map(([pace, hop, waddle, lean, spread, swing]) => ({ pace, hop, waddle, lean, spread, swing }));
const MOUTH = [0.02, 0.02, 0.055, 0, 0.02, 0.055, 0.03, 0.02, 0.03, 0.01, 0.055, 0.02]; // how far the mouth has to stand out from the body
const BACK = [0.3, 0.3, 0.26, 0.3, 0.24, 0.24, 0.32, 0.18, 0.15, 0.24, 0.23, 0.38];
const SCARF = ['#ffd34d', '#ff5d5d', '#5fe0d0', '#7c5cff', '#ffe27a', '#ff6fa3', '#f5c542', '#ff8a5c', '#5fc9ff', '#ff5d5d', '#ff8fc0', '#5fa8ff'];
// lid: how far the eyelids are turned down. -1.2 is wide open, 0 is half shut, 1.4 is closed.
const MOOD = {
  calm: { lid: -0.85, tilt: -0.12, raise: 0, smile: 1, open: 0, pupil: 1 },
  smug: { lid: -0.4, tilt: 0.15, raise: 0.01, smile: 1.2, open: 0, pupil: 1 },
  run: { lid: -0.65, tilt: 0.42, raise: -0.02, smile: 0.7, open: 0, pupil: 0.9 },
  joy: { lid: -1.0, tilt: -0.3, raise: 0.05, smile: 1, open: 1, pupil: 1.2 },
  panic: { lid: -1.25, tilt: -0.55, raise: 0.07, smile: 0, open: 1.25, pupil: 0.45 },
  hurt: { lid: 1.3, tilt: 0.5, raise: -0.02, smile: -0.8, open: 0.35, pupil: 1 },
  dizzy: { lid: -0.45, tilt: -0.4, raise: 0.03, smile: -0.5, open: 0.3, pupil: 0.6 },
  sleep: { lid: 1.35, tilt: -0.2, raise: 0, smile: 0.4, open: 0.3, pupil: 1 },
  sad: { lid: -0.3, tilt: -0.55, raise: 0.02, smile: -1, open: 0, pupil: 1.1 },
};

export class Spring {
  constructor(value = 0, stiffness = 170, damping = 13) {
    Object.assign(this, { value, target: value, v: 0, stiffness, damping });
  }
  step(dt) {
    for (let left = dt; left > 0; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      this.v += ((this.target - this.value) * this.stiffness - this.v * this.damping) * h;
      this.value += this.v * h;
    }
    return this.value;
  }
}

const ghostSkin = new THREE.MeshBasicMaterial({ color: '#9fd8ff', transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending });

let library = null;
export async function loadCast() {
  library ??= (await new GLTFLoader().loadAsync('/models/cast.glb')).scene;
  library.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    if (o.material.name === 'steel') o.material.roughness = 0.34; // no blinding chrome
  });
}

// A strip of cloth that trails behind, simulated as a short rope.
class Scarf {
  constructor(color) {
    this.points = Array.from({ length: 8 }, () => new THREE.Vector3());
    this.old = this.points.map((p) => p.clone());
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(16 * 3), 3));
    geo.setIndex(Array.from({ length: 7 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat());
    this.mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.8 }));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.first = true;
  }
  step(anchor, back, now, dt) {
    if (this.first || this.points[0].distanceTo(anchor) > 3) {
      this.points.forEach((p, i) => (p.copy(anchor).addScaledVector(back, i * 0.09), this.old[i].copy(p)));
      this.first = false;
    }
    const v = new THREE.Vector3();
    this.points.forEach((p, i) => {
      if (!i) return p.copy(anchor);
      v.subVectors(p, this.old[i]).multiplyScalar(0.92);
      this.old[i].copy(p);
      p.add(v).addScaledVector(back, 1.6 * dt * dt * 60);
      p.y -= 3.4 * dt * dt * 60 * 0.4;
      p.x += Math.sin(now / 130 + i * 0.9) * 0.0035 * i;
    });
    for (let k = 0; k < 3; k++) for (let i = 1; i < 8; i++) {
      const a = this.points[i - 1];
      const b = this.points[i];
      v.subVectors(b, a);
      const len = v.length() || 1;
      b.copy(a).addScaledVector(v, 0.09 / len);
    }
    const pos = this.mesh.geometry.attributes.position;
    this.points.forEach((p, i) => {
      const w = 0.045 + i * 0.006;
      pos.setXYZ(i * 2, p.x, p.y + w, p.z);
      pos.setXYZ(i * 2 + 1, p.x, p.y - w, p.z);
    });
    pos.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}

export class Racer {
  constructor(i) {
    const who = WHO[i];
    this.who = i;
    this.index = 0; // their place in this race's line-up
    Object.assign(this, { name: CAST[i].name, color: CAST[i].color, style: STYLE[i] });
    this.root = new THREE.Group(); // where they are and which way they face
    this.pose = new THREE.Group(); // toppling and tumbling
    this.squash = new THREE.Group();
    const model = library.getObjectByName(who).clone(true);
    model.position.set(0, 0, 0);
    this.squash.add(model);
    this.pose.add(this.squash);
    this.root.add(this.pose);
    const part = (n) => model.getObjectByName(`${who}_${n}`);
    this.p = { model };
    for (const n of ['body', 'face', 'smile', 'open', 'lid', 'flower', 'toastA', 'toastB']) this.p[n] = part(n);
    this.sides = [['L', 1], ['R', -1]].map(([n, s]) => ({ s, ...Object.fromEntries(['leg', 'knee', 'arm', 'elbow', 'hand', 'eye', 'pupil', 'lid', 'brow'].map((k) => [k, part(k + n)])) }));
    for (const m of [this.p.smile, this.p.open]) m.position.z += MOUTH[i];
    this.browY = this.sides[0].brow.position.y;
    this.bodyY = this.p.body.position.y;
    this.toastY = this.p.toastA?.position.y;
    this.lidY = this.p.lid?.position.y;
    const S = (v, k, d) => new Spring(v, k, d);
    this.s = {
      squash: S(1, 260, 11), leanX: S(0, 120, 12), leanZ: S(0, 120, 9), spread: S(0.4, 130, 11), raise: S(0, 130, 11), extra: S(0, 200, 6), side: S(0, 90, 5),
      lid: S(-0.85, 200, 26), tilt: S(0, 160, 14), brow: S(0, 160, 14), smile: S(1, 160, 14), open: S(0, 240, 15), pupil: S(1, 180, 15), yaw: S(0, 260, 26), pitch: S(0, 260, 26),
    };
    this.gaze = new THREE.Vector3(0, 0.5, 5);
    this.mood = 'calm';
    this.action = 'idle';
    this.phase = i * 1.7;
    this.nextBlink = 1500 + Math.random() * 3000;
    this.last = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.scarf = new Scarf(SCARF[i]);
    this.halo = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 8, 32), new THREE.MeshBasicMaterial({ color: '#ffe89a' }));
    this.halo.rotation.x = Math.PI / 2;
    this.halo.position.y = 1.35;
    this.wings = [1, -1].map((s) => {
      const g = new THREE.Group();
      for (let k = 0; k < 4; k++) {
        const f = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8 }));
        f.scale.set(2.2 - k * 0.3, 0.7, 0.3);
        f.position.set(s * (0.2 + k * 0.05), 0.16 - k * 0.085, 0);
        f.rotation.z = s * (0.5 - k * 0.22);
        g.add(f);
      }
      g.position.set(s * 0.25, 0.62, -0.28);
      this.pose.add(g);
      return g;
    });
    this.pose.add(this.halo);
    this.skins = new Map();
    model.traverse((o) => o.isMesh && this.skins.set(o, o.material));
    this.setGhost(false);
  }

  setGhost(on) {
    this.ghost = on;
    this.halo.visible = on;
    this.wings.forEach((w) => (w.visible = on));
    this.scarf.mesh.visible = !on;
    for (const [mesh, skin] of this.skins) {
      const eye = /eye|pupil/.test(mesh.parent.name) || /eye|pupil/.test(mesh.name);
      mesh.material = on && !eye ? ghostSkin : skin;
      mesh.castShadow = !on;
    }
  }

  kick(amount) {
    this.s.squash.v += amount;
    this.s.extra.v += Math.abs(amount) * 0.5;
    this.s.side.v += (Math.random() - 0.5) * Math.abs(amount);
  }

  update(now, dt) {
    const { s, p, style } = this;
    this.vel.subVectors(this.root.position, this.last).divideScalar(Math.max(dt, 0.004));
    this.last.copy(this.root.position);
    if (this.vel.length() > 40) this.vel.set(0, 0, 0); // a cut, not a movement
    const act = this.action;
    const running = act === 'run';
    const m = MOOD[this.mood];

    // Body
    this.phase += dt * (running ? style.pace : act === 'panic' ? 30 : act === 'cheer' ? 11 : act === 'taunt' ? 8 : 2.6);
    const wave = Math.sin(this.phase);
    const step = Math.abs(wave);
    s.squash.target = 1 + (running ? step * 0.07 - 0.03 : act === 'cheer' ? step * 0.12 - 0.05 : wave * 0.014) + THREE.MathUtils.clamp(this.vel.y * 0.035, -0.12, 0.3);
    const tall = THREE.MathUtils.clamp(s.squash.step(dt), 0.58, 1.7);
    this.squash.scale.set(1 / Math.sqrt(tall), tall, 1 / Math.sqrt(tall));
    s.leanX.target = running ? style.lean : act === 'panic' ? -0.16 : act === 'taunt' ? -0.12 : act === 'sad' ? 0.2 : 0;
    s.leanZ.target = running ? wave * style.waddle : act === 'cheer' ? wave * 0.2 : act === 'taunt' ? wave * 0.24 : act === 'panic' ? wave * 0.1 : 0;
    this.squash.rotation.set(s.leanX.step(dt), 0, s.leanZ.step(dt));
    p.body.position.y = this.bodyY + (running ? step * style.hop : act === 'cheer' || act === 'taunt' ? step * 0.05 : 0);
    if (act === 'cheer') this.squash.position.y = Math.max(0, Math.sin(this.phase)) * 0.28;
    else this.squash.position.y *= 0.8;

    // Limbs
    s.spread.target = { panic: 2.3, cheer: 2.5, taunt: 1.1, sad: 0.12, ghost: 1.7, dizzy: 0.9 }[act] ?? (running ? style.spread : 0.32);
    const spread = s.spread.step(dt);
    for (const { s: side, leg, knee, arm, elbow, hand } of this.sides) {
      const beat = side > 0 ? wave : -wave;
      const lag = Math.cos(this.phase) * side;
      if (act === 'ghost') {
        leg.rotation.x = 0.35 + Math.sin(now / 420 + side) * 0.18;
        knee.rotation.x = 0.7;
      } else {
        leg.rotation.x = running ? beat * 1.05 : act === 'panic' ? beat * 0.6 : 0;
        knee.rotation.x = running ? Math.max(0, lag) * 1.35 : act === 'panic' ? 0.4 : 0;
      }
      const flail = act === 'panic' ? Math.sin(this.phase * 1.1 + side) * 0.7 : act === 'cheer' ? Math.sin(this.phase * 2 + side) * 0.25 : act === 'ghost' ? Math.sin(now / 300) * 0.3 : 0;
      if (this.who === 1) {
        arm.rotation.set(running ? -beat * 0.6 : 0, 0, side * ((spread - 0.4) * 0.28 + flail * 0.4 + Math.sin(now / 700 + side) * 0.04));
        elbow.rotation.z = side * (-0.1 + flail * 0.5);
      } else {
        arm.rotation.set(running ? -beat * style.swing : 0, 0, side * (spread + flail + Math.sin(now / 800 + side) * 0.03));
        const akimbo = act === 'taunt';
        elbow.rotation.set(akimbo ? -0.3 : running ? -1.3 : -0.4, 0, akimbo ? -side * 1.9 : 0);
        hand.rotation.z = act === 'cheer' ? Math.sin(this.phase * 3) * 0.4 : 0;
      }
    }

    // Loose parts: lids, hats, flower and toast all lag behind the body.
    s.extra.target = running ? step * 0.06 : act === 'panic' ? 0.12 + step * 0.05 : 0;
    s.side.target = -THREE.MathUtils.clamp(this.vel.x * 0.06, -0.4, 0.4) + (running ? wave * 0.1 : 0);
    const extra = s.extra.step(dt);
    const lean = s.side.step(dt);
    if (p.lid) {
      p.lid.position.y = this.lidY + Math.max(0, extra);
      p.lid.rotation.z = lean * 0.6;
    }
    if (p.flower) p.flower.rotation.set(extra * 2, 0, lean * 1.6);
    if (p.toastA) {
      p.toastA.position.y = this.toastY + Math.max(-0.05, extra * 1.5);
      p.toastB.position.y = this.toastY + Math.max(-0.05, extra * 1.1 - lean * 0.1);
    }

    // Face
    if (now > this.nextBlink) {
      this.blink = now;
      this.nextBlink = now + 1200 + Math.random() * 3800;
    }
    const since = now - (this.blink ?? -1e4);
    // Portraits are posed on a clock of their own, so the last blink can lie in the future.
    const shut = since < 0 ? 0 : since < 70 ? since / 70 : since < 230 ? 1 - (since - 70) / 160 : 0; // quick down, slower up
    s.lid.target = m.lid;
    const lid = THREE.MathUtils.lerp(s.lid.step(dt), 1.45, shut);
    s.tilt.target = m.tilt;
    s.brow.target = m.raise;
    s.smile.target = m.smile;
    s.open.target = m.open;
    s.pupil.target = m.pupil;
    const local = p.face.worldToLocal(this.gaze.clone());
    s.yaw.target = THREE.MathUtils.clamp(Math.atan2(local.x, Math.max(local.z, 0.3)), -0.5, 0.5);
    s.pitch.target = THREE.MathUtils.clamp(-Math.atan2(local.y, Math.max(Math.hypot(local.x, local.z), 0.3)), -0.4, 0.4);
    const yaw = s.yaw.step(dt);
    const pitch = s.pitch.step(dt);
    const tilt = s.tilt.step(dt);
    const raise = s.brow.step(dt);
    const pupil = Math.max(0.25, s.pupil.step(dt));
    for (const e of this.sides) {
      e.lid.rotation.x = lid;
      e.pupil.visible = lid < 1.1; // or the glint pokes through a closed lid
      e.brow.rotation.z = e.s * tilt;
      e.brow.position.y = this.browY + raise;
      e.pupil.rotation.set(this.mood === 'dizzy' ? Math.sin(now / 90) * 0.4 : pitch, this.mood === 'dizzy' ? Math.cos(now / 90) * 0.4 * e.s : yaw, 0);
      e.pupil.scale.set(pupil, pupil, 1);
    }
    const open = Math.max(0.001, s.open.step(dt));
    p.open.scale.set(0.5 + open * 0.5, open, open > 0.05 ? 1 : 0.001);
    p.open.visible = open > 0.06;
    p.smile.visible = open < 0.3;
    p.smile.scale.y = s.smile.step(dt);

    if (this.ghost) {
      this.wings.forEach((w, i) => (w.rotation.y = (i ? 1 : -1) * Math.sin(now / 110) * 0.6));
      this.halo.position.y = 1.35 + Math.sin(now / 400) * 0.04;
    } else {
      const h = this.root.rotation.y;
      const back = new THREE.Vector3(-Math.sin(h), 0, -Math.cos(h));
      const anchor = p.body.localToWorld(new THREE.Vector3(0, 0.12, -BACK[this.who]));
      this.scarf.step(anchor, back, now, Math.min(dt, 0.033));
    }
  }
}

export function makeCat() {
  const root = library.getObjectByName('cat').clone(true);
  root.position.set(0, 0, 0);
  const part = (n) => root.getObjectByName(`cat_${n}`);
  return { root, head: part('head'), armL: part('armL'), pawL: part('pawL'), armR: part('armR'), tail: part('tail'), lids: [part('lidL'), part('lidR')], pupils: [part('pupilL'), part('pupilR')] };
}
