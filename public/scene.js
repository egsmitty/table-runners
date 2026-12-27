// Shows the race. It is told what happened and acts it out; it never decides anything.
import * as THREE from 'three';
import { buildCat, buildGravy, buildRacer, buildRoom, COLORS, FLOOR } from './models.js';
import { play as sound } from './sound.js';

const LENGTH = 9;
const X = (lane) => lane - 2.5;
const heading = (dir) => (dir > 0 ? Math.PI : 0);
const ease = (t) => t * t * (3 - 2 * t);

export function createScene(canvas, hooks) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1c2f30');
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 80);

  scene.add(new THREE.HemisphereLight('#fff1dc', '#6b4634', 1.5));
  const sun = new THREE.DirectionalLight('#ffe2b0', 2.6);
  sun.position.set(6, 12, -9);
  sun.target.position.set(0, 0, -4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 10, bottom: -10, far: 32 });
  sun.shadow.normalBias = 0.03;
  const fire = new THREE.PointLight('#ff8a3c', 60, 18);
  fire.position.set(-9.5, -1.6, -4.7);
  const { room, flames } = buildRoom(LENGTH);
  const shaker = new THREE.Group(); // everything on the table, so a thump can rock it
  const racers = COLORS.map((_, i) => buildRacer(i));
  const cat = buildCat();
  cat.visible = false;
  shaker.add(...racers);
  racers.forEach((r, i) => {
    r.position.x = X(i + 1);
    r.rotation.y = Math.PI;
    r.live = true;
  });
  scene.add(sun, sun.target, fire, room, shaker, cat);

  /* ---------- Portraits for the slips and cards ---------- */
  const portraits = COLORS.map((color, i) => {
    const s = new THREE.Scene();
    s.add(new THREE.HemisphereLight('#ffffff', '#a08070', 2.6));
    const key = new THREE.DirectionalLight('#ffffff', 2);
    key.position.set(2, 3, 4);
    const r = buildRacer(i);
    r.rotation.y = -0.3;
    s.add(key, r);
    const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 20);
    cam.position.set(0, 0.75, 3);
    cam.lookAt(0, 0.62, 0);
    renderer.setPixelRatio(1);
    renderer.setSize(220, 220, false);
    renderer.setClearColor(color, 0);
    renderer.render(s, cam);
    return canvas.toDataURL('image/png');
  });

  /* ---------- Time ---------- */
  const tweens = new Set();
  const tween = (ms, fn) => new Promise((done) => tweens.add({ start: performance.now(), ms, fn, done }));
  const wait = (ms) => tween(ms, () => {});
  const bits = [];
  let shake = 0;
  let mode = 'line';
  const look = new THREE.Vector3(0, 0.4, -1);
  const eye = new THREE.Vector3(0, 3, -9);

  function cameraGoal() {
    const tall = Math.min(Math.max(1.25 / camera.aspect, 0.85), 2.1); // step back on narrow screens
    if (mode === 'line') return [new THREE.Vector3(1.2, 1.9, -4.9 * tall), new THREE.Vector3(0, 0.45, 0)];
    if (mode === 'podium') return [new THREE.Vector3(0.6, 1.8, -LENGTH - 1 - 4.4 * tall), new THREE.Vector3(0, 0.5, -LENGTH - 0.6)];
    const active = racers.filter((r) => r.live);
    const front = active.length ? Math.min(...active.map((r) => r.position.z)) : -LENGTH;
    const rear = active.length ? Math.max(...active.map((r) => r.position.z)) : -LENGTH;
    const centre = front * 0.6 + rear * 0.4;
    const spread = 1 + (rear - front) * 0.06;
    return [new THREE.Vector3(2.2, 4.6 * tall * spread, centre - 6.3 * tall * spread), new THREE.Vector3(0, 0, centre + 0.2)];
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas.parentElement;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas.parentElement);
  resize();

  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    for (const t of [...tweens]) {
      const k = Math.min(Math.max((now - t.start) / t.ms, 0), 1);
      t.fn(k);
      if (k === 1) {
        tweens.delete(t);
        t.done();
      }
    }
    racers.forEach((r, i) => {
      const bob = Math.sin(now / 260 + i * 1.7);
      r.body.scale.set(1 - bob * 0.012, 1 + bob * 0.02, 1 - bob * 0.012);
      const swing = r.stride ? Math.sin(now / 38) * 0.9 : 0;
      r.legs[0].rotation.x = swing;
      r.legs[1].rotation.x = -swing;
      if (r.body.userData.toast) r.body.userData.toast.position.y += ((r.stride ? 0.22 : 0.03) - r.body.userData.toast.position.y) * dt * 12;
    });
    flames.forEach((f, i) => (f.scale.x = f.scale.z = 1 + Math.sin(now / 90 + i * 2) * 0.12));
    fire.intensity = 60 + Math.sin(now / 80) * 8 + Math.sin(now / 33) * 5;
    for (let i = bits.length - 1; i >= 0; i--) {
      const b = bits[i];
      b.v.y -= 9 * dt;
      b.m.position.addScaledVector(b.v, dt);
      b.m.rotation.x += dt * 6;
      b.m.rotation.y += dt * 5;
      if (b.m.position.y < b.floor) {
        b.m.position.y = b.floor;
        b.v.set(b.v.x * 0.5, Math.abs(b.v.y) * 0.3, b.v.z * 0.5);
      }
      b.life -= dt;
      if (b.life < 0) {
        scene.remove(b.m);
        b.m.geometry.dispose();
        b.m.material.dispose();
        bits.splice(i, 1);
      }
    }
    const [goalEye, goalLook] = cameraGoal();
    const k = 1 - Math.exp(-dt * 2.6);
    eye.lerp(goalEye, k);
    look.lerp(goalLook, k);
    camera.position.copy(eye);
    if (shake > 0.001) {
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
      shake *= Math.exp(-dt * 5);
    }
    camera.lookAt(look);
    renderer.render(scene, camera);
  });

  function burst(at, colors, count, up = 3, floor = FLOOR + 0.06, size = 0.1) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(new THREE.TetrahedronGeometry(size * (0.5 + Math.random())), new THREE.MeshStandardMaterial({ color: colors[i % colors.length], flatShading: true }));
      m.position.copy(at);
      m.castShadow = true;
      scene.add(m);
      bits.push({ m, floor, life: 2.2 + Math.random(), v: new THREE.Vector3((Math.random() - 0.5) * 4, up * (0.5 + Math.random()), (Math.random() - 0.5) * 4) });
    }
  }

  /* ---------- Acting it out ---------- */
  const puddles = new Map();
  function addPuddle({ lane, y }) {
    const g = buildGravy();
    g.position.set(X(lane), 0.01, -y);
    g.rotation.y = lane * 2 + y;
    shaker.add(g);
    puddles.set(`${lane},${y}`, g);
    return g;
  }
  function dropPuddle(lane, y) {
    const g = puddles.get(`${lane},${y}`);
    if (g) shaker.remove(g);
    puddles.delete(`${lane},${y}`);
  }

  const podiumSpot = (place) => new THREE.Vector3([0, 1.6, -1.6][place - 1] ?? 0, 0, -LENGTH - 0.75);

  // Put everything where it belongs at once, with no show.
  function snap(race) {
    for (const key of [...puddles.keys()]) dropPuddle(...key.split(','));
    race.gravy.forEach(addPuddle);
    race.racers.forEach((x, i) => {
      const r = racers[i];
      r.live = !x.out && !x.place;
      r.stride = false;
      r.pose.rotation.set(x.down || x.out ? -Math.PI / 2 : 0, 0, 0);
      r.pose.position.y = x.down || x.out ? 0.25 : 0;
      r.rotation.set(0, heading(x.dir), 0);
      if (x.place) {
        r.position.copy(podiumSpot(x.place));
        r.rotation.y = Math.PI;
      } else if (x.out) r.position.set(THREE.MathUtils.clamp(X(x.lane) * 1.25, -5, 5), FLOOR + 0.05, x.y < 0 ? 4 : -x.y);
      else r.position.set(X(x.lane), 0, -x.y);
    });
  }

  function glide(r, to, ms, hop) {
    const from = r.position.clone();
    return tween(ms, (t) => {
      r.position.lerpVectors(from, to, ease(t));
      r.position.y = from.y + (to.y - from.y) * t + Math.sin(t * Math.PI) * hop;
    });
  }

  const act = {
    async move(ev, r) {
      sound('step');
      r.stride = true;
      await glide(r, new THREE.Vector3(X(ev.lane), 0, -ev.y), 280, 0.22);
      r.stride = false;
    },
    async shove(ev, r) {
      sound('bonk');
      const go = glide(r, new THREE.Vector3(X(ev.lane), 0, -ev.y), 260, 0.12);
      tween(260, (t) => (r.body.rotation.z = Math.sin(t * Math.PI) * 0.5));
      await go;
    },
    async fall(_ev, r) {
      r.live = false;
      sound('fall');
      const side = Math.abs(r.position.x) > 2.9;
      const out = new THREE.Vector3(side ? Math.sign(r.position.x) * 1.1 : 0, 0, side ? 0 : 2);
      const from = r.position.clone();
      await tween(280, (t) => (r.pose.rotation.z = Math.sin(t * Math.PI * 4) * 0.25)); // teetering
      await tween(620, (t) => {
        r.position.set(from.x + out.x * t, from.y + Math.sin(Math.min(t * 2, 1) * Math.PI) * 0.4 + (FLOOR + 0.05) * t * t, from.z + out.z * t);
        r.pose.rotation.x = (-Math.PI / 2 - Math.PI * 2) * t;
      });
      r.pose.rotation.set(-Math.PI / 2, 0, 0);
      r.pose.position.y = 0.25;
      sound('smash');
      shake = 0.25;
      burst(r.position.clone().setY(FLOOR + 0.4), [COLORS[r.index], '#ffffff'], 26);
    },
    async finish(ev, r) {
      r.live = false;
      sound('cheer');
      burst(r.position.clone().setY(0.8), ['#ffd34d', '#ff6b5e', '#6cc4ff', '#8fdc7a'], 40, 5, 0.05, 0.07);
      r.stride = true;
      r.rotation.y = Math.PI;
      r.pose.rotation.x = r.pose.position.y = 0;
      await glide(r, podiumSpot(ev.place), 450, 0.5);
      r.stride = false;
    },
    async topple(_ev, r) {
      sound('thud');
      await tween(380, (t) => {
        r.pose.rotation.x = (-Math.PI / 2) * t * t;
        r.pose.position.y = 0.25 * t;
      });
    },
    async rise(_ev, r) {
      sound('pop');
      await tween(380, (t) => {
        r.pose.rotation.x = (-Math.PI / 2) * (1 - ease(t));
        r.pose.position.y = 0.25 * (1 - t) + Math.sin(t * Math.PI) * 0.3;
      });
    },
    async turn(ev, r) {
      sound('spin');
      const to = heading(ev.dir);
      const from = r.rotation.y;
      await tween(500, (t) => (r.rotation.y = from + (to + Math.PI * 2 - from) * ease(t)));
      r.rotation.y = to;
    },
    async slip(ev, r) {
      sound('spin');
      dropPuddle(ev.lane, ev.y);
      burst(r.position.clone().setY(0.1), ['#7a4317'], 14, 2.5, 0.04, 0.07);
      const from = r.rotation.y;
      await tween(350, (t) => (r.rotation.y = from + Math.PI * 4 * ease(t)));
      r.rotation.y = from;
    },
    async dud(_ev, r) {
      if (r) await tween(300, (t) => (r.body.rotation.z = Math.sin(t * Math.PI * 4) * 0.12));
    },
    async bell() {
      sound('bell');
      await wait(450);
    },
    async gravy(ev) {
      sound('splat');
      const g = addPuddle(ev);
      await tween(200, (t) => g.scale.setScalar(Math.max(t, 0.01)));
    },
    async tilt(ev) {
      sound('thump');
      shake = 0.35;
      tween(700, (t) => (room.rotation.z = shaker.rotation.z = -ev.d * Math.sin(t * Math.PI) * 0.09));
      await wait(180);
    },
    async cat(ev) {
      sound('meow');
      const z = -ev.y;
      cat.visible = true;
      cat.position.set(8, -2.5, z);
      await tween(600, (t) => cat.position.set(8 - 2.6 * ease(t), -2.5 + 2.6 * ease(t), z));
      const reach = Math.max(4.9 - X(ev.lane) - 1.9, 0);
      await tween(300, (t) => {
        cat.paw.position.set(-reach * ease(t), Math.sin(t * Math.PI) * 0.9, 0);
        cat.head.rotation.z = Math.sin(t * Math.PI) * 0.2;
      });
      sound('bonk');
      tween(1100, (t) => {
        const back = ease(Math.min(Math.max(t * 1.8 - 0.8, 0), 1));
        cat.paw.position.set(-reach * (1 - Math.min(t * 2, 1)), 0, 0);
        cat.position.set(4.9 + 2.6 * back, 0.1 - 4 * back, z);
        if (t === 1) cat.visible = false;
      });
    },
  };

  async function perform(race) {
    hooks.card(race.card);
    await wait(race.card?.k === 'thump' ? 150 : 850);
    // Everyone slides at the same moment when the table tips.
    const slides = race.events.filter((ev) => ev.e === 'slide');
    for (const ev of race.events) {
      if (ev.e === 'slide') {
        if (ev === slides[0]) await Promise.all(slides.map((s) => glide(racers[s.i], new THREE.Vector3(X(s.lane), 0, -s.y), 380, 0.05)));
        continue;
      }
      hooks.event(ev, race.card);
      await act[ev.e]?.(ev, racers[ev.i]);
    }
    snap(race);
  }

  let raceNo = 0;
  let seq = -1;
  let queue = [];
  let working = null;
  let latest = -1; // the newest step handed to work(), which may still be on its way
  async function work() {
    while (queue.length) {
      const next = queue.shift();
      if (next.seq !== seq + 1 || queue.length > 2) snap(next); // fell behind, so catch up
      else await perform(next);
      seq = next.seq;
    }
    working = null;
  }

  return {
    portraits,
    setMode(m) {
      mode = m;
    },
    get busy() {
      return Boolean(working);
    },
    // Tell it the latest race. Resolves when it has been shown.
    async sync(number, race) {
      if (number !== raceNo || race.seq < seq) {
        queue = [];
        if (working) await working;
        raceNo = number;
        seq = race.seq;
        snap(race);
      } else if (race.seq > (working ? latest : seq)) {
        queue.push(race);
        latest = race.seq;
        working ??= work();
      }
      if (working) await working;
    },
    party() {
      for (let i = 0; i < 4; i++) setTimeout(() => burst(new THREE.Vector3((i - 1.5) * 1.6, 1.4, -LENGTH - 0.8), ['#ffd34d', '#ff6b5e', '#6cc4ff', '#8fdc7a'], 30, 5, 0.05, 0.08), i * 250);
      sound('cheer');
    },
  };
}
